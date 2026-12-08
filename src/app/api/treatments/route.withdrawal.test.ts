// ============================================
// TESTS: GET /api/treatments — contrato de retirada (V5 Fase C, P2-2)
// ============================================
// El listado expone los campos aditivos de la retirada (snapshot de
// días + ventana ISO + estado HOY) sin romper el contrato v4: filas
// sin retirada llegan como días 0 / ventana null / badge apagado.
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

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

function baseTreatment(overrides: Record<string, unknown>) {
  return {
    id: 't-1',
    userId: 'user-1',
    disease: 'Salmonelosis (Paratifosis)',
    medication: 'Enrofloxacino (Baytril)',
    dosage: '1 ml',
    frequency: 'C/24h',
    startDate: new Date(Date.now() - 12 * 86_400_000),
    endDate: new Date(Date.now() - 2 * 86_400_000), // terminó hace 2 días
    duration: 10,
    veterinarian: null,
    observations: null,
    isAllLoft: false,
    createdAt: new Date(),
    updatedAt: new Date(),
    deletedAt: null,
    treatmentPigeons: [],
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
});

describe('GET /api/treatments — campos de retirada (aditivos)', () => {
  it('tratamiento V4 sin retirada → días 0, ventana null, badge apagado', async () => {
    findManyMock.mockResolvedValue([baseTreatment({ withdrawalDays: 0, withdrawalUntil: null })]);
    const res = await GET(req('/api/treatments'));
    expect(res.status).toBe(200);
    const list = await res.json();
    expect(list[0]).toMatchObject({
      withdrawalDays: 0,
      withdrawalUntil: null,
      inWithdrawal: false,
    });
  });

  it('tratamiento con ventana ACTIVA → inWithdrawal true + ventana ISO', async () => {
    const endDate = new Date(Date.now() - 2 * 86_400_000); // terminó hace 2 días
    const until = new Date(endDate.getTime() + 10 * 86_400_000); // retirada 10 → 8 días restantes
    until.setUTCHours(12, 0, 0, 0);
    findManyMock.mockResolvedValue([
      baseTreatment({ endDate, withdrawalDays: 10, withdrawalUntil: until }),
    ]);
    const res = await GET(req('/api/treatments'));
    const list = await res.json();
    expect(list[0].withdrawalDays).toBe(10);
    expect(list[0].withdrawalUntil).toBe(until.toISOString());
    expect(list[0].inWithdrawal).toBe(true);
  });

  it('retirada VENCIDA → la ventana viaja pero el badge queda apagado', async () => {
    const endDate = new Date(Date.now() - 20 * 86_400_000);
    const until = new Date(endDate.getTime() + 10 * 86_400_000); // venció hace 8 días
    findManyMock.mockResolvedValue([
      baseTreatment({ endDate, withdrawalDays: 10, withdrawalUntil: until }),
    ]);
    const res = await GET(req('/api/treatments'));
    const list = await res.json();
    // La ventana se informa (historial), el estado HOY es «liberado»
    expect(list[0].inWithdrawal).toBe(false);
    expect(list[0].withdrawalUntil).toBe(until.toISOString());
  });
});
