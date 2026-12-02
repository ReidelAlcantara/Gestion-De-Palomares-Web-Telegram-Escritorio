// ============================================
// TESTS: wiring de la cuota de reportes en las 5 rutas (Fase 3, ítem 8)
// ============================================
// Aísla el ORDEN del guard: sesión (401/403) → CUOTA (429) → capa de
// datos. Con checkReportRateLimit forzado a "bloqueado", ninguna ruta
// debe tocar la BD — el 429 llega con Retry-After y el mensaje estándar.
// (El conteo exacto del tope se prueba en report-rate-limits.test.ts.)
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// BD espiada: si una ruta con cuota bloqueada intentara consultar, el
// spy lo delata (además de no estar definido → error del test).
const dbMock = vi.hoisted(() => {
  const fn = () => vi.fn();
  return {
    user: { findUnique: fn() },
    pigeon: { count: fn(), findMany: fn(), groupBy: fn() },
    breeding: { count: fn(), findMany: fn(), groupBy: fn() },
    treatment: { count: fn(), findMany: fn(), groupBy: fn() },
    capture: { count: fn(), findMany: fn(), groupBy: fn() },
    transaction: { groupBy: fn(), findMany: fn(), findFirst: fn() },
    $queryRaw: fn(),
  };
});
vi.mock('@/lib/db', () => ({ db: dbMock }));

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
  isAdminUser: vi.fn(),
}));
vi.mock('@/lib/auth', () => ({
  extractUserId: authMock.extractUserId,
  isAdminUser: authMock.isAdminUser,
}));

// checkReportRateLimit forzada a bloqueada; reportQuotaResponse REAL
// (se prueba el 429 que el usuario ve de verdad).
const quotaMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/rate-limit')>();
  return {
    ...actual,
    checkReportRateLimit: quotaMock,
  };
});

import { GET as getStatistics } from '@/app/api/statistics/route';
import { GET as getDashboardStats } from '@/app/api/dashboard/stats/route';
import { GET as getDashboardActivity } from '@/app/api/dashboard/activity/route';
import { GET as getTransactionsSummary } from '@/app/api/transactions/summary/route';
import { GET as getAdminStats } from '@/app/api/admin/stats/route';

function req(path: string): NextRequest {
  return new NextRequest(`https://palomagest.test${path}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('quota-wiring-user');
  authMock.isAdminUser.mockResolvedValue(true);
  dbMock.user.findUnique.mockResolvedValue({ id: 'quota-wiring-user', telegramId: '1' });
  quotaMock.mockResolvedValue({ allowed: false, retryAfter: 42, remaining: 0 });
});

describe('wiring de la cuota: sesión → cuota → BD (5 rutas de reporte)', () => {
  it('401 gana a la cuota: sin sesión no se consulta ni cuenta nada', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await getDashboardStats(req('/api/dashboard/stats'));
    expect(res.status).toBe(401);
    expect(quotaMock).not.toHaveBeenCalled();
    expect(dbMock.user.findUnique).not.toHaveBeenCalled();
  });

  it.each([
    ['/api/statistics', getStatistics, 'statistics'],
    ['/api/dashboard/stats', getDashboardStats, 'dashboard-stats'],
    ['/api/dashboard/activity', getDashboardActivity, 'dashboard-activity'],
    ['/api/transactions/summary', getTransactionsSummary, 'transactions-summary'],
    ['/api/admin/stats', getAdminStats, 'admin-stats'],
  ] as const)('%s → 429 con Retry-After sin tocar la BD', async (path, get, kind) => {
    const res = await get(req(path));
    expect(res.status).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('42');
    const body = await res.json();
    expect(String(body.error)).toContain('límite');
    // La cuota se pidió con el kind correcto de esa ruta
    expect(quotaMock).toHaveBeenCalledWith('quota-wiring-user', kind);
    // NINGUNA query de reporte llegó a ejecutarse
    expect(dbMock.user.findUnique.mock.calls.filter((c) => c[0]?.where?.id === 'quota-wiring-user' && path === '/api/statistics')).toHaveLength(0);
    expect(dbMock.pigeon.count).not.toHaveBeenCalled();
    expect(dbMock.pigeon.findMany).not.toHaveBeenCalled();
    expect(dbMock.transaction.groupBy).not.toHaveBeenCalled();
    expect(dbMock.breeding.count).not.toHaveBeenCalled();
    expect(dbMock.capture.count).not.toHaveBeenCalled();
    expect(dbMock.treatment.count).not.toHaveBeenCalled();
  });

  it('admin/stats: la cuota se evalúa DESPUÉS del gate de admin (403 sin cuota)', async () => {
    authMock.isAdminUser.mockResolvedValue(false);
    const res = await getAdminStats(req('/api/admin/stats'));
    expect(res.status).toBe(403);
    // No era admin: la cuota no se gastó
    expect(quotaMock).not.toHaveBeenCalled();
  });
});
