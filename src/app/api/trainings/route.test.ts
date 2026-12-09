// ============================================
// TESTS: /api/trainings — Entrenamientos (V5 Fase D, P3-5)
// ============================================
// Contrato del POST: 401 → 402 Free (2 entrenamientos) → 400
// validaciones → 404 de ejemplares ajenos → 201 con el grupo (pivote)
// dentro de la MISMA transacción. El GET lista con pigeonIds planos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

// Mock ÚNICO de la BD: el route usa db.* fuera de la tx (findMany/count)
// y tx.* dentro (create + pivote) — ambos reciben los MISMOS mocks.
vi.mock('@/lib/db', () => {
  const trainingFindManyM = vi.fn();
  const pigeonCountM = vi.fn();
  const trainingCreateM = vi.fn();
  const trainingPigeonCreateManyM = vi.fn();
  const models = {
    training: {
      findMany: (...a: unknown[]) => trainingFindManyM(...a),
      create: (...a: unknown[]) => trainingCreateM(...a),
    },
    trainingPigeon: { createMany: (...a: unknown[]) => trainingPigeonCreateManyM(...a) },
    pigeon: { count: (...a: unknown[]) => pigeonCountM(...a) },
  };
  return {
    db: {
      ...models,
      $transaction: async (fn: (tx: typeof models) => Promise<unknown>) => fn(models),
    },
    __mocks: {
      trainingFindMany: trainingFindManyM,
      pigeonCount: pigeonCountM,
      trainingCreate: trainingCreateM,
      trainingPigeonCreateMany: trainingPigeonCreateManyM,
    },
  };
});

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));
const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));
const quotaDenyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/freemium', async () => {
  const actual = await vi.importActual<typeof import('@/lib/freemium')>('@/lib/freemium');
  return { ...actual, requireFreeTierQuota: (...a: unknown[]) => quotaDenyMock(...a) };
});

import { GET, POST } from '@/app/api/trainings/route';
// @ts-expect-error: mocks internos expuestos por el factory del vi.mock
const m = (await import('@/lib/db')).__mocks;

function req(body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/trainings', {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const baseBody = {
  date: '2026-12-11',
  distanceKm: 10,
  durationMin: 75,
  notes: 'Tirón matutino',
  pigeonIds: ['pigeon-1', 'pigeon-2'],
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true);
  quotaDenyMock.mockResolvedValue(null); // Pro por defecto: sin denegación
  m.pigeonCount.mockResolvedValue(2);
  m.trainingFindMany.mockResolvedValue([]);
  m.trainingCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: 'training-new',
    ...args.data,
    date: args.data.date as Date,
    createdAt: new Date(),
    updatedAt: new Date(),
  })) as unknown as typeof m.trainingCreate);
  m.trainingPigeonCreateMany.mockResolvedValue({ count: 2 });
});

describe('POST /api/trainings', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await POST(req(baseBody));
    expect(res.status).toBe(401);
  });

  it('Free con 2 entrenamientos → 402 («Free básico / Pro completo»)', async () => {
    quotaDenyMock.mockResolvedValue(new NextResponse(JSON.stringify({ code: 'FREE_LIMIT_REACHED', entity: 'training' }), { status: 402 }));
    const res = await POST(req(baseBody));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('training');
  });

  it('fecha ausente/inválida → 400', async () => {
    expect((await POST(req({ ...baseBody, date: undefined }))).status).toBe(400);
    expect((await POST(req({ ...baseBody, date: 'ayer' }))).status).toBe(400);
  });

  it('distancia/duración fuera de rango → 400', async () => {
    expect((await POST(req({ ...baseBody, distanceKm: 0 }))).status).toBe(400);
    expect((await POST(req({ ...baseBody, durationMin: 9999 }))).status).toBe(400);
  });

  it('ejemplares ajenos al palomar → 404 (aislamiento por cuenta)', async () => {
    m.pigeonCount.mockResolvedValue(1); // 1 de los 2 es del usuario
    const res = await POST(req(baseBody));
    expect(res.status).toBe(404);
    expect((await res.json()).error).toContain('palomar');
  });

  it('entrenamiento válido → 201 con el grupo dentro de la misma tx', async () => {
    const res = await POST(req(baseBody));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.pigeonIds).toEqual(['pigeon-1', 'pigeon-2']);
    expect(m.trainingPigeonCreateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: [{ trainingId: 'training-new', pigeonId: 'pigeon-1' }, { trainingId: 'training-new', pigeonId: 'pigeon-2' }] }),
    );
  });

  it('sin participantes también es válido (entrenamiento individual abierto)', async () => {
    const res = await POST(req({ ...baseBody, pigeonIds: [] }));
    expect(res.status).toBe(201);
    expect(m.trainingPigeonCreateMany).not.toHaveBeenCalled();
  });
});

describe('GET /api/trainings', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req(undefined));
    expect(res.status).toBe(401);
  });

  it('lista con pigeonIds planos y grupo resuelto (patrón del pull)', async () => {
    m.trainingFindMany.mockResolvedValue([
      {
        id: 't1',
        date: new Date('2026-12-11'),
        distanceKm: 10,
        durationMin: 75,
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        pigeons: [
          { pigeonId: 'pigeon-1', pigeon: { id: 'pigeon-1', name: 'Sed A', color: 'Gris', sex: 'MALE', role: 'SEDUCTOR', photo: null } },
        ],
      },
    ]);
    const res = await GET(req(undefined));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body[0].pigeonIds).toEqual(['pigeon-1']);
    expect(body[0].pigeons[0].name).toBe('Sed A');
  });
});
