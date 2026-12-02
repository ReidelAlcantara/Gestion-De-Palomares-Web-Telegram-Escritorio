// ============================================
// TESTS: GET /api/transactions — paginación
// (auditoría 2026-11-14, sprint 4)
// ============================================
// Contrato: ?limit=N&offset=M opcionales (mismo contrato del sprint 2).
// Sin ?limit → listado completo (fuente del espejo offline).
// Orden verificado: auth (401) → validación (400) → datos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { transaction: { findMany: (...a: unknown[]) => findManyMock(...a) } },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/transactions/route';

const tx = (id: string) => ({
  id,
  userId: 'user-1',
  type: 'SALE',
  itemType: 'PIGEON',
  value: 10.5,
  articleName: null,
  pigeonName: 'Paloma',
  pigeonId: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  deletedAt: null,
  pigeon: null,
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([tx('a'), tx('b')]);
});

describe('GET /api/transactions — paginación (sprint 4)', () => {
  it('sin ?limit aplica defaultLimit 100 (Fase 3, PG-21: nunca colección entera)', async () => {
    const res = await GET(req('/api/transactions'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(100);
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(2);
  });

  it('honra limit y offset en findMany', async () => {
    await GET(req('/api/transactions?limit=50&offset=100'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(50);
    expect(call.skip).toBe(100);
  });

  it('recorta limit al máximo permitido (200)', async () => {
    await GET(req('/api/transactions?limit=9999'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(200);
  });

  it('parámetros inválidos → 400 sin tocar la BD', async () => {
    for (const bad of ['limit=0', 'limit=abc', 'offset=-1', 'offset=xyz']) {
      const res = await GET(req(`/api/transactions?${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/transactions?limit=10'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});


// ============================================
// Fase 3 (PG-21): cursor keyset + header x-next-cursor
// ============================================
describe('GET /api/transactions — cursor keyset (Fase 3, PG-21)', () => {
  beforeEach(() => {
    findManyMock.mockReset();
    findManyMock.mockResolvedValue([]);
  });

  it('?cursor → condición keyset en where.AND + orden estable (createdAt, id)', async () => {
    const ms = Date.UTC(2026, 10, 15, 12, 0, 0);
    const res = await GET(req(`/api/transactions?cursor=${ms}|zzz`));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.orderBy).toEqual([{ createdAt: 'desc' }, { id: 'desc' }]);
    expect(call.where.AND[0].OR).toEqual([
      { createdAt: { lt: new Date(ms) } },
      { AND: [{ createdAt: new Date(ms) }, { id: { lt: 'zzz' } }] },
    ]);
    expect(call.take).toBe(100);
  });

  it('cursor inválido y cursor+offset → 400 sin tocar la BD', async () => {
    for (const bad of ['abc', '12', '12|', '|x', '12345678901234567890|x']) {
      const res = await GET(req(`/api/transactions?cursor=${encodeURIComponent(bad)}`));
      expect(res.status).toBe(400);
    }
    const both = await GET(req(`/api/transactions?cursor=123|abc&offset=5`));
    expect(both.status).toBe(400);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('página corta → sin x-next-cursor (fin del listado)', async () => {
    const res = await GET(req(`/api/transactions?limit=5`));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-next-cursor')).toBeNull();
  });
});
