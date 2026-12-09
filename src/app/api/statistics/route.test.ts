// ============================================
// TESTS: correlación clima de /api/statistics (V5 Fase D, P3-4)
// ============================================
// Criterio de salida de la fase: la correlación clima — cada condición
// climática con su número de capturas y la velocidad PROMEDIO de las
// capturas con jornada — vive en captureStats (weatherPerformance),
// junto a rivalidades (opt-in) y la mejor velocidad global.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const userFindUnique = vi.hoisted(() => vi.fn());
const groupByMock = vi.hoisted(() => vi.fn());
const countMock = vi.hoisted(() => vi.fn());
const findManyMock = vi.hoisted(() => vi.fn());
const findFirstMock = vi.hoisted(() => vi.fn());
const queryRawMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    pigeon: { count: async () => 0, groupBy: async () => [], findUnique: async () => ({ name: 'Rayo' }) },
    breeding: { count: async () => 0, groupBy: async () => [], findMany: async () => [] },
    treatment: { count: async () => 0, groupBy: async () => [] },
    capture: {
      count: (...a: unknown[]) => countMock(...a),
      groupBy: (...a: unknown[]) => groupByMock(...a),
      findMany: (...a: unknown[]) => findManyMock(...a),
    },
    transaction: { groupBy: async () => [], findFirst: (...a: unknown[]) => findFirstMock(...a) },
    round: { findMany: async () => [] },
    $queryRaw: (...a: unknown[]) => queryRawMock(...a),
  },
}));

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));
const proMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/freemium', async () => {
  const actual = await vi.importActual<typeof import('@/lib/freemium')>('@/lib/freemium');
  return { ...actual, requireProFeature: vi.fn(async () => (proMock() ? null : new Response('{}', { status: 402 }))) };
});
const quotaMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit', async () => {
  const actual = await vi.importActual<typeof import('@/lib/rate-limit')>('@/lib/rate-limit');
  return { ...actual, checkReportRateLimit: (...a: unknown[]) => quotaMock(...a) };
});

import { GET } from '@/app/api/statistics/route';

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  proMock.mockReturnValue(true); // Pro: pasa el candado
  quotaMock.mockResolvedValue({ allowed: true, retryAfter: 0 });
  userFindUnique.mockResolvedValue({ id: 'user-1', createdAt: new Date() });
  countMock.mockResolvedValue(0);
  queryRawMock.mockResolvedValue([]);
  findFirstMock.mockResolvedValue(null);
  findManyMock.mockResolvedValue([]);
  // La ruta llama groupBy varias veces (sexo/rol/raza/enfermedad/clima…):
  // mock genérico vacío por defecto
  groupByMock.mockResolvedValue([]);
});

function req(): NextRequest {
  return new NextRequest('https://palomagest.test/api/statistics');
}

describe('GET /api/statistics — correlación clima (V5 Fase D, P3-4)', () => {
  it('Free sin Pro → 402 (estadísticas avanzadas siguen siendo Pro)', async () => {
    proMock.mockReturnValue(false);
    const res = await GET(req());
    expect(res.status).toBe(402);
  });

  it('weatherPerformance: condición → capturas + velocidad promedio de las capturas CON jornada', async () => {
    // Jornada: 12 km con suelta 08:00 — capturas de 09:00 (200 m/min)
    vi.mocked(findManyMock).mockResolvedValue([
      { weatherConditions: 'Soleado', windDirection: 'N', capturerPigeonId: 'pigeon-1', roundId: 'round-1', captureTime: '09:00' },
      { weatherConditions: 'Nublado', windDirection: 'S', capturerPigeonId: 'pigeon-1', roundId: 'round-1', captureTime: null },
    ]);
    // El findMany de rounds (para el join) — mismo mock de db.round
    const { db } = await import('@/lib/db');
    // @ts-expect-error: mock parcial del módulo
    vi.spyOn(db.round, 'findMany').mockResolvedValue([{ id: 'round-1', distanceKm: 12, releaseTime: '08:00' }]);
    // Los conteos agrupados de clima:
    groupByMock.mockImplementation(async (args: { by: string[] }) => {
      if (args.by.includes('weatherConditions')) {
        return [{ weatherConditions: 'Soleado', _count: 3 }, { weatherConditions: 'Nublado', _count: 1 }];
      }
      if (args.by.includes('rival')) {
        return [{ rival: 'El Ruso', _count: 2 }];
      }
      return [];
    });

    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    // Correlación clima: Soleado tiene velocidad (200); Nublado no (null)
    expect(body.captureStats.weatherPerformance['Soleado']).toEqual({ count: 3, avgVelocity: 200 });
    expect(body.captureStats.weatherPerformance['Nublado']).toEqual({ count: 1, avgVelocity: null });
    // Viento por dirección (solo capturas con velocidad computable)
    expect(body.captureStats.windDirectionPerformance['N']).toEqual({ count: 1, avgVelocity: 200 });
    // Rivalidades (opt-in): capturas frente al rival
    expect(body.captureStats.rivalries).toEqual([{ name: 'El Ruso', count: 2 }]);
    // Mejor marca global
    expect(body.captureStats.bestVelocity).toBe(200);
    expect(body.captureStats.bestVelocityCaptorId).toBe('pigeon-1');
  });

  it('sin jornadas con distancia → correlación presente pero sin velocidades', async () => {
    vi.mocked(findManyMock).mockResolvedValue([
      { weatherConditions: 'Soleado', windDirection: null, capturerPigeonId: 'pigeon-1', roundId: 'round-1', captureTime: '09:00' },
    ]);
    const { db } = await import('@/lib/db');
    // @ts-expect-error: mock parcial del módulo
    vi.spyOn(db.round, 'findMany').mockResolvedValue([{ id: 'round-1', distanceKm: null, releaseTime: null }]);
    groupByMock.mockImplementation(async (args: { by: string[] }) => {
      if (args.by.includes('weatherConditions')) return [{ weatherConditions: 'Soleado', _count: 2 }];
      return [];
    });

    const res = await GET(req());
    const body = await res.json();
    expect(body.captureStats.weatherPerformance['Soleado']).toEqual({ count: 2, avgVelocity: null });
    expect(body.captureStats.bestVelocity).toBeNull();
  });
});
