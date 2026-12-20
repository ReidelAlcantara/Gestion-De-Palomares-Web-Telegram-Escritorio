// ============================================
// TESTS: GET /api/pigeons — paginación
// (auditoría 2026-11-14, sprint 2)
// ============================================
// Contrato: ?limit=N&offset=M opcionales y validados. Sin ?limit el
// listado sigue siendo completo (espejo offline, KPIs y selectores).
// Orden verificado: auth (401) → validación (400) → datos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { pigeon: { findMany: (...a: unknown[]) => findManyMock(...a) } },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/pigeons/route';

// Fila mínima que el handler sabe mapear (con madre/padre a null)
const pigeon = (id: string) => ({
  id,
  name: `Paloma ${id}`,
  color: 'Azul',
  breed: null,
  sex: 'MALE',
  birthDate: null,
  role: 'VUELO',
  photo: null,
  // v4.3.19 (N-02): la anilla viaja en el listado
  ringNumber: id === 'a' ? 'CU-2026-0345' : null,
  status: 'ACTIVE',
  bajaType: null,
  bajaDate: null,
  bajaReason: null,
  observations: null,
  motherId: null,
  fatherId: null,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  mother: null,
  father: null,
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([pigeon('a'), pigeon('b')]);
});

describe('GET /api/pigeons — paginación (sprint 2)', () => {
  it('sin ?limit aplica defaultLimit 100 (Fase 3, PG-21: nunca colección entera)', async () => {
    const res = await GET(req('/api/pigeons'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(100);
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body).toHaveLength(2);
  });

  it('honra limit y offset en findMany (Dashboard/CommandPalette ya pedían limit=5)', async () => {
    await GET(req('/api/pigeons?limit=5&offset=10'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(5);
    expect(call.skip).toBe(10);
  });

  it('recorta limit al máximo permitido (200)', async () => {
    await GET(req('/api/pigeons?limit=9999'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(200);
  });

  it('limit inválido → 400 sin tocar la BD', async () => {
    for (const bad of ['0', '-1', 'abc']) {
      const res = await GET(req(`/api/pigeons?limit=${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('offset inválido → 400 sin tocar la BD', async () => {
    const res = await GET(req('/api/pigeons?offset=-5'));
    expect(res.status).toBe(400);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/pigeons?limit=5'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});

// ============================================
// v4.3.19 (N-02, 5ª verificación): anilla en el listado
// ============================================
describe('GET /api/pigeons — anilla en el listado (v4.3.19, N-02)', () => {
  it('devuelve ringNumber en cada fila de la respuesta', async () => {
    const res = await GET(req('/api/pigeons'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[0].ringNumber).toBe('CU-2026-0345');
    expect(body[1].ringNumber).toBeNull();
  });

  it('?search busca por nombre O anilla O chip (OR insensible a mayúsculas)', async () => {
    await GET(req('/api/pigeons?search=cu-2026'));
    const call = findManyMock.mock.calls[0][0];
    // V5 Fase H (P7-4): el chip/RFID entra al OR — escanear el chip
    // encuentra al ejemplar sin tipear nada más.
    expect(call.where.OR).toEqual([
      { name: { contains: 'cu-2026', mode: 'insensitive' } },
      { ringNumber: { contains: 'cu-2026', mode: 'insensitive' } },
      { chipCode: { contains: 'cu-2026', mode: 'insensitive' } },
    ]);
    // sin search no hay OR (compatibilidad del espejo offline)
    await GET(req('/api/pigeons'));
    const call2 = findManyMock.mock.calls[1][0];
    expect(call2.where.OR).toBeUndefined();
  });
});


// ============================================
// Fase 3 (PG-21): cursor keyset + header x-next-cursor
// ============================================
describe('GET /api/pigeons — cursor keyset (Fase 3, PG-21)', () => {
  beforeEach(() => {
    findManyMock.mockReset();
    findManyMock.mockResolvedValue([]);
  });

  it('?cursor → condición keyset en where.AND + orden estable (createdAt, id)', async () => {
    const ms = Date.UTC(2026, 10, 15, 12, 0, 0);
    const res = await GET(req(`/api/pigeons?cursor=${ms}|zzz`));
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
      const res = await GET(req(`/api/pigeons?cursor=${encodeURIComponent(bad)}`));
      expect(res.status).toBe(400);
    }
    const both = await GET(req(`/api/pigeons?cursor=123|abc&offset=5`));
    expect(both.status).toBe(400);
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('página corta → sin x-next-cursor (fin del listado)', async () => {
    const res = await GET(req(`/api/pigeons?limit=5`));
    expect(res.status).toBe(200);
    expect(res.headers.get('x-next-cursor')).toBeNull();
  });

  it('página llena → x-next-cursor con <ms>|<id> de la última fila', async () => {
    findManyMock.mockReset();
    // 2 filas con take=2 → página llena → header presente
    findManyMock.mockResolvedValue([pigeon('a'), pigeon('b')]);
    const res = await GET(req('/api/pigeons?limit=2'));
    expect(res.status).toBe(200);
    const expected = `${new Date('2026-11-01T00:00:00Z').getTime()}|b`;
    expect(res.headers.get('x-next-cursor')).toBe(expected);
  });
});

