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
  it('sin ?limit no impone take/skip (listado completo del espejo offline)', async () => {
    const res = await GET(req('/api/transactions'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBeUndefined();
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
