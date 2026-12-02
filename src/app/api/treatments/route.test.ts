// ============================================
// TESTS: GET /api/treatments — paginación
// (auditoría 2026-11-14, sprint 4)
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { treatment: { findMany: (...a: unknown[]) => findManyMock(...a) } },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/treatments/route';

const treatment = (id: string) => ({
  id,
  userId: 'user-1',
  disease: 'Coryza',
  medication: 'Doxiciclina',
  dosage: '1 ml',
  frequency: 'C/24h',
  startDate: new Date('2026-11-01T00:00:00Z'),
  endDate: new Date('2026-11-10T00:00:00Z'),
  duration: 10,
  veterinarian: null,
  observations: null,
  isAllLoft: true,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  deletedAt: null,
  treatmentPigeons: [],
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([treatment('a'), treatment('b')]);
});

describe('GET /api/treatments — paginación (sprint 4)', () => {
  it('sin ?limit aplica defaultLimit 100 (Fase 3, PG-21: nunca colección entera)', async () => {
    const res = await GET(req('/api/treatments'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(100);
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0].pigeonCount).toBe(-1); // isAllLoft
  });

  it('honra limit y offset en findMany', async () => {
    await GET(req('/api/treatments?limit=50&offset=50'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(50);
    expect(call.skip).toBe(50);
  });

  it('parámetros inválidos → 400 sin tocar la BD', async () => {
    for (const bad of ['limit=0', 'limit=abc', 'offset=-1']) {
      const res = await GET(req(`/api/treatments?${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/treatments?limit=10'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});


// ============================================
// Fase 3 (PG-21): cursor keyset + header x-next-cursor
// ============================================
describe('GET /api/treatments — cursor keyset (Fase 3, PG-21)', () => {
  beforeEach(() => {
    findManyMock.mockReset();
    findManyMock.mockResolvedValue([]);
  });

  it('?cursor → condición keyset en where.AND + orden estable (createdAt, id)', async () => {
    const ms = Date.UTC(2026, 10, 15, 12, 0, 0);
    const res = await GET(req(`/api/treatments?cursor=${ms}|zzz`));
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
      const res = await GET(req(`/api/treatments?cursor=${encodeURIComponent(bad)}`));
      expect(res.status).toBe(400);
    }
    const both = await GET(req(`/api/treatments?cursor=123|abc&offset=5`));
    expect(both.status).toBe(400);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('página corta → sin x-next-cursor (fin del listado)', async () => {
    const res = await GET(req(`/api/treatments?limit=5`));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-next-cursor')).toBeNull();
  });
});
