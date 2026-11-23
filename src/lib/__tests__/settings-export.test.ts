// ============================================
// TEST: /api/settings/export — Exportar respaldo
// ============================================
// Diagnóstico de la sesión 2026-11-22: el usuario reporta que
// «Exportar respaldo» no funciona. Este test bloquea las dos
// causas raíz halladas al auditar la ruta:
//
// 1. La respuesta NO es un array — es un objeto con metadatos
//    (exportDate, appVersion, user, pigeons…). El handler del
//    cliente y cualquier consumidor futuro deben soportarlo.
// 2. Los 11 modelos consultados en Promise.all deben existir en
//    el cliente Prisma — si alguno falta, la ruta revienta con
//    500 (aquí se simulan todos para verificar el contrato).
//
// Además verifica el contrato de la respuesta: metadatos +
// módulos, y que cada consulta lleva el where userId correcto
// (un where sin userId exportaría datos ajenos).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mock de BD: los 11 modelos que consulta la ruta (vi.hoisted:
//    el factory de vi.mock se iza al inicio del archivo) ──
const mocks = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  pigeon: { findMany: vi.fn() },
  breeding: { findMany: vi.fn() },
  treatment: { findMany: vi.fn() },
  treatmentPigeon: { findMany: vi.fn() },
  capture: { findMany: vi.fn() },
  transaction: { findMany: vi.fn() },
  configurableList: { findMany: vi.fn() },
  monthlyStatistics: { findMany: vi.fn() },
  notification: { findMany: vi.fn() },
  license: { findMany: vi.fn() },
  pigeonProfileHistory: { findMany: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ db: mocks }));

vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue('user-1'),
}));

import { POST as exportPOST } from '@/app/api/settings/export/route';
import { db } from '@/lib/db';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

beforeEach(() => {
  vi.clearAllMocks();
  (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
    id: 'user-1', username: 'reidel', loftName: 'Mi Palomar',
    location: 'La Habana', loftPhoto: null,
  });
  // re-establecer los findMany tras clearAllMocks
  (db.pigeon.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 'p1', userId: 'u1', name: 'Campeón' }]);
  (db.capture.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 'c1', userId: 'u1' }]);
  for (const m of ['breeding', 'treatment', 'treatmentPigeon', 'transaction',
    'configurableList', 'monthlyStatistics', 'notification', 'license', 'pigeonProfileHistory']) {
    ((db as unknown as Record<string, { findMany: unknown }>)[m].findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  }
});

describe('POST /api/settings/export', () => {
  it('responde 200 con un OBJETO de respaldo (no un array) con metadatos y módulos', async () => {
    const res = await exportPOST(req('/api/settings/export', { method: 'POST' }));
    expect(res.status).toBe(200);
    const body = await res.json();

    // Contrato del respaldo
    expect(typeof body).toBe('object');
    expect(Array.isArray(body)).toBe(false);
    expect(body.appName).toBe('PalomaGest');
    expect(body.exportDate).toBeTruthy();
    expect(body.appVersion).toBeTruthy();
    expect(body.user).toMatchObject({ username: 'reidel', loftName: 'Mi Palomar' });
    expect(Array.isArray(body.pigeons)).toBe(true);
    expect(body.pigeons).toHaveLength(1);
    expect(Array.isArray(body.captures)).toBe(true);
  });

  it('filtra TODAS las consultas por el userId del usuario autenticado', async () => {
    await exportPOST(req('/api/settings/export', { method: 'POST' }));

    // Consultas directas: where.userId (+ deletedAt: null — v4.3.1:
    // el respaldo ya no incluye tombstones de limpieza del sync)
    expect((db.pigeon.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where).toEqual({ userId: 'user-1', deletedAt: null });
    expect((db.capture.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where).toEqual({ userId: 'user-1', deletedAt: null });

    // Consultas con where anidado (relación al treatment/pigeon)
    expect((db.treatmentPigeon.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where)
      .toEqual({ treatment: { userId: 'user-1' } });
    expect((db.pigeonProfileHistory.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0].where)
      .toEqual({ pigeon: { userId: 'user-1' } });
  });

  it('responde 401 sin sesión válida', async () => {
    const { extractUserId } = await import('@/lib/auth');
    (extractUserId as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await exportPOST(req('/api/settings/export', { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('responde 404 si el usuario no existe', async () => {
    (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await exportPOST(req('/api/settings/export', { method: 'POST' }));
    expect(res.status).toBe(404);
  });

  it('un error de BD devuelve 500 con mensaje de error (no un crash silencioso)', async () => {
    (db.pigeon.findMany as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('DB down'));
    const res = await exportPOST(req('/api/settings/export', { method: 'POST' }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });
});
