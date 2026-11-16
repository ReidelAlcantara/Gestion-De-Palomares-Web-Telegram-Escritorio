// ============================================
// TESTS: GET /api/dashboard/activity — feed real v4.3.0
// ============================================
// Contrato: merge cronológico desc de las 5 entidades, ?limit
// validado (default 8, 1-50), tumbas del sync respetadas. Orden
// verificado: auth (401) → validación (400) → datos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findPigeons = vi.hoisted(() => vi.fn());
const findBreedings = vi.hoisted(() => vi.fn());
const findTreatments = vi.hoisted(() => vi.fn());
const findCaptures = vi.hoisted(() => vi.fn());
const findTransactions = vi.hoisted(() => vi.fn());
const findUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => findUser(...a) },
    pigeon: { findMany: (...a: unknown[]) => findPigeons(...a) },
    breeding: { findMany: (...a: unknown[]) => findBreedings(...a) },
    treatment: { findMany: (...a: unknown[]) => findTreatments(...a) },
    capture: { findMany: (...a: unknown[]) => findCaptures(...a) },
    transaction: { findMany: (...a: unknown[]) => findTransactions(...a) },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/dashboard/activity/route';

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

const H = (n: number) => new Date(2026, 10, 15, 12, 0, 0).getTime() - n * 3_600_000;

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findUser.mockResolvedValue({ id: 'user-1' });
  findPigeons.mockResolvedValue([
    { id: 'pig-1', name: 'Campeona', createdAt: new Date(H(1)) },
  ]);
  findBreedings.mockResolvedValue([
    { id: 'b-1', state: 'CHICKS_BORN', updatedAt: new Date(H(2)), male: { name: 'Zafiro' }, female: { name: 'Campeona' } },
    { id: 'b-2', state: 'INCUBATING', updatedAt: new Date(H(20)), male: { name: 'Turquesa' }, female: { name: 'Perla' } },
  ]);
  findTreatments.mockResolvedValue([
    { id: 't-1', disease: 'Coccidiosis', createdAt: new Date(H(3)) },
  ]);
  findCaptures.mockResolvedValue([
    { id: 'c-1', capturedName: 'Seductor 7', createdAt: new Date(H(4)) },
  ]);
  findTransactions.mockResolvedValue([
    { id: 'x-1', type: 'SALE', pigeonName: null, articleName: null, createdAt: new Date(H(5)), pigeon: { name: 'Campeona' } },
    { id: 'x-2', type: 'PURCHASE', pigeonName: 'Nueva Ave', articleName: null, createdAt: new Date(H(30)), pigeon: null },
  ]);
});

describe('GET /api/dashboard/activity — feed real', () => {
  it('sin sesión → 401 sin tocar la BD', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/dashboard/activity'));
    expect(res.status).toBe(401);
    expect(findPigeons).not.toHaveBeenCalled();
  });

  it('merge cronológico desc a través de las 5 entidades', async () => {
    const res = await GET(req('/api/dashboard/activity'));
    expect(res.status).toBe(200);
    const body = await res.json();
    // Orden esperado por horas-transcurridas: 1,2,3,4,5 (pigeon, breeding,
    // treatment, capture, transaction); los ítems de 20 y 30 h van al final
    expect(body.map((i: { kind: string }) => i.kind)).toEqual([
      'pigeon', 'breeding', 'treatment', 'capture', 'transaction', 'breeding', 'transaction',
    ]);
    // Fechas estrictamente descendentes
    const times = body.map((i: { at: string }) => new Date(i.at).getTime());
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('texto por estado de cría y destino de navegación por tipo', async () => {
    const res = await GET(req('/api/dashboard/activity'));
    const body = await res.json();
    const born = body.find((i: { id: string }) => i.id === 'breeding:b-1');
    expect(born.text).toBe('Pichones nacidos: Zafiro × Campeona');
    expect(born.screen).toBe('reproduccion-detail');
    expect(born.itemId).toBe('b-1');

    const sale = body.find((i: { id: string }) => i.id === 'transaction:x-1');
    expect(sale.text).toBe('Venta: Campeona'); // usa la relación pigeon
    expect(sale.screen).toBe('compra-venta');
  });

  it('venta de artículo usa articleName; compra usa pigeonName', async () => {
    findTransactions.mockResolvedValue([
      { id: 'x-3', type: 'SALE', pigeonName: null, articleName: 'Jaula grande', createdAt: new Date(H(1)), pigeon: null },
      { id: 'x-4', type: 'PURCHASE', pigeonName: 'Reina', articleName: null, createdAt: new Date(H(2)), pigeon: null },
    ]);
    findPigeons.mockResolvedValue([]);
    findBreedings.mockResolvedValue([]);
    findTreatments.mockResolvedValue([]);
    findCaptures.mockResolvedValue([]);
    const body = await (await GET(req('/api/dashboard/activity'))).json();
    expect(body.map((i: { text: string }) => i.text)).toEqual(['Venta: Jaula grande', 'Compra: Reina']);
  });

  it('?limit recorta el feed ya fusionado (no por entidad)', async () => {
    const res = await GET(req('/api/dashboard/activity?limit=3'));
    const body = await res.json();
    expect(body).toHaveLength(3);
    // Los 3 más recientes globales: pigeon (1 h), breeding (2 h), treatment (3 h)
    expect(body.map((i: { kind: string }) => i.kind)).toEqual(['pigeon', 'breeding', 'treatment']);
  });

  it('limit inválido → 400 sin tocar la BD', async () => {
    for (const bad of ['0', '-1', 'abc', '1.5']) {
      const res = await GET(req(`/api/dashboard/activity?limit=${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findPigeons).not.toHaveBeenCalled();
  });

  it('limit se recorta al máximo (50)', async () => {
    await GET(req('/api/dashboard/activity?limit=9999'));
    expect(findPigeons.mock.calls[0][0].take).toBe(50);
  });

  it('toda consulta respeta las tumbas del sync y pide take=limit', async () => {
    await GET(req('/api/dashboard/activity?limit=6'));
    for (const fn of [findPigeons, findBreedings, findTreatments, findCaptures, findTransactions]) {
      const call = fn.mock.calls[0][0];
      expect(call.where.deletedAt).toBeNull();
      expect(call.take).toBe(6);
    }
  });
});
