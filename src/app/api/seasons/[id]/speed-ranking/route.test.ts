// ============================================
// TESTS: /api/seasons/[id]/speed-ranking — Ranking de velocidad (P3-4)
// ============================================
// Criterio de salida de la Fase D: el ranking agrega por seductor con
// el MOTOR PURO compartido (misma fórmula del cliente offline). Casos:
// velocidades computables, orden DESC, sin velocidad → al final por
// capturas, temporada por omisión (id default).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const seasonFindFirst = vi.hoisted(() => vi.fn());
const roundFindMany = vi.hoisted(() => vi.fn());
const captureFindMany = vi.hoisted(() => vi.fn());
const pigeonFindMany = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    season: { findFirst: (...a: unknown[]) => seasonFindFirst(...a) },
    round: { findMany: (...a: unknown[]) => roundFindMany(...a) },
    capture: { findMany: (...a: unknown[]) => captureFindMany(...a) },
    pigeon: { findMany: (...a: unknown[]) => pigeonFindMany(...a) },
  },
}));

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));

import { GET } from '@/app/api/seasons/[id]/speed-ranking/route';

function req(id: string): NextRequest {
  return new NextRequest(`https://palomagest.test/api/seasons/${id}/speed-ranking`);
}

// Jornada: 12 km, suelta 08:00 → captura a las 09:00 = 200 m/min;
// captura a las 08:30 = 400 m/min
const roundA = {
  id: 'round-a',
  number: 1,
  date: new Date('2026-12-10'),
  distanceKm: 12,
  releaseTime: '08:00',
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  seasonFindFirst.mockResolvedValue({ id: 'season-1', userId: 'user-1', deletedAt: null });
  roundFindMany.mockResolvedValue([roundA]);
  pigeonFindMany.mockResolvedValue([
    { id: 'pigeon-fast', name: 'Rayo', color: 'Gris', role: 'SEDUCTOR', sex: 'MALE', photo: null, status: 'ACTIVE' },
    { id: 'pigeon-slow', name: 'Trueno', color: 'Azul', role: 'SEDUCTOR', sex: 'MALE', photo: null, status: 'ACTIVE' },
  ]);
});

describe('GET /api/seasons/[id]/speed-ranking', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req('season-1'), { params: Promise.resolve({ id: 'season-1' }) });
    expect(res.status).toBe(401);
  });

  it('temporada ajena → 404', async () => {
    seasonFindFirst.mockResolvedValue(null);
    const res = await GET(req('season-otra'), { params: Promise.resolve({ id: 'season-otra' }) });
    expect(res.status).toBe(404);
  });

  it('agrega por seductor con el motor puro y ordena DESC por promedio', async () => {
    captureFindMany.mockResolvedValue([
      { id: 'c1', capturerPigeonId: 'pigeon-fast', roundId: 'round-a', captureTime: '08:30' }, // 400
      { id: 'c2', capturerPigeonId: 'pigeon-slow', roundId: 'round-a', captureTime: '09:00' }, // 200
    ]);
    const res = await GET(req('season-1'), { params: Promise.resolve({ id: 'season-1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ranking).toHaveLength(2);
    // Rayo (400 m/min) primero; Trueno (200 m/min) después
    expect(body.ranking[0].pigeon.name).toBe('Rayo');
    expect(body.ranking[0].avgVelocity).toBe(400);
    expect(body.ranking[1].pigeon.name).toBe('Trueno');
    expect(body.ranking[1].avgVelocity).toBe(200);
    expect(body.bestOverall).toBe(400);
    expect(body.rounds[0].avgVelocity).toBe(300); // (400+200)/2
  });

  it('capturas sin hora → sin velocidad y al final del ranking (por capturas)', async () => {
    captureFindMany.mockResolvedValue([
      { id: 'c1', capturerPigeonId: 'pigeon-fast', roundId: 'round-a', captureTime: '08:30' }, // 400
      { id: 'c2', capturerPigeonId: 'pigeon-slow', roundId: 'round-a', captureTime: null }, // null
    ]);
    const res = await GET(req('season-1'), { params: Promise.resolve({ id: 'season-1' }) });
    const body = await res.json();
    expect(body.ranking[0].pigeon.name).toBe('Rayo');
    expect(body.ranking[0].avgVelocity).toBe(400);
    expect(body.ranking[1].pigeon.name).toBe('Trueno');
    expect(body.ranking[1].avgVelocity).toBeNull();
    expect(body.ranking[1].captures).toBe(1);
  });

  it('id=default (temporada por omisión) → jornadas sueltas sin fila de temporada', async () => {
    roundFindMany.mockResolvedValue([]);
    const res = await GET(req('default'), { params: Promise.resolve({ id: 'default' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ranking).toHaveLength(0);
    expect(body.bestOverall).toBeNull();
    // La consulta de jornadas filtra seasonId null (sin tocar seasons)
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ seasonId: null }) }),
    );
  });
});
