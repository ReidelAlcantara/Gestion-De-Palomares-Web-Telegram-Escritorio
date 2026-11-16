// ============================================
// TESTS: GET /api/dashboard/stats — KPIs v4.3.0
// (v4.3.0, sprint dashboard)
// ============================================
// Contrato nuevo: activeTreatments (vigentes hoy) sustituye a
// recentTreatments (creados en 30 días); se suman upcomingHatches y
// overdueHatches sobre expectedHatchDate. Orden verificado:
// auth (401) → usuario (404) → datos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const countPigeon = vi.hoisted(() => vi.fn());
const countBreeding = vi.hoisted(() => vi.fn());
const countTreatment = vi.hoisted(() => vi.fn());
const countCapture = vi.hoisted(() => vi.fn());
const findUser = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => findUser(...a) },
    pigeon: { count: (...a: unknown[]) => countPigeon(...a) },
    breeding: { count: (...a: unknown[]) => countBreeding(...a) },
    treatment: { count: (...a: unknown[]) => countTreatment(...a) },
    capture: { count: (...a: unknown[]) => countCapture(...a) },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/dashboard/stats/route';

function req(): NextRequest {
  return new NextRequest('https://palomagest.test/api/dashboard/stats');
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findUser.mockResolvedValue({ id: 'user-1' });
  countPigeon.mockResolvedValue(10);
  // Orden de las 3 llamadas: active, upcoming, overdue
  countBreeding.mockResolvedValueOnce(3).mockResolvedValueOnce(2).mockResolvedValueOnce(1);
  countTreatment.mockResolvedValue(4);
  countCapture.mockResolvedValue(5);
});

describe('GET /api/dashboard/stats — contrato v4.3.0', () => {
  it('sin sesión → 401 sin tocar la BD', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
    expect(findUser).not.toHaveBeenCalled();
  });

  it('usuario inexistente → 404', async () => {
    findUser.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(404);
  });

  it('devuelve los 7 campos del contrato nuevo (sin recentTreatments)', async () => {
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      totalPigeons: 10,
      activePigeons: 10,
      activeBreedings: 3,
      activeTreatments: 4,
      capturesThisMonth: 5,
      upcomingHatches: 2,
      overdueHatches: 1,
    });
    expect(body).not.toHaveProperty('recentTreatments');
  });

  it('activeTreatments: vigente HOY (start <= fin de hoy, end >= inicio de hoy)', async () => {
    await GET(req());
    const where = countTreatment.mock.calls[0][0].where;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    expect(where.startDate.lte.getTime()).toBe(endOfToday.getTime());
    expect(where.endDate.gte.getTime()).toBe(startOfToday.getTime());
    expect(where.deletedAt).toBeNull();
    expect(where.userId).toBe('user-1');
  });

  it('upcomingHatches: ventana [hoy, hoy+7] y estados no cerrados', async () => {
    await GET(req());
    const where = countBreeding.mock.calls[1][0].where; // 2ª llamada a breeding
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const inSevenDays = new Date(startOfToday.getTime() + 7 * 86_400_000);
    expect(where.state).toEqual({ notIn: ['COMPLETED', 'FAILED'] });
    expect(where.expectedHatchDate.gte.getTime()).toBe(startOfToday.getTime());
    expect(where.expectedHatchDate.lte.getTime()).toBe(inSevenDays.getTime());
  });

  it('overdueHatches: fecha pasada con cría aún en huevos/incubación', async () => {
    await GET(req());
    const where = countBreeding.mock.calls[2][0].where; // 3ª llamada a breeding
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    expect(where.state).toEqual({ in: ['EGGS_LAID', 'INCUBATING'] });
    expect(where.expectedHatchDate.lt.getTime()).toBe(startOfToday.getTime());
  });

  it('los KPIs base siguen respetando las tumbas del sync (B7)', async () => {
    await GET(req());
    expect(countPigeon.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(countPigeon.mock.calls[1][0].where).toMatchObject({ status: 'ACTIVE', deletedAt: null });
    expect(countBreeding.mock.calls[0][0].where.deletedAt).toBeNull();
    expect(countCapture.mock.calls[0][0].where.deletedAt).toBeNull();
  });
});
