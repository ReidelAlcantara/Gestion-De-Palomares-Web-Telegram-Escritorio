// ============================================
// TESTS: /api/health/protocols — Calendario sanitario (V5 Fase C, P2-1)
// ============================================
// Contrato del POST:
//   401 sin sesión → 402 Free (1 plan activo) → 400 validaciones →
//   201 con retiro prefilled del vademécum + recordatorio materializado.
// El GET lista con próxima ocurrencia (contrato de la pestaña).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const protocolCount = vi.hoisted(() => vi.fn());
const protocolCreate = vi.hoisted(() => vi.fn());
const pigeonCount = vi.hoisted(() => vi.fn());
const notifFindFirst = vi.hoisted(() => vi.fn());
const notifCreate = vi.hoisted(() => vi.fn());
const protocolFindMany = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    healthProtocol: {
      count: (...a: unknown[]) => protocolCount(...a),
      create: (...a: unknown[]) => protocolCreate(...a),
      findMany: (...a: unknown[]) => protocolFindMany(...a),
    },
    pigeon: { count: (...a: unknown[]) => pigeonCount(...a) },
    notification: {
      findFirst: (...a: unknown[]) => notifFindFirst(...a),
      create: (...a: unknown[]) => notifCreate(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { GET, POST } from '@/app/api/health/protocols/route';

function req(body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/health/protocols', {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const baseBody = {
  name: 'Vacunación paramixo anual',
  medication: 'Vacuna Paramixovirosis',
  dosage: '1 dosis subcutánea',
  intervalDays: 365,
  anchorDate: '2026-12-15',
  isAllLoft: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true); // Pro: sin límite por defecto
  protocolCount.mockResolvedValue(0);
  pigeonCount.mockResolvedValue(1);
  notifFindFirst.mockResolvedValue(null);
  notifCreate.mockResolvedValue({});
  protocolCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: 'proto-new',
    ...args.data,
    anchorDate: args.data.anchorDate as Date,
    createdAt: new Date('2026-12-09T00:00:00Z'),
    updatedAt: new Date('2026-12-09T00:00:00Z'),
  })) as unknown as typeof protocolCreate);
});

describe('POST /api/health/protocols', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(401);
  });

  it('Free ya con 1 plan activo → 402 (calendario «Free básico / Pro completo»)', async () => {
    premiumMock.mockResolvedValue(false);
    protocolCount.mockResolvedValue(1);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('healthProtocol');
  });

  it('sin nombre ni medicamento → 400 en español', async () => {
    const res = await POST(req({ ...baseBody, name: ' ', medication: '' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('nombre');
  });

  it('periodicidad degenerada → 400', async () => {
    const res = await POST(req({ ...baseBody, intervalDays: 0 }));
    expect(res.status).toBe(400);
  });

  it('grupo sin ejemplares → 400', async () => {
    const res = await POST(req({ ...baseBody, isAllLoft: false, pigeonIds: [] }));
    expect(res.status).toBe(400);
  });

  it('grupo con palomas ajenas → 404', async () => {
    pigeonCount.mockResolvedValue(0);
    const res = await POST(req({ ...baseBody, isAllLoft: false, pigeonIds: ['ajena-1'] }));
    expect(res.status).toBe(404);
  });

  it('Pro: 201 con retirada del vademécum (vacuna → 7) y materialización', async () => {
    const res = await POST(req(baseBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    // Retirada prefill del vademécum para la Vacuna Paramixovirosis
    expect(body.withdrawalDays).toBe(7);
    // El contrato lleva el aviso veterinario (fuente única)
    expect(typeof body.disclaimer).toBe('string');
    expect(body.disclaimer).toContain('veterinario');
  });

  it('input explícito de retirada manda sobre el vademécum', async () => {
    const res = await POST(req({ ...baseBody, withdrawalDays: 3 }));
    expect(res.status).toBe(201);
    expect((await res.json()).withdrawalDays).toBe(3);
  });

  it('Free con 0 planes activos → 201 (su primer plan cabe)', async () => {
    premiumMock.mockResolvedValue(false);
    protocolCount.mockResolvedValue(0);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(201);
  });
});

describe('GET /api/health/protocols', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it('lista con próxima cita y conteo del grupo', async () => {
    // Ancla a 30 días hacia atrás con intervalo 30 → próxima = ancla + 30 (hoy)
    const anchor = new Date(Date.now() - 30 * 86_400_000);
    protocolFindMany.mockResolvedValue([
      {
        id: 'proto-1',
        name: 'Ciclo mensual tricomoniasis',
        medication: 'Metronidazol (Flagyl)',
        dosage: null,
        intervalDays: 30,
        anchorDate: anchor,
        isAllLoft: false,
        withdrawalDays: 5,
        active: true,
        notes: null,
        protocolPigeons: [
          { pigeon: { id: 'p-1', name: 'Campeona', color: 'Azul', sex: 'FEMALE', role: 'CORREDOR' } },
        ],
        createdAt: new Date('2026-11-01T00:00:00Z'),
        updatedAt: new Date('2026-11-01T00:00:00Z'),
      },
    ]);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const list = await res.json();
    expect(list).toHaveLength(1);
    expect(list[0].pigeonCount).toBe(1);
    expect(list[0].pigeons[0].name).toBe('Campeona');
    // Próxima ocurrencia futura estricta (calculada, ISO)
    expect(list[0].nextOccurrence).not.toBeNull();
    expect(new Date(list[0].nextOccurrence).getTime()).toBeGreaterThan(Date.now() - 1000);
  });
});
