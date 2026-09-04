// ============================================
// CONTROL POSITIVO DE AUTORIZACIÓN - Fase 0
// ============================================
// Verifica el otro lado del guard: un usuario AUTENTICADO
// sigue pasando, y —crítico para C1— la consulta a la BD
// SIEMPRE incluye el filtro userId (nunca un where vacío
// que devolvería datos de otros usuarios).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// Mock de BD con funciones espiables
vi.mock('@/lib/db', () => ({
  db: {
    pigeon: {
      // Lista vacía: suficiente para verificar el guard y el where
      findMany: vi.fn().mockResolvedValue([]),
      findUnique: vi.fn(),
    },
    user: { findUnique: vi.fn() },
  },
}));

// Usuario autenticado simulado
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue('user-autenticado-1'),
}));

import { GET as pigeonsGET, POST as pigeonsPOST } from '@/app/api/pigeons/route';
import { db } from '@/lib/db';
import { extractUserId as extractUserIdAuth } from '@/lib/auth';

// Alias claro para re-mockear en beforeEach (clearAllMocks borra
// las implementaciones del factory en Vitest 2.x)
const extractUserIdMock = extractUserIdAuth as unknown as ReturnType<typeof vi.fn>;

// NextRequest espera su propio tipo RequestInit — extraerlo del
// constructor evita el choque de tipos con el RequestInit del DOM
type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

beforeEach(() => {
  vi.clearAllMocks();
  // Re-establecer implementaciones tras el clear
  extractUserIdMock.mockResolvedValue('user-autenticado-1');
  (db.pigeon.findMany as ReturnType<typeof vi.fn>).mockResolvedValue([]);
});

describe('Usuario autenticado: el flujo legítimo sigue funcionando', () => {
  it('GET /api/pigeons devuelve 200 y filtra SIEMPRE por userId', async () => {
    const res = await pigeonsGET(req('/api/pigeons'));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);

    // REGRESIÓN C1: el where debe contener SIEMPRE userId
    expect(db.pigeon.findMany).toHaveBeenCalledTimes(1);
    const callArgs = (db.pigeon.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(callArgs.where).toEqual(
      expect.objectContaining({ userId: 'user-autenticado-1' })
    );
  });

  it('GET /api/pigeons con filtros: userId se mantiene junto a los demás', async () => {
    await pigeonsGET(req('/api/pigeons?status=ACTIVE&role=SEDUCTOR'));

    const callArgs = (db.pigeon.findMany as ReturnType<typeof vi.fn>).mock.calls[0][0];
    expect(callArgs.where).toEqual(
      expect.objectContaining({
        userId: 'user-autenticado-1',
        status: 'ACTIVE',
        role: 'SEDUCTOR',
      })
    );
  });

  it('POST /api/pigeons busca al usuario autenticado (no usa el body)', async () => {
    (db.user.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 'user-autenticado-1',
    });
    (db.pigeon.findUnique as unknown as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('findUnique de pigeon no debería llamarse en POST');
    });

    const res = await pigeonsPOST(
      req('/api/pigeons', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Nueva', color: 'Gris', sex: 'FEMALE', role: 'Paloma' }),
      })
    );

    // El usuario existe (mock) → la creación procede; como
    // db.pigeon.create no está mockeado, esperamos el error 500
    // controlado del catch. Lo importante: NO es 401/403.
    expect([201, 500]).toContain(res.status);
    expect(db.user.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'user-autenticado-1' } })
    );
  });
});
