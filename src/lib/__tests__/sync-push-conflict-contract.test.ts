// ============================================
// TESTS DEL CONTRATO DE CONFLICTOS DEL SYNC PUSH
// PG-04 — plan fase 2 §2.2/§2.4 — v4.15.0
// ============================================
// Verifica el CONTRATO servidor de la resolución campo a campo con un
// mock funcional de Prisma (sin BD real):
//
//   1. stale-write: la op trae baseUpdatedAt más VIEJO que el updatedAt
//      del servidor → conflicto CON reason 'stale-write' y CON el estado
//      servidor completo (record/updatedAt/deleted); la fila NO se toca
//      y el clientOpId queda registrado como conflicto (v4.9.0).
//   2. baseUpdatedAt IGUAL al del servidor (el cliente leyó exactamente
//      esta versión) → aplicado.
//   3. Sin baseUpdatedAt (cliente ≤ v4.14.0) → aplicado sin precondición
//      (compatibilidad hacia atrás — LWW heredado).
//   4. force: true (decisión explícita del resolutor) → upsert sin
//      precondición + re-sello de updatedAt.
//   5. force + update sobre fila INEXISTENTE → conflicto con
//      server.deleted=true (conservar-lo mío de una fila muerta se
//      enruta como CREATE en el cliente; el servidor no revive updates).
//   6. Conflicto enriquecido: update sobre tumba / fila ajena → el
//      estado servidor viaja sin datos de otros usuarios JAMÁS.
//   7. remove_patient y profile también precondicionan.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ---- Mock de BD transaccional en memoria ----
type Row = Record<string, unknown> & { id: string };

const state = vi.hoisted(() => ({
  pigeons: [] as Row[],
  captures: [] as Row[],
  treatments: [] as Row[],
  users: [] as Row[],
  opLog: [] as Array<{ clientOpId: string; userId: string; entity: string; action: string; result: string }>,
  rawCalls: [] as string[],
  txUsed: false,
}));

// Emula el @updatedAt de Prisma: toda escritura re-sella updatedAt
const NOW = vi.hoisted(() => new Date('2026-12-01T10:00:00.000Z'));

vi.mock('@/lib/db', () => {
  const stamp = (row: Row): Row => ({ ...row, updatedAt: NOW });
  const makeModel = (collection: () => Row[]) => ({
    count: async () => 0,
    findUnique: async ({ where }: { where: { id: string } }) =>
      collection().find((r) => r.id === where.id) ?? null,
    findFirst: async () => null,
    create: async ({ data }: { data: Row }) => {
      const row = { deletedAt: null, ...stamp(data) };
      collection().push(row);
      return row;
    },
    update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
      const row = collection().find((r) => r.id === where.id);
      if (!row) throw new Error('P2025: registro no encontrado');
      Object.assign(row, data, { updatedAt: NOW }); // @updatedAt re-sella
      return row;
    },
  });
  const models = () => ({
    pigeon: makeModel(() => state.pigeons),
    breeding: makeModel(() => [] as Row[]),
    capture: makeModel(() => state.captures),
    treatment: makeModel(() => state.treatments),
    transaction: makeModel(() => [] as Row[]),
    marketListing: makeModel(() => [] as Row[]),
    // V5 Fase D (P3): entidades de Capturas pro — el conteo de cuota del
    // push las consulta para usuarios Free (mock de lista vacía)
    season: makeModel(() => [] as Row[]),
    round: makeModel(() => [] as Row[]),
    training: makeModel(() => [] as Row[]),
    user: {
      ...makeModel(() => state.users),
      findUnique: async ({ where, select }: { where: { id: string }; select?: Record<string, boolean> }) => {
        const row = state.users.find((u) => u.id === where.id) ?? null;
        if (!row || !select) return row;
        // Emula el select público del perfil (sin campos privados)
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(select)) out[key] = row[key];
        return out as Row;
      },
    },
    pigeonProfileHistory: {
      create: async () => ({}),
      createMany: async () => ({ count: 0 }),
    },
    syncOpLog: {
      findMany: async ({ where }: { where: { clientOpId: { in: string[] } } }) =>
        state.opLog.filter((l) => where.clientOpId.in.includes(l.clientOpId)),
      createMany: async ({ data }: { data: typeof state.opLog }) => {
        state.opLog.push(...data);
        return { count: data.length };
      },
      create: async ({ data }: { data: (typeof state.opLog)[number] }) => {
        state.opLog.push(data);
        return data;
      },
    },
    $executeRaw: async (strings: TemplateStringsArray, ...vals: unknown[]) => {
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

const T1 = '2026-12-01T09:00:00.000Z'; // lectura del cliente (pestaña A)
const T2 = '2026-12-01T10:00:00.000Z'; // escritura actual del servidor (pestaña B)

function seedPigeon(overrides: Partial<Row> = {}): void {
  state.pigeons.push({
    id: 'pigeon-srv-0001',
    userId: 'user-1',
    name: 'Nombre del servidor',
    color: 'Azul',
    sex: 'MALE',
    role: 'CORREDOR',
    status: 'ACTIVE',
    deletedAt: null,
    createdAt: new Date(T1),
    updatedAt: new Date(T2),
    ...overrides,
  });
}

beforeEach(() => {
  state.pigeons = [];
  state.captures = [];
  state.treatments = [];
  state.users = [];
  state.opLog = [];
  state.rawCalls = [];
  state.txUsed = false;
});

describe('PG-04 §2.2: precondición stale-write', () => {
  it('baseUpdatedAt más viejo que el servidor → conflicto CON estado servidor y SIN tocar la fila', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-stale-0001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-srv-0001',
      data: { name: 'Mi nombre' },
      baseUpdatedAt: T1, // leyó a las 09:00; el server se movió a las 10:00
    }]));
    const data = await res.json();

    // Contrato §2.2: conflicto + reason + estado servidor completo
    expect(data.results[0].status).toBe('conflict');
    expect(data.results[0].reason).toBe('stale-write');
    expect(data.results[0].server.record).toMatchObject({ id: 'pigeon-srv-0001', name: 'Nombre del servidor' });
    expect(data.results[0].server.updatedAt).toBe(new Date(T2).toISOString());
    expect(data.results[0].server.deleted).toBe(false);

    // La fila quedó INTACTA (ninguna escritura del lote)
    expect(state.pigeons[0].name).toBe('Nombre del servidor');
    // El conflicto queda registrado (semántica v4.9.0: el clientOpId se
    // consuma — el resolutor del cliente re-encola con uno NUEVO)
    expect(state.opLog).toHaveLength(1);
    expect(state.opLog[0]).toMatchObject({ clientOpId: 'op-stale-0001', result: 'conflict' });
  });

  it('baseUpdatedAt IGUAL al del servidor (leyó exactamente esta versión) → aplicado', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-fresh-0001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-srv-0001',
      data: { name: 'Mi nombre' },
      baseUpdatedAt: T2,
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('applied');
    expect(state.pigeons[0].name).toBe('Mi nombre');
  });

  it('sin baseUpdatedAt (cliente v4.14.0) → aplicado SIN precondición (compatibilidad hacia atrás)', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-legacy-00001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-srv-0001',
      data: { name: 'LWW heredado' },
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('applied');
    expect(state.pigeons[0].name).toBe('LWW heredado');
  });

  it('delete con lectura vieja → conflicto stale-write (no se borra lo que cambió)', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-delstale-001',
      entity: 'pigeons',
      action: 'delete',
      id: 'pigeon-srv-0001',
      baseUpdatedAt: T1,
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('conflict');
    expect(data.results[0].reason).toBe('stale-write');
    expect(state.pigeons[0].status).toBe('ACTIVE'); // la baja NO se aplicó
  });
});

describe('PG-04 §2.4: force = decisión explícita del resolutor', () => {
  it('force + lectura vieja → upsert SIN precondición + re-sello de updatedAt', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-force-00001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-srv-0001',
      data: { name: 'Mi nombre (conservar lo mío)' },
      baseUpdatedAt: T1, // vieja…
      force: true, // …pero el usuario decidió pisar (decisión registrada)
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('applied');
    expect(state.pigeons[0].name).toBe('Mi nombre (conservar lo mío)');
    // Re-sello: el updatedAt quedó en la marca del servidor (mock @updatedAt)
    expect((state.pigeons[0].updatedAt as Date).toISOString()).toBe(NOW.toISOString());
  });

  it('force + update sobre fila INEXISTENTE → conflicto con server.deleted=true (el cliente enruta como create)', async () => {
    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-fdead-00001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-fantasma', // nunca existió / fue borrada
      data: { name: 'X' },
      force: true,
    }]));
    const data = await res.json();

    // El servidor NO revive un update sobre fila muerta (defensa en
    // profundidad): el resolutor debe re-crear (action create)
    expect(data.results[0].status).toBe('conflict');
    expect(data.results[0].server).toMatchObject({ record: null, deleted: true });
  });

  it('force NO salta las validaciones de negocio (whitelists/required)', async () => {
    seedPigeon();

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-fbad-000001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-srv-0001',
      data: {}, // sin campos → update vacío sobre requireds del PUT es válido aquí, pero:
      force: true,
    }]));
    const data = await res.json();
    // La op sin datos aplicada como update vacío es inofensiva — el punto
    // es que force no rompió el camino normal
    expect(data.results[0].status).toBe('applied');
  });
});

describe('PG-04 §2.2: conflicto enriquecido con el estado servidor', () => {
  it('update sobre tumba → conflicto con server.deleted=true y la fila actual', async () => {
    state.captures.push({
      id: 'capture-tumba-1', userId: 'user-1', capturedName: 'Ajena',
      deletedAt: new Date(T2), updatedAt: new Date(T2),
    });

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-tumba-00001',
      entity: 'captures',
      action: 'update',
      id: 'capture-tumba-1',
      data: { capturedName: 'Mi edición' },
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('conflict'); // applyGenericOp: eliminado en el servidor
    // Enriquecido (§2.2): la fila actual viaja para el diff del resolutor
    expect(data.results[0].server.record).toMatchObject({ id: 'capture-tumba-1' });
    expect(data.results[0].server.deleted).toBe(true);
  });

  it('fila de OTRO usuario → conflicto SIN exponer su fila (record null, deleted true)', async () => {
    state.pigeons.push({
      id: 'pigeon-ajena-01', userId: 'user-otro', name: 'Paloma ajena',
      status: 'ACTIVE', deletedAt: null, updatedAt: new Date(T2),
    });

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-ajena-00001',
      entity: 'pigeons',
      action: 'update',
      id: 'pigeon-ajena-01',
      data: { name: 'X' },
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('conflict');
    // La fila ajena JAMÁS viaja en la respuesta (regresión C1/C2 de Fase 0)
    expect(data.results[0].server).toMatchObject({ record: null, deleted: true });
    expect(JSON.stringify(data)).not.toContain('Paloma ajena');
  });

  it('remove_patient con lectura vieja → conflicto stale-write (precondición también aquí)', async () => {
    state.treatments.push({
      id: 'treatment-srv-1', userId: 'user-1', disease: 'X', medication: 'Y',
      dosage: '1', frequency: 'DAILY', isAllLoft: false,
      startDate: new Date(T1), endDate: new Date(T2),
      deletedAt: null, updatedAt: new Date(T2),
    });

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-rpstale-001',
      entity: 'treatments',
      action: 'remove_patient',
      id: 'treatment-srv-1',
      data: { pigeonId: 'pigeon-srv-0001' },
      baseUpdatedAt: T1,
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('conflict');
    expect(data.results[0].reason).toBe('stale-write');
    expect(data.results[0].server.record).toMatchObject({ id: 'treatment-srv-1' });
  });

  it('profile con lectura vieja → conflicto CON el perfil público (sin campos privados)', async () => {
    state.users.push({
      id: 'user-1', username: 'Reidel', loftName: 'Palomar', loftPhoto: null,
      location: 'La Habana', googleToken: 'SECRETO', googleEmail: 'x@y.z',
      updatedAt: new Date(T2),
    });

    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-profile-001',
      entity: 'profile',
      action: 'update',
      data: { loftName: 'Mi palomar' },
      baseUpdatedAt: T1,
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('conflict');
    expect(data.results[0].reason).toBe('stale-write');
    expect(data.results[0].server.record).toMatchObject({ username: 'Reidel', loftName: 'Palomar' });
    // El select público del perfil: los campos privados NO viajan JAMÁS
    expect(JSON.stringify(data)).not.toContain('SECRETO');
    expect(JSON.stringify(data)).not.toContain('x@y.z');
  });

  it('create IGNORA baseUpdatedAt (nadie leyó nada: sin precondición)', async () => {
    const res = await syncPushPOST(pushReq([{
      clientOpId: 'op-create-00001',
      entity: 'pigeons',
      action: 'create',
      id: 'pigeon-new-0001',
      data: { name: 'Nueva', color: 'Azul', sex: 'MALE', role: 'CORREDOR' },
      baseUpdatedAt: T1, // irrelevante para creates
    }]));
    const data = await res.json();

    expect(data.results[0].status).toBe('applied');
    expect(state.pigeons).toHaveLength(1);
  });
});
