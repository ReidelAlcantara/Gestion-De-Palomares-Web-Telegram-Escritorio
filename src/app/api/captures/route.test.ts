// ============================================
// TESTS: GET /api/captures — paginación
// (auditoría 2026-11-14, sprint 4)
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { capture: { findMany: (...a: unknown[]) => findManyMock(...a) } },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/captures/route';

const capture = (id: string) => ({
  id,
  userId: 'user-1',
  capturerPigeonId: 'pigeon-1',
  capturedSex: 'MALE',
  weatherConditions: null,
  notes: null,
  captureDate: new Date('2026-11-01T00:00:00Z'),
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  deletedAt: null,
  capturerPigeon: null,
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([capture('a'), capture('b')]);
});

describe('GET /api/captures — paginación (sprint 4)', () => {
  it('sin ?limit aplica defaultLimit 100 (Fase 3, PG-21: nunca colección entera)', async () => {
    const res = await GET(req('/api/captures'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(100);
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(2);
  });

  it('honra limit y offset en findMany', async () => {
    await GET(req('/api/captures?limit=50&offset=50'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(50);
    expect(call.skip).toBe(50);
  });

  it('parámetros inválidos → 400 sin tocar la BD', async () => {
    for (const bad of ['limit=0', 'limit=abc', 'offset=-3']) {
      const res = await GET(req(`/api/captures?${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/captures?limit=10'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});


// ============================================
// Fase 3 (PG-21): cursor keyset + header x-next-cursor
// ============================================
describe('GET /api/captures — cursor keyset (Fase 3, PG-21)', () => {
  beforeEach(() => {
    findManyMock.mockReset();
    findManyMock.mockResolvedValue([]);
  });

  it('?cursor → condición keyset en where.AND + orden estable (captureDate, id)', async () => {
    const ms = Date.UTC(2026, 10, 15, 12, 0, 0);
    const res = await GET(req(`/api/captures?cursor=${ms}|zzz`));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.orderBy).toEqual([{ captureDate: 'desc' }, { id: 'desc' }]);
    expect(call.where.AND[0].OR).toEqual([
      { captureDate: { lt: new Date(ms) } },
      { AND: [{ captureDate: new Date(ms) }, { id: { lt: 'zzz' } }] },
    ]);
    expect(call.take).toBe(100);
  });

  it('cursor inválido y cursor+offset → 400 sin tocar la BD', async () => {
    for (const bad of ['abc', '12', '12|', '|x', '12345678901234567890|x']) {
      const res = await GET(req(`/api/captures?cursor=${encodeURIComponent(bad)}`));
      expect(res.status).toBe(400);
    }
    const both = await GET(req(`/api/captures?cursor=123|abc&offset=5`));
    expect(both.status).toBe(400);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('página corta → sin x-next-cursor (fin del listado)', async () => {
    const res = await GET(req(`/api/captures?limit=5`));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-next-cursor')).toBeNull();
  });
});
