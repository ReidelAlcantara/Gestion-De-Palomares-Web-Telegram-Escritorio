// ============================================
// TESTS: /api/rounds — Jornadas (V5 Fase D, P3-2)
// ============================================
// Contrato del POST: 401 sin sesión → 402 Free (4 jornadas ABIERTAS) →
// 400 validaciones (número, fecha, distancia, hora HH:mm) → 404 de la
// temporada ajena → 201 abierta. El GET lista con conteo de capturas.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const seasonFindFirst = vi.hoisted(() => vi.fn());
const roundCreate = vi.hoisted(() => vi.fn());
const roundFindMany = vi.hoisted(() => vi.fn());
const captureGroupBy = vi.hoisted(() => vi.fn());
const roundCount = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    season: { findFirst: (...a: unknown[]) => seasonFindFirst(...a) },
    round: {
      create: (...a: unknown[]) => roundCreate(...a),
      findMany: (...a: unknown[]) => roundFindMany(...a),
      count: (...a: unknown[]) => roundCount(...a),
    },
    capture: { groupBy: (...a: unknown[]) => captureGroupBy(...a) },
  },
}));

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));
const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { GET, POST } from '@/app/api/rounds/route';

function req(body?: unknown, url = '/api/rounds'): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const baseBody = {
  seasonId: 'season-1',
  number: 3,
  date: '2026-12-12',
  releasePoint: 'Loma del Sur',
  distanceKm: 12.5,
  releaseTime: '08:00',
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true); // Pro: sin límite por defecto
  roundCount.mockResolvedValue(0);
  seasonFindFirst.mockResolvedValue({ id: 'season-1' });
  captureGroupBy.mockResolvedValue([]);
  roundFindMany.mockResolvedValue([]);
  roundCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: 'round-new',
    status: 'OPEN', // default de la BD (el route no lo manda — Prisma lo aplica)
    ...args.data,
    date: args.data.date as Date,
    createdAt: new Date('2026-12-09T00:00:00Z'),
    updatedAt: new Date('2026-12-09T00:00:00Z'),
  })) as unknown as typeof roundCreate);
});

describe('POST /api/rounds', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(401);
  });

  it('Free con 4 jornadas ABIERTAS → 402 (cerrar libera el cupo)', async () => {
    premiumMock.mockResolvedValue(false);
    roundCount.mockResolvedValue(4);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('round');
  });

  it('número no entero/positivo → 400', async () => {
    const res = await POST(req({ ...baseBody, number: 0 }));
    expect(res.status).toBe(400);
    const res2 = await POST(req({ ...baseBody, number: 2.5 }));
    expect(res2.status).toBe(400);
  });

  it('fecha ausente/inválida → 400', async () => {
    const res = await POST(req({ ...baseBody, date: undefined }));
    expect(res.status).toBe(400);
    const res2 = await POST(req({ ...baseBody, date: 'no-fecha' }));
    expect(res2.status).toBe(400);
  });

  it('temporada ajena/inexistente → 404 (aislamiento por cuenta)', async () => {
    seasonFindFirst.mockResolvedValue(null);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toContain('temporada');
  });

  it('distancia inválida (0 / >2000 / no numérica) → 400', async () => {
    expect((await POST(req({ ...baseBody, distanceKm: 0 }))).status).toBe(400);
    expect((await POST(req({ ...baseBody, distanceKm: 9999 }))).status).toBe(400);
    expect((await POST(req({ ...baseBody, distanceKm: 'lejos' }))).status).toBe(400);
  });

  it('hora de suelta malformada → 400 (motor puro como validador)', async () => {
    const res = await POST(req({ ...baseBody, releaseTime: '8 AM' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('HH:mm');
  });

  it('jornada válida → 201 abierta con distancia y hora', async () => {
    const res = await POST(req(baseBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe('OPEN');
    expect(body.distanceKm).toBe(12.5);
    expect(body.releaseTime).toBe('08:00');
  });

  it('jornada sin temporada (temporada por omisión) es válida', async () => {
    const res = await POST(req({ ...baseBody, seasonId: null }));
    expect(res.status).toBe(201);
    expect(roundCreate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ seasonId: null }) }),
    );
  });
});

describe('GET /api/rounds', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req(undefined));
    expect(res.status).toBe(401);
  });

  it('lista con conteo de capturas por jornada (agregado en BD)', async () => {
    roundFindMany.mockResolvedValue([
      {
        id: 'r1',
        seasonId: 's1',
        number: 1,
        date: new Date('2026-12-10'),
        releasePoint: 'Loma',
        distanceKm: 10,
        releaseTime: '08:00',
        status: 'OPEN',
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    captureGroupBy.mockResolvedValue([{ roundId: 'r1', _count: 4 }]);
    const res = await GET(req(undefined));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[0].captureCount).toBe(4);
  });

  it('?status=OPEN filtra solo las abiertas (selector del formulario)', async () => {
    await GET(req(undefined, '/api/rounds?status=OPEN'));
    expect(roundFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ status: 'OPEN' }) }),
    );
  });
});
