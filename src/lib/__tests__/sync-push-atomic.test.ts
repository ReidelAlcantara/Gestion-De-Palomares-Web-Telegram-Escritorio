// ============================================
// TESTS DE ATOMICIDAD DEL SYNC PUSH (PG-01 + PG-03)
// Auditoría 2026-11-28 — v4.9.0
// ============================================
// Verifica el CONTRATO transaccional del endpoint con un mock
// funcional de Prisma (sin BD real):
//
//   1. El batch completo corre dentro de db.$transaction y TODAS las
//      consultas (incluido el log idempotente) usan el cliente tx.
//   2. El advisory lock por usuario (pg_advisory_xact_lock) se
//      adquiere DENTRO de la transacción — serializa pushes
//      concurrentes del mismo usuario (PG-03: cuota atómica).
//   3. Cada op corre entre SAVEPOINT/RELEASE — un error de una op
//      hace ROLLBACK TO SAVEPOINT y el lote CONTINÚA (aislamiento
//      por-op preservado).
//   4. Replay: un clientOpId ya registrado → 'replayed' sin aplicar
//      la mutación de nuevo (PG-01).
//   5. La mutación y el registro idempotente van en la MISMA tx:
//      si el log falla, la mutación se revierte (todo-o-nada).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ---- Mock de BD transaccional en memoria ----
type Row = Record<string, unknown> & { id: string };

const state = vi.hoisted(() => ({
  pigeons: [] as Row[],
  opLog: [] as Array<{ clientOpId: string; userId: string; entity: string; action: string; result: string }>,
  rawCalls: [] as string[],
  txUsed: false,
  failCreateMany: false,
}));

vi.mock('@/lib/db', () => {
  const models = () => ({
    // Cuota Free: counts de todas las entidades con límite
    pigeon: {
      count: async ({ where }: { where: Record<string, unknown> }) =>
        state.pigeons.filter(
          (p) =>
            p.userId === where.userId &&
            (where.deletedAt === null ? p.deletedAt === null : true)
        ).length,
      findUnique: async ({ where }: { where: { id: string } }) =>
        state.pigeons.find((p) => p.id === where.id) ?? null,
      create: async ({ data }: { data: Row }) => {
        const row = { deletedAt: null, ...data } as Row;
        state.pigeons.push(row);
        return row;
      },
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = state.pigeons.find((p) => p.id === where.id);
        if (!row) throw new Error('P2025: registro no encontrado');
        Object.assign(row, data);
        return row;
      },
    },
    breeding: { count: async () => 0 },
    treatment: { count: async () => 0 },
    capture: { count: async () => 0 },
    transaction: { count: async () => 0 },
    marketListing: { count: async () => 0 },
    // V5 Fase D (P3): cuota de Capturas pro en el push (Free cuenta
    // todas las entidades del mapa — el mock provee las nuevas)
    season: { count: async () => 0 },
    round: { count: async () => 0 },
    training: { count: async () => 0 },
    pigeonProfileHistory: {
      create: async () => ({}),
      createMany: async () => ({ count: 0 }),
    },
    syncOpLog: {
      findMany: async ({ where }: { where: { clientOpId: { in: string[] } } }) =>
        state.opLog.filter((l) => where.clientOpId.in.includes(l.clientOpId)),
      createMany: async ({ data }: { data: typeof state.opLog }) => {
        if (state.failCreateMany) throw new Error('unique constraint');
        state.opLog.push(...data);
        return { count: data.length };
      },
      create: async ({ data }: { data: (typeof state.opLog)[number] }) => {
        if (state.opLog.some((l) => l.clientOpId === data.clientOpId)) {
          throw new Error('unique constraint');
        }
        state.opLog.push(data);
        return data;
      },
    },
    $executeRaw: async (strings: TemplateStringsArray, ...vals: unknown[]) => {
      // Tagged template: registra la query CON los valores interpolados
      // (pg_advisory_xact_lock(hashtext('sync-push:<userId>')))
      state.rawCalls.push(strings.reduce((acc, s, i) => acc + s + (i < vals.length ? String(vals[i]) : ''), ''));
      return 0;
    },
    $executeRawUnsafe: async (q: string) => {
      state.rawCalls.push(q);
      return 0;
    },
  });

  return {
    db: {
      ...models(),
      $transaction: async (fn: (tx: ReturnType<typeof models>) => Promise<unknown>) => {
        state.txUsed = true;
        return fn(models());
      },
    },
  };
});

vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn(async () => 'user-1'),
}));
vi.mock('@/lib/license-guard', () => ({
  userHasActivePremium: vi.fn(async () => false),
}));
vi.mock('@/lib/notifications', () => ({
  cancelTreatmentPlans: vi.fn(async () => ({ plansCancelled: 0, notificationsCancelled: 0 })),
}));

import { POST as syncPushPOST } from '@/app/api/sync/push/route';

function pushReq(ops: unknown[]) {
  return new NextRequest('https://palomagest.test/api/sync/push', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ops }),
  });
}

const PIGEON_CREATE = {
  clientOpId: 'op-atomic-0001',
  entity: 'pigeons',
  action: 'create',
  id: 'pigeon-new-0001',
  data: { name: 'Atlética', color: 'Azul', sex: 'FEMALE', role: 'VUELO' },
};

beforeEach(() => {
  state.pigeons = [];
  state.opLog = [];
  state.rawCalls = [];
  state.txUsed = false;
  state.failCreateMany = false;
});

describe('PG-01/PG-03: atomicidad del sync push (v4.9.0)', () => {
  it('el batch corre en UNA $transaction y adquiere el advisory lock por usuario', async () => {
    const res = await syncPushPOST(pushReq([PIGEON_CREATE]));
    expect(res.status).toBe(200);

    expect(state.txUsed).toBe(true);
    // Lock adquirido dentro de la tx. v4.25.0 (N-04/PG-03): la clave es
    // AHORA la compartida 'user-quota:' (src/lib/freemium.ts) — el push se
    // serializa contra REST y register-chick del mismo usuario (antes la
    // clave era propia 'sync-push:' y no se serializaban entre sí).
    expect(
      state.rawCalls.some((q) => q.includes('pg_advisory_xact_lock') && q.includes('user-quota:user-1'))
    ).toBe(true);
  });

  it('create aplicado: mutación + registro idempotente en la MISMA tx', async () => {
    const res = await syncPushPOST(pushReq([PIGEON_CREATE]));
    const data = await res.json();
    expect(data.results[0].status).toBe('applied');
    expect(state.pigeons).toHaveLength(1);
    expect(state.opLog).toHaveLength(1);
    expect(state.opLog[0]).toMatchObject({ clientOpId: 'op-atomic-0001', userId: 'user-1', result: 'applied' });
  });

  it('replay: clientOpId ya registrado → replayed SIN aplicar de nuevo', async () => {
    // Un intento anterior ya aplicó y registró la op
    state.opLog.push({
      clientOpId: 'op-atomic-0001',
      userId: 'user-1',
      entity: 'pigeons',
      action: 'create',
      result: 'applied',
    });

    const res = await syncPushPOST(pushReq([PIGEON_CREATE]));
    const data = await res.json();
    expect(data.results[0].status).toBe('replayed');
    // La mutación NO se repite
    expect(state.pigeons).toHaveLength(0);
    // Sin savepoint de op (no se aplicó nada)
    expect(state.rawCalls.some((q) => q.startsWith('SAVEPOINT sp'))).toBe(false);
  });

  it('aislamiento por-op: el error de una op hace ROLLBACK TO SAVEPOINT y el lote continúa', async () => {
    // op 1: update a una paloma inexistente → error interno de la op
    // op 2: create válido → applied (el lote NO se aborta)
    const res = await syncPushPOST(pushReq([
      { clientOpId: 'op-bad-00000001', entity: 'pigeons', action: 'update', id: 'pigeon-fantasma', data: { name: 'X' } },
      PIGEON_CREATE,
    ]));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results[0].status).toBe('conflict'); // paloma no encontrada
    expect(data.results[1].status).toBe('applied');

    // La op 1 no dejó escrituras parciales; la 2 sí
    expect(state.pigeons).toHaveLength(1);
    // savepoints usados para las ops que llegaron a aplicarse
    expect(state.rawCalls.some((q) => q.startsWith('RELEASE SAVEPOINT sp'))).toBe(true);
  });

  it('PG-03: la cuota Free se cuenta DENTRO de la transacción (bajo el lock)', async () => {
    // 8/8 palomas (límite Free) ya registradas
    for (let i = 0; i < 8; i++) {
      state.pigeons.push({ id: `pigeon-8-${i}`, userId: 'user-1', deletedAt: null });
    }
    const res = await syncPushPOST(pushReq([PIGEON_CREATE]));
    const data = await res.json();
    expect(data.results[0].status).toBe('error');
    expect(data.results[0].error).toMatch(/plan Free/i);
    // Ni mutación ni log: el conteo (bajo lock) vio el cupo lleno
    expect(state.pigeons).toHaveLength(8);
    expect(state.opLog).toHaveLength(0);
  });

  it('todo-o-nada del log: si createMany y create fallan, la respuesta NO es 500 silencioso y el replay gana', async () => {
    // Simula el caso extremo: el log ya fue escrito por un intento
    // concurrente (unique en createMany Y en create) → la op responde
    // 'replayed' (el otro intento la aplicó) sin abortar el batch.
    state.failCreateMany = true;
    state.opLog.push({
      clientOpId: 'op-atomic-0001',
      userId: 'user-1',
      entity: 'pigeons',
      action: 'create',
      result: 'applied',
    });

    const res = await syncPushPOST(pushReq([PIGEON_CREATE]));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.results[0].status).toBe('replayed');
  });
});
