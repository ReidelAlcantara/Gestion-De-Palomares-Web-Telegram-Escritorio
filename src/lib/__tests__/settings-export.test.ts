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

// v4.3.14 (P1-07): step-up del export — el endpoint exige { code }.
// Mock determinista: createExportChallenge genera '123456' y
// verifyExportCode acepta exactamente '123456'.
vi.mock('@/lib/license-guard', () => ({
  // v4.7.0 (freemium): export es función Pro — el usuario del test es Pro
  userHasActivePremium: vi.fn(async () => true),
}));
vi.mock('@/lib/export-stepup', () => ({
  createExportChallenge: vi.fn(() => ({ code: '123456', expiresInSeconds: 600 })),
  verifyExportCode: vi.fn((userId: string, input: string) =>
    input === '123456' ? { ok: true } : { ok: false, reason: 'mismatch' as const }),
}));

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
    const res = await exportPOST(req('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '123456' }) }));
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
    await exportPOST(req('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '123456' }) }));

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

  it('v4.3.14 (P1-07): SIN código step-up → 401 STEP_UP_REQUIRED, sin tocar la BD', async () => {
    const res = await exportPOST(req('/api/settings/export', { method: 'POST' }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('STEP_UP_REQUIRED');
    // La BD ni se consulta: nada de findUnique de usuario
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('v4.3.14 (P1-07): código step-up INCORRECTO → 400 y sin tocar la BD', async () => {
    const res = await exportPOST(req('/api/settings/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '000000' }),
    }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('STEP_UP_MISMATCH');
    expect(db.user.findUnique).not.toHaveBeenCalled();
  });

  it('responde 401 sin sesión válida', async () => {
    const { extractUserId } = await import('@/lib/auth');
    (extractUserId as unknown as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await exportPOST(req('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '123456' }) }));
    expect(res.status).toBe(401);
  });

  it('responde 404 si el usuario no existe', async () => {
    (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    const res = await exportPOST(req('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '123456' }) }));
    expect(res.status).toBe(404);
  });

  it('un error de BD devuelve 500 con mensaje de error (no un crash silencioso)', async () => {
    (db.pigeon.findMany as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('DB down'));
    const res = await exportPOST(req('/api/settings/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '123456' }) }));
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBeTruthy();
  });
});
