// ============================================
// TESTS: /api/health/withdrawal-status — Estado de retirada (V5 Fase C, P2-2)
// ============================================
// Contrato del «aviso al inscribir»:
//   401 sin sesión · 400 sin ids · 404 sin propios · 200 con el
//   estado por ejemplar (ventana + medicamento + días restantes),
//   con recálculo defensivo de tratamientos v4 sin withdrawalUntil.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const pigeonFindMany = vi.hoisted(() => vi.fn());
const treatmentFindMany = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    pigeon: { findMany: (...a: unknown[]) => pigeonFindMany(...a) },
    treatment: { findMany: (...a: unknown[]) => treatmentFindMany(...a) },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/health/withdrawal-status/route';

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  pigeonFindMany.mockResolvedValue([
    { id: 'p-1', name: 'Campeona' },
    { id: 'p-2', name: 'Turista' },
  ]);
  treatmentFindMany.mockResolvedValue([]);
});

describe('GET /api/health/withdrawal-status', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds=p-1'));
    expect(res.status).toBe(401);
  });

  it('sin ids → 400 en español', async () => {
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds='));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('pigeonIds');
  });

  it('sin ejemplares propios → 404', async () => {
    pigeonFindMany.mockResolvedValue([]);
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds=x-1'));
    expect(res.status).toBe(404);
  });

  it('sin tratamientos con retirada → todos fuera de ventana', async () => {
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds=p-1,p-2'));
    expect(res.status).toBe(200);
    const results = await res.json();
    expect(results).toHaveLength(2);
    expect(results[0]).toMatchObject({ pigeonId: 'p-1', inWithdrawal: false, until: null });
  });

  it('tratamiento con ventana activa → bloqueado con medicamento y días', async () => {
    // Tratamiento del palomar (isAllLoft) terminó hace 2 días con 10 de retirada
    const end = new Date(Date.now() - 2 * 86_400_000);
    const until = new Date(end.getTime() + 10 * 86_400_000);
    until.setUTCHours(12, 0, 0, 0);
    treatmentFindMany.mockResolvedValue([
      {
        medication: 'Enrofloxacino (Baytril)',
        disease: 'Salmonelosis (Paratifosis)',
        startDate: new Date(Date.now() - 12 * 86_400_000),
        endDate: end,
        withdrawalDays: 10,
        withdrawalUntil: until,
        isAllLoft: true,
        treatmentPigeons: [],
      },
    ]);
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds=p-1,p-2'));
    expect(res.status).toBe(200);
    const results = await res.json();
    // El tratamiento de TODO el palomar cubre a ambos ejemplares
    for (const r of results) {
      expect(r.inWithdrawal).toBe(true);
      expect(r.medication).toBe('Enrofloxacino (Baytril)');
      expect(r.daysRemaining).toBeGreaterThan(0);
      expect(r.until).toBe(until.toISOString());
    }
  });

  it('DEFENSIVA: tratamiento v4 sin withdrawalUntil se recalcula en memoria', async () => {
    // El snapshot faltante (columna nueva null) NO debe cegar el estado:
    // withdrawalDays presente → la ventana se recalcular como el servidor
    const end = new Date(Date.now() - 1 * 86_400_000);
    treatmentFindMany.mockResolvedValue([
      {
        medication: 'Doxiciclina',
        disease: 'Ornitosis',
        startDate: new Date(Date.now() - 8 * 86_400_000),
        endDate: end,
        withdrawalDays: 10,
        withdrawalUntil: null, // ← columna nueva sin valor (fila v4)
        isAllLoft: false,
        treatmentPigeons: [{ pigeonId: 'p-1' }],
      },
    ]);
    const res = await GET(req('/api/health/withdrawal-status?pigeonIds=p-1,p-2'));
    expect(res.status).toBe(200);
    const results = await res.json();
    const p1 = results.find((r: { pigeonId: string }) => r.pigeonId === 'p-1');
    const p2 = results.find((r: { pigeonId: string }) => r.pigeonId === 'p-2');
    // Solo la vinculada queda en ventana (el tratamiento no es del palomar)
    expect(p1.inWithdrawal).toBe(true);
    expect(p1.until).not.toBeNull();
    expect(p2.inWithdrawal).toBe(false);
  });
});
