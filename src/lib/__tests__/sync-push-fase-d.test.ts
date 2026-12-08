// ============================================
// TESTS: sync push — entidades de la V5 Fase D (P3)
// ============================================
// El criterio de salida «ciclo offline de jornada» corre por ESTE
// endpoint: crear temporada, abrir jornada, capturar dentro de la
// jornada, cerrar y registrar entrenamientos con su grupo — todo por
// ops del outbox. Contratos cubiertos aquí:
//   1. seasons create aplicado con whitelist
//   2. rounds create con validación de temporada propia (404/ajena → error)
//   3. rounds update con status OPEN/CLOSED (el ciclo cerrar jornada)
//   4. trainings create con grupo (pivote en la MISMA escritura)
//   5. captures create con roundId propio + windDirection de la lista
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const state = {
  seasons: [] as Array<Record<string, unknown>>,
  rounds: [] as Array<Record<string, unknown>>,
  trainings: [] as Array<Record<string, unknown>>,
  trainingPigeons: [] as Array<Record<string, unknown>>,
  captures: [] as Array<Record<string, unknown>>,
  pigeons: [] as Array<Record<string, unknown>>,
  opLog: [] as Array<Record<string, unknown>>,
};

vi.mock('@/lib/db', () => {
  const models = {
    season: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        state.seasons.find(
          (s) => s.id === where.id && s.userId === where.userId && !s.deletedAt,
        ) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.seasons.find((s) => s.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.seasons.push(data);
        return data;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.seasons.find((s) => s.id === where.id);
        if (!row) throw new Error('P2025');
        Object.assign(row, data);
        return row;
      },
      count: async () => 0,
    },
    round: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        state.rounds.find(
          (r) => r.id === where.id && r.userId === where.userId && !r.deletedAt,
        ) ?? null,
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.rounds.find((r) => r.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.rounds.push(data);
        return data;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.rounds.find((r) => r.id === where.id);
        if (!row) throw new Error('P2025');
        Object.assign(row, data);
        return row;
      },
      count: async () => 0,
    },
    training: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.trainings.find((t) => t.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.trainings.push(data);
        return data;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.trainings.find((t) => t.id === where.id);
        if (!row) throw new Error('P2025');
        Object.assign(row, data);
        return row;
      },
      count: async () => 0,
    },
    trainingPigeon: {
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.trainingPigeons.push(...data);
        return { count: data.length };
      },
      deleteMany: async ({ where }: { where: Record<string, unknown> }) => {
        const before = state.trainingPigeons.length;
        state.trainingPigeons = state.trainingPigeons.filter(
          (tp) => tp.trainingId !== where.trainingId,
        );
        return { count: before - state.trainingPigeons.length };
      },
    },
    capture: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.captures.find((c) => c.id === where.id) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        state.captures.push(data);
        return data;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.captures.find((c) => c.id === where.id);
        if (!row) throw new Error('P2025');
        Object.assign(row, data);
        return row;
      },
      count: async () => 0,
    },
    pigeon: {
      findFirst: async ({ where }: { where: Record<string, unknown> }) =>
        state.pigeons.find((p) => p.id === where.id && p.userId === where.userId) ?? null,
      count: async ({ where }: { where: { id: { in: string[] }; userId: string } }) =>
        state.pigeons.filter((p) => where.id.in.includes(p.id as string) && p.userId === where.userId).length,
    },
    syncOpLog: {
      findMany: async () => [],
      createMany: async ({ data }: { data: Array<Record<string, unknown>> }) => {
        state.opLog.push(...data);
        return { count: data.length };
      },
      create: async () => ({}),
    },
    $executeRaw: async () => 0,
    $executeRawUnsafe: async () => 0,
  };
  return {
    db: {
      ...models,
      $transaction: async (fn: (tx: typeof models) => Promise<unknown>) => fn(models),
    },
  };
});

vi.mock('@/lib/auth', () => ({ extractUserId: vi.fn(async () => 'user-1') }));
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: vi.fn(async () => true) }));

import { POST as syncPushPOST } from '@/app/api/sync/push/route';

function pushReq(ops: unknown[]): NextRequest {
  return new NextRequest('https://palomagest.test/api/sync/push', {
    method: 'POST',
    body: JSON.stringify({ ops }),
    headers: { 'Content-Type': 'application/json' },
  });
}

beforeEach(() => {
  state.seasons = [];
  state.rounds = [];
  state.trainings = [];
  state.trainingPigeons = [];
  state.captures = [];
  state.opLog = [];
  state.pigeons = [
    { id: 'pigeon-sed', userId: 'user-1', deletedAt: null },
  ];
});

describe('V5 Fase D: ciclo offline de temporada → jornada (P3-1/P3-2)', () => {
  it('create de temporada aplicado con whitelist (id del cliente)', async () => {
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-season-1',
        entity: 'seasons',
        action: 'create',
        id: 'season-local-1',
        data: { name: 'Temporada 2026', startDate: '2026-11-01T00:00:00.000Z' },
      },
    ]));
    const data = await res.json();
    const op = data.results.find((r: { clientOpId: string }) => r.clientOpId === 'op-season-1');
    expect(op.status).toBe('applied');
    expect(state.seasons[0].name).toBe('Temporada 2026');
    expect(state.seasons[0].id).toBe('season-local-1');
    expect(state.seasons[0].userId).toBe('user-1');
  });

  it('create de temporada sin nombre → error de validación (no se aplica)', async () => {
    const res = await syncPushPOST(pushReq([
      { clientOpId: 'op-season-2', entity: 'seasons', action: 'create', id: 's2', data: {} },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toContain('name');
    expect(state.seasons).toHaveLength(0);
  });

  it('jornada con temporada AJENA → error (aislamiento por cuenta)', async () => {
    state.seasons.push({ id: 'season-otro', userId: 'user-otro', name: 'Ajena', deletedAt: null });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-round-1',
        entity: 'rounds',
        action: 'create',
        id: 'round-local-1',
        data: {
          seasonId: 'season-otro',
          number: 1,
          date: '2026-12-12T00:00:00.000Z',
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toContain('temporada');
    expect(state.rounds).toHaveLength(0);
  });

  it('jornada válida con hora de suelta HH:mm se aplica', async () => {
    state.seasons.push({ id: 'season-mine', userId: 'user-1', name: 'Mía', deletedAt: null });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-round-2',
        entity: 'rounds',
        action: 'create',
        id: 'round-local-2',
        data: {
          seasonId: 'season-mine',
          number: 1,
          date: '2026-12-12T00:00:00.000Z',
          distanceKm: 12.5,
          releaseTime: '08:00',
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('applied');
    expect(state.rounds[0].releaseTime).toBe('08:00');
  });

  it('hora de suelta malformada → error (motor puro como validador)', async () => {
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-round-3',
        entity: 'rounds',
        action: 'create',
        id: 'round-local-3',
        data: { number: 1, date: '2026-12-12T00:00:00.000Z', releaseTime: '8 AM' },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toContain('HH:mm');
  });

  it('CERRAR la jornada offline: update con status CLOSED (el ciclo completo)', async () => {
    state.rounds.push({
      id: 'round-open',
      userId: 'user-1',
      number: 1,
      date: new Date('2026-12-12'),
      status: 'OPEN',
      deletedAt: null,
    });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-round-close',
        entity: 'rounds',
        action: 'update',
        id: 'round-open',
        data: { status: 'CLOSED' },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('applied');
    expect(state.rounds[0].status).toBe('CLOSED');
  });

  it('status inválido → error (lista cerrada OPEN|CLOSED)', async () => {
    state.rounds.push({
      id: 'round-x',
      userId: 'user-1',
      number: 1,
      date: new Date('2026-12-12'),
      status: 'OPEN',
      deletedAt: null,
    });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-round-bad',
        entity: 'rounds',
        action: 'update',
        id: 'round-x',
        data: { status: 'PAUSED' },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
  });
});

describe('V5 Fase D: capturas con jornada/rival/clima pro (P3-2/P3-3/P3-4)', () => {
  it('captura con roundId propio se aplica con los campos pro', async () => {
    state.rounds.push({
      id: 'round-mine',
      userId: 'user-1',
      number: 1,
      date: new Date('2026-12-12'),
      status: 'OPEN',
      deletedAt: null,
    });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-cap-1',
        entity: 'captures',
        action: 'create',
        id: 'cap-local-1',
        data: {
          capturerPigeonId: 'pigeon-sed',
          capturedName: 'Conquistada',
          capturedColor: 'Azul',
          capturedSex: 'FEMALE',
          captureDate: '2026-12-12T00:00:00.000Z',
          roundId: 'round-mine',
          rival: 'El Ruso',
          windDirection: 'NE',
          windSpeedKmh: 15,
          temperatureC: 28,
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('applied');
    expect(state.captures[0].roundId).toBe('round-mine');
    expect(state.captures[0].rival).toBe('El Ruso');
    expect(state.captures[0].windDirection).toBe('NE');
  });

  it('captura con roundId ajeno → error (la jornada no es tuya)', async () => {
    state.rounds.push({
      id: 'round-ajeno',
      userId: 'user-otro',
      number: 1,
      date: new Date('2026-12-12'),
      status: 'OPEN',
      deletedAt: null,
    });
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-cap-2',
        entity: 'captures',
        action: 'create',
        id: 'cap-local-2',
        data: {
          capturerPigeonId: 'pigeon-sed',
          capturedName: 'Ajena',
          capturedColor: 'Azul',
          capturedSex: 'FEMALE',
          captureDate: '2026-12-12T00:00:00.000Z',
          roundId: 'round-ajeno',
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toContain('jornada');
  });

  it('windDirection fuera de la lista cerrada → error', async () => {
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-cap-3',
        entity: 'captures',
        action: 'create',
        id: 'cap-local-3',
        data: {
          capturerPigeonId: 'pigeon-sed',
          capturedName: 'Con viento malo',
          capturedColor: 'Azul',
          capturedSex: 'FEMALE',
          captureDate: '2026-12-12T00:00:00.000Z',
          windDirection: 'NNE',
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toContain('viento');
  });
});

describe('V5 Fase D: entrenamientos con grupo (P3-5)', () => {
  it('create con pigeonIds crea el pivote dentro de la misma escritura', async () => {
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-training-1',
        entity: 'trainings',
        action: 'create',
        id: 'training-local-1',
        data: {
          date: '2026-12-11T00:00:00.000Z',
          distanceKm: 10,
          durationMin: 75,
          pigeonIds: ['pigeon-sed'],
        },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('applied');
    expect(state.trainings).toHaveLength(1);
    expect(state.trainingPigeons).toEqual([
      { trainingId: 'training-local-1', pigeonId: 'pigeon-sed' },
    ]);
  });

  it('pigeonIds con paloma ajena → conflict (grupo del usuario nada más)', async () => {
    const res = await syncPushPOST(pushReq([
      {
        clientOpId: 'op-training-2',
        entity: 'trainings',
        action: 'create',
        id: 'training-local-2',
        data: { date: '2026-12-11T00:00:00.000Z', pigeonIds: ['pigeon-ajeno'] },
      },
    ]));
    const data = await res.json();
    expect(data.results[0].status).toBe('conflict');
    expect(state.trainings).toHaveLength(0);
  });
});
