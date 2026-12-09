// ============================================
// TESTS: /api/seasons — Temporadas (V5 Fase D, P3-1)
// ============================================
// Contrato del POST: 401 → 402 Free (2 temporadas) → 400 validaciones
// → 201. El GET lista con conteos de jornadas/capturas y materializa
// la «temporada por omisión» (capturas sin jornada — la historia v4)
// como registro virtual id 'default' SIN fila en BD.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

const seasonFindMany = vi.hoisted(() => vi.fn());
const seasonCreate = vi.hoisted(() => vi.fn());
const roundFindMany = vi.hoisted(() => vi.fn());
const captureGroupBy = vi.hoisted(() => vi.fn());
const captureCount = vi.hoisted(() => vi.fn());
const roundGroupBy = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    season: {
      findMany: (...a: unknown[]) => seasonFindMany(...a),
      create: (...a: unknown[]) => seasonCreate(...a),
    },
    round: {
      findMany: (...a: unknown[]) => roundFindMany(...a),
      groupBy: (...a: unknown[]) => roundGroupBy(...a),
    },
    capture: {
      groupBy: (...a: unknown[]) => captureGroupBy(...a),
      count: (...a: unknown[]) => captureCount(...a),
    },
  },
}));

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));
const quotaDenyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/freemium', async () => {
  const actual = await vi.importActual<typeof import('@/lib/freemium')>('@/lib/freemium');
  return { ...actual, requireFreeTierQuota: (...a: unknown[]) => quotaDenyMock(...a) };
});

import { GET, POST } from '@/app/api/seasons/route';

function req(body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/seasons', {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  quotaDenyMock.mockResolvedValue(null);
  seasonFindMany.mockResolvedValue([
    {
      id: 'season-1',
      name: 'Temporada 2026',
      startDate: new Date('2026-11-01'),
      endDate: null,
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      _count: { rounds: 3 },
    },
  ]);
  roundFindMany.mockResolvedValue([
    { id: 'r1', seasonId: 'season-1' },
    { id: 'r2', seasonId: 'season-1' },
    { id: 'r3', seasonId: null },
  ]);
  captureGroupBy.mockResolvedValue([{ roundId: 'r1', _count: 5 }]);
  captureCount.mockResolvedValue(7);
  roundGroupBy.mockResolvedValue([{ seasonId: 'season-1', _count: 2 }]);
  seasonCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: 'season-new',
    ...args.data,
    startDate: args.data.startDate as Date | null,
    endDate: args.data.endDate as Date | null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })) as unknown as typeof seasonCreate);
});

describe('POST /api/seasons', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req({ name: 'Temporada 2027' }));
    expect(res.status).toBe(401);
  });

  it('Free con 2 temporadas → 402 («Free básico / Pro completo»)', async () => {
    quotaDenyMock.mockResolvedValue(new NextResponse(JSON.stringify({ code: 'FREE_LIMIT_REACHED', entity: 'season' }), { status: 402 }));
    const res = await POST(req({ name: 'Temporada 2027' }));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('season');
  });

  it('sin nombre → 400 en español', async () => {
    const res = await POST(req({ name: ' ' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('nombre');
  });

  it('cierre anterior al inicio → 400', async () => {
    const res = await POST(req({ name: 'T', startDate: '2026-12-10', endDate: '2026-12-01' }));
    expect(res.status).toBe(400);
  });

  it('temporada válida → 201 (fechas opcionales)', async () => {
    const res = await POST(req({ name: 'Temporada 2027', startDate: '2026-12-01' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.name).toBe('Temporada 2027');
  });
});

describe('GET /api/seasons', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req(undefined));
    expect(res.status).toBe(401);
  });

  it('materializa la «temporada por omisión» (id default) sin fila en BD', async () => {
    const res = await GET(req(undefined));
    expect(res.status).toBe(200);
    const body = await res.json();
    const def = body.find((s: { id: string }) => s.id === 'default');
    expect(def).toBeDefined();
    expect(def.isDefault).toBe(true);
    expect(def.captureCount).toBe(7); // capturas sin jornada (historia v4)
    expect(def.roundCount).toBe(1); // jornadas sueltas
  });

  it('las temporadas reales llevan sus conteos de jornadas/capturas', async () => {
    const res = await GET(req(undefined));
    const body = await res.json();
    const s = body.find((x: { id: string }) => x.id === 'season-1');
    expect(s.roundCount).toBe(3);
    expect(s.captureCount).toBe(5); // capturas de la jornada r1
    expect(s.openRoundCount).toBe(2);
  });
});
