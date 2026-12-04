// ============================================
// TESTS DE RESOLUCIÓN DE CONFLICTOS CAMPO A CAMPO
// PG-04 — plan fase 2 §2.6 — v4.15.0
// ============================================
// Matriz de aceptación de la auditoría + regresiones:
//   1. Conflicto en push → respuesta parseada con server.record/
//      updatedAt/deleted; la dead-letter recibe copia local COMPLETA +
//      estado servidor (§2.2/§2.3).
//   2. Resolver "servidor" → entrada resuelta (auditoría) + espejo
//      adoptando el estado del servidor; el badge cuenta 0 activos.
//   3. Resolver "local" → re-encolado con force: true y clientOpId
//      NUEVO; serverDeleted + update → enrutado como create (§2.4).
//   4. Resolver "merged" → op con baseUpdatedAt = serverUpdatedAt;
//      segundo 409 → MISMA entrada re-activada con estado fresco;
//      tope de 3 rondas con mensaje, sin bucle (§2.4).
//   5. Regresión F0: ninguna operación sale del outbox/dead-letter sin
//      decisión explícita del usuario.
//   6. Registro VIEJO de la DLQ (sin campos nuevos de C1) sigue
//      resoluble por retry/discard (migración Dexie v4, §2.3).
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---- Mocks de red y plataforma ----
const mockApiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }));
const { mockIsOnline } = vi.hoisted(() => ({ mockIsOnline: vi.fn() }));
vi.mock('@/lib/platform', () => ({
  isOnline: () => mockIsOnline(),
  onConnectivityChange: () => () => {},
}));

// ---- Store falso en memoria ----
import type { LocalStore, GlobalCacheRow } from '../local-db';
import type { OutboxRow, SyncRow, DeadLetterRow } from '../types';

type Entity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions' | 'catalog' | 'profile';

class FakeStore implements LocalStore {
  rows: Record<Entity, Map<string, SyncRow>> = {
    pigeons: new Map(), breedings: new Map(), captures: new Map(),
    treatments: new Map(), transactions: new Map(),
    catalog: new Map(), profile: new Map(),
  };
  outboxRows: OutboxRow[] = [];
  dlqRows: DeadLetterRow[] = [];
  globalCache: Map<string, GlobalCacheRow> = new Map();
  private seq = 0;
  private dlqSeq = 0;
  meta: Record<string, unknown> = {};

  async list(entity: Entity): Promise<SyncRow[]> { return [...this.rows[entity].values()]; }
  async get(entity: Entity, id: string) { return this.rows[entity].get(id); }
  async put(entity: Entity, rows: SyncRow[]) { for (const r of rows) this.rows[entity].set(r.id, r); }
  async patch(entity: Entity, id: string, changes: Record<string, unknown>) {
    const prev = this.rows[entity].get(id);
    if (prev) this.rows[entity].set(id, { ...prev, ...changes });
    return this.rows[entity].get(id);
  }
  async remove(entity: Entity, id: string) { this.rows[entity].delete(id); }
  async wipe() {
    for (const e of Object.keys(this.rows) as Entity[]) this.rows[e].clear();
    this.outboxRows = [];
    this.dlqRows = [];
    this.meta = {};
  }
  async outboxAdd(op: Omit<OutboxRow, 'seq'>) { this.outboxRows.push({ ...op, seq: ++this.seq }); }
  async outboxAll() { return [...this.outboxRows].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); }
  async outboxUpdate(op: OutboxRow) {
    const i = this.outboxRows.findIndex((o) => o.clientOpId === op.clientOpId);
    if (i >= 0) this.outboxRows[i] = { ...this.outboxRows[i], attempts: op.attempts };
  }
  async outboxRemove(clientOpIds: string[]) {
    this.outboxRows = this.outboxRows.filter((o) => !clientOpIds.includes(o.clientOpId));
  }
  async dlqAdd(row: Omit<DeadLetterRow, 'seq'>) {
    this.dlqRows = this.dlqRows.filter((r) => r.clientOpId !== row.clientOpId);
    this.dlqRows.push({ ...row, seq: ++this.dlqSeq });
  }
  async dlqAll() { return [...this.dlqRows].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); }
  async dlqRemove(clientOpIds: string[]) {
    this.dlqRows = this.dlqRows.filter((r) => !clientOpIds.includes(r.clientOpId));
  }
  async metaGet<T = unknown>(key: string): Promise<T | undefined> { return this.meta[key] as T | undefined; }
  async metaSet(key: string, value: unknown) { this.meta[key] = value; }
  async globalGet(key: string) { return this.globalCache.get(key); }
  async globalPut(row: GlobalCacheRow) { this.globalCache.set(row.key, row); }
  async globalDelete(key: string) { this.globalCache.delete(key); }

  // v4.25.0 (OFF-02): commitMutation del fake — secuencial (sin Dexie no
  // hay transacción real que emular; los asserts prueban el ORDEN y el
  // contenido, la atomicidad la garantiza DexieStore en producción).
  async commitMutation(op: Omit<OutboxRow, 'seq'>, projection: () => Promise<void>) {
    await this.outboxAdd(op);
    await projection();
  }
}

// ---- Módulo bajo test ----
import { setLocalStore, syncMutate, fullSync, resolveDeadLetter, deadLetterRetry } from '../engine';

let store: FakeStore;

function okJson(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApiFetch.mockReset();
  mockIsOnline.mockReturnValue(true);
  store = new FakeStore();
  setLocalStore(store);
  localStorage.clear();
  localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'user-1' }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Respuesta estándar de pull sin cambios
function pullBody(overrides: Partial<{ cursor: string; epoch: number; hasMore: boolean; entities: Record<string, SyncRow[]> }> = {}) {
  return {
    cursor: '2026-12-01T10:00:00.000Z',
    epoch: 0,
    hasMore: false,
    entities: { pigeons: [], breedings: [], captures: [], treatments: [], transactions: [] },
    ...overrides,
  };
}

const T1 = '2026-12-01T09:00:00.000Z'; // lectura del cliente (pestaña A)
const T2 = '2026-12-01T10:00:00.000Z'; // escritura del servidor (pestaña B ya sincronizó)

/** Estado servidor de un conflicto stale-write (contrato §2.2). */
function serverPayload(overrides: Partial<{ name: string; color: string }> = {}) {
  return {
    record: {
      id: 'srv-1', userId: 'user-1',
      name: overrides.name ?? 'Nombre del servidor',
      color: overrides.color ?? 'Azul',
      status: 'ACTIVE', deletedAt: null,
      createdAt: T1, updatedAt: T2,
    },
    updatedAt: T2,
    deleted: false,
  };
}

describe('1. conflicto en push → dead-letter con AMBOS estados (§2.2/§2.3)', () => {
  it('fullSync: conflicto stale-write → la DLQ recibe copia local COMPLETA + estado servidor', async () => {
    // Espejo con la versión del usuario (pestaña A, edición offline aplicada)
    await store.put('pigeons', [{
      id: 'srv-1', name: 'Mi nombre', color: 'Gris', status: 'ACTIVE',
      deletedAt: null, createdAt: T1, updatedAt: T1,
    }]);
    // Op con el sello de lectura viejo (editó cuando el server estaba en T1)
    await store.outboxAdd({
      clientOpId: 'op-stale-0001', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, baseUpdatedAt: T1, enqueuedAt: 1, attempts: 0,
    });

    // Pull inicial sin cambios + push que responde conflicto CON estado servidor + re-pull
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
    mockApiFetch.mockResolvedValueOnce(
      okJson({
        results: [{
          clientOpId: 'op-stale-0001', status: 'conflict', reason: 'stale-write',
          error: 'El registro cambió en el servidor mientras lo editabas en otro dispositivo',
          server: serverPayload(),
        }],
        serverTime: T2,
      })
    );
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));

    await fullSync();

    // La op salió del outbox (conflicto = decisión del usuario requerida)…
    expect(await store.outboxAll()).toHaveLength(0);
    // …y vive en la dead-letter con AMBOS estados completos (nada se pierde)
    const dlq = await store.dlqAll();
    expect(dlq).toHaveLength(1);
    expect(dlq[0]).toMatchObject({
      clientOpId: 'op-stale-0001',
      reason: 'conflict',
      serverError: 'El registro cambió en el servidor mientras lo editabas en otro dispositivo',
      serverUpdatedAt: T2,
      serverDeleted: false,
      resolution: null,
      resolvedAt: null,
      conflictRounds: 0,
    });
    // Copia local COMPLETA ("tu versión") y estado servidor ("su versión")
    expect(dlq[0].localState).toMatchObject({ id: 'srv-1', name: 'Mi nombre', color: 'Gris' });
    expect(dlq[0].serverState).toMatchObject({ id: 'srv-1', name: 'Nombre del servidor', color: 'Azul' });
    // El espejo conserva la versión del usuario (es "tu versión" del diff)
    const mirror = await store.get('pigeons', 'srv-1');
    expect(mirror?.name).toBe('Mi nombre');
  });

  it('syncMutate online: conflicto stale → DLQ con ambos estados, espejo optimista conservado, result.conflict', async () => {
    // Espejo con la versión leída (pestaña A)
    await store.put('pigeons', [{
      id: 'srv-1', name: 'Viejo nombre', color: 'Azul', status: 'ACTIVE',
      deletedAt: null, createdAt: T1, updatedAt: T1,
    }]);

    mockApiFetch.mockResolvedValueOnce(
      okJson({
        results: [{
          clientOpId: 'op-x', status: 'conflict', reason: 'stale-write', error: 'cambiado',
          server: serverPayload(),
        }],
        serverTime: T2,
      })
    );

    const result = await syncMutate('pigeons', 'update', { id: 'srv-1', data: { name: 'Mi nombre' } });

    // Resultado explícito de conflicto (la pantalla puede guiar al resolutor)
    expect(result.ok).toBe(false);
    expect(result.conflict).toBe(true);
    // La edición NO se pierde: espejo optimista conservado + DLQ con ambos estados
    const mirror = await store.get('pigeons', 'srv-1');
    expect(mirror?.name).toBe('Mi nombre');
    const dlq = await store.dlqAll();
    expect(dlq).toHaveLength(1);
    expect(dlq[0].localState).toMatchObject({ name: 'Mi nombre' });
    expect(dlq[0].serverState).toMatchObject({ name: 'Nombre del servidor' });
    expect(dlq[0].serverUpdatedAt).toBe(T2);
    expect(await store.outboxAll()).toHaveLength(0);
  });

  it('syncMutate capta el sello de LECTURA del espejo y lo envía en la op (baseUpdatedAt)', async () => {
    await store.put('pigeons', [{
      id: 'srv-1', name: 'Viejo nombre', color: 'Azul', status: 'ACTIVE',
      deletedAt: null, createdAt: T1, updatedAt: T1,
    }]);
    mockApiFetch.mockImplementationOnce(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      expect(body.ops[0].baseUpdatedAt).toBe(T1); // sello de lectura viaja (§2.2)
      return okJson({
        results: [{ clientOpId: body.ops[0].clientOpId, status: 'applied', record: { id: 'srv-1', name: 'Nuevo', updatedAt: T2 } }],
        serverTime: T2,
      });
    });
    await syncMutate('pigeons', 'update', { id: 'srv-1', data: { name: 'Nuevo' } });
  });
});

describe('2. resolver "servidor" (§2.4)', () => {
  it('adopta el estado del servidor en el espejo, marca la resolución y el badge queda en 0 activos', async () => {
    const { getSyncStatusSnapshot } = await import('../store');
    await store.put('pigeons', [{ id: 'srv-1', name: 'Mi nombre', updatedAt: T1, deletedAt: null }]);
    await store.dlqAdd({
      clientOpId: 'op-c-00000001', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'stale', localState: { id: 'srv-1', name: 'Mi nombre' },
      serverState: serverPayload().record as Record<string, unknown>,
      serverUpdatedAt: T2, serverDeleted: false, resolution: null, resolvedAt: null, conflictRounds: 0,
    });

    const result = await resolveDeadLetter('op-c-00000001', 'server');
    expect(result.ok).toBe(true);
    expect(result.adopted).toBe(true);

    // El espejo adoptó la versión del servidor
    const mirror = await store.get('pigeons', 'srv-1');
    expect(mirror?.name).toBe('Nombre del servidor');
    expect(mirror?.updatedAt).toBe(T2);
    // La entrada queda como AUDITORÍA (resuelta, no activa): el badge a 0
    const dlq = await store.dlqAll();
    expect(dlq).toHaveLength(1);
    expect(dlq[0].resolution).toBe('server');
    expect(dlq[0].resolvedAt).toEqual(expect.any(Number));
    expect(getSyncStatusSnapshot().failed).toBe(0);
  });

  it('servidor sin la entidad (serverDeleted): el espejo la elimina y la entrada queda resuelta', async () => {
    await store.put('pigeons', [{ id: 'srv-1', name: 'Mi nombre', updatedAt: T1, deletedAt: null }]);
    await store.dlqAdd({
      clientOpId: 'op-c-00000002', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'eliminado en el servidor', localState: { id: 'srv-1', name: 'Mi nombre' },
      serverState: null, serverUpdatedAt: T2, serverDeleted: true, resolution: null, resolvedAt: null, conflictRounds: 0,
    });

    const result = await resolveDeadLetter('op-c-00000002', 'server');
    expect(result.ok).toBe(true);
    expect(await store.get('pigeons', 'srv-1')).toBeUndefined(); // fuera del espejo
    expect((await store.dlqAll())[0].resolution).toBe('server');
  });
});

describe('3. resolver "local" (§2.4)', () => {
  it('re-encola con force: true y clientOpId NUEVO (el original quedó quemado en syncOpLog)', async () => {
    await store.dlqAdd({
      clientOpId: 'op-c-00000003', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'stale', localState: { id: 'srv-1', name: 'Mi nombre' },
      serverState: serverPayload().record as Record<string, unknown>,
      serverUpdatedAt: T2, serverDeleted: false, resolution: null, resolvedAt: null, conflictRounds: 0,
    });

    const result = await resolveDeadLetter('op-c-00000003', 'local');
    expect(result.ok).toBe(true);
    expect(result.requeued).toBe(true);

    const outbox = await store.outboxAll();
    expect(outbox).toHaveLength(1);
    // Payload íntegro + marca de decisión explícita + clientOpId NUEVO
    expect(outbox[0]).toMatchObject({
      entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, force: true, baseUpdatedAt: null, attempts: 0,
    });
    expect(outbox[0].clientOpId).not.toBe('op-c-00000003');
    expect(outbox[0].clientOpId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
    // La entrada queda resuelta (auditoría), no activa
    expect((await store.dlqAll())[0].resolution).toBe('local');
  });

  it('serverDeleted + update → conservar lo mío se ENRUTA como create (re-crear)', async () => {
    await store.dlqAdd({
      clientOpId: 'op-c-00000004', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'eliminado', localState: { id: 'srv-1', name: 'Mi nombre' },
      serverState: null, serverUpdatedAt: T2, serverDeleted: true, resolution: null, resolvedAt: null, conflictRounds: 0,
    });

    const result = await resolveDeadLetter('op-c-00000004', 'local');
    expect(result.ok).toBe(true);
    const outbox = await store.outboxAll();
    expect(outbox[0].action).toBe('create'); // re-crear, no forzar un update sobre fila muerta
    expect(outbox[0].force).toBe(true);
  });

  it('delete + serverDeleted (ambos lados coinciden): se resuelve como servidor sin re-encolar', async () => {
    await store.dlqAdd({
      clientOpId: 'op-c-00000005', entity: 'pigeons', action: 'delete', id: 'srv-1',
      data: undefined, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'eliminado', localState: null, serverState: null,
      serverUpdatedAt: T2, serverDeleted: true, resolution: null, resolvedAt: null, conflictRounds: 0,
    });

    const result = await resolveDeadLetter('op-c-00000005', 'local');
    expect(result.ok).toBe(true);
    expect(await store.outboxAll()).toHaveLength(0); // nada que empujar: ambos borraron
    expect((await store.dlqAll())[0].resolution).toBe('server');
  });
});

describe('4. resolver "merged" — campo a campo (§2.4)', () => {
  async function seedActiveConflict(): Promise<void> {
    await store.put('pigeons', [{ id: 'srv-1', name: 'Mi nombre', color: 'Gris', ringNumber: 'R-9', updatedAt: T1, deletedAt: null }]);
    await store.dlqAdd({
      clientOpId: 'op-c-00000010', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'stale', localState: { id: 'srv-1', name: 'Mi nombre', color: 'Gris', ringNumber: 'R-9' },
      serverState: serverPayload().record as Record<string, unknown>,
      serverUpdatedAt: T2, serverDeleted: false, resolution: null, resolvedAt: null, conflictRounds: 0,
    });
  }

  it('aplica la mezcla con baseUpdatedAt = serverUpdatedAt y adopta la versión final del servidor', async () => {
    await seedActiveConflict();

    mockApiFetch.mockImplementationOnce(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      // La mezcla viaja como update con el token del servidor (concurrencia optimista)
      expect(body.ops[0].baseUpdatedAt).toBe(T2);
      expect(body.ops[0].data).toMatchObject({ name: 'Mi nombre', color: 'Azul' });
      expect(body.ops[0].force).toBeUndefined(); // sin force: el diff es una mutación normal
      return okJson({
        results: [{ clientOpId: body.ops[0].clientOpId, status: 'applied', record: { id: 'srv-1', name: 'Mi nombre', color: 'Azul', updatedAt: '2026-12-01T11:00:00.000Z' } }],
        serverTime: '2026-12-01T11:00:00.000Z',
      });
    });

    // El usuario eligió: SU nombre + color del SERVIDOR
    const result = await resolveDeadLetter('op-c-00000010', 'merged', { name: 'Mi nombre', color: 'Azul' });
    expect(result.ok).toBe(true);
    expect(result.adopted).toBe(true);

    // El espejo adoptó la versión final aplicada
    const mirror = await store.get('pigeons', 'srv-1');
    expect(mirror?.name).toBe('Mi nombre');
    expect(mirror?.color).toBe('Azul');
    // La entrada queda resuelta como 'merged'
    expect((await store.dlqAll())[0].resolution).toBe('merged');
    expect(await store.outboxAll()).toHaveLength(0);
  });

  it('segundo 409: MISMA entrada re-activada con estado fresco + ronda+1; a la 3ª, roundsExceeded con mensaje', async () => {
    await seedActiveConflict();

    // Ronda 1: el servidor volvió a moverse (tercer dispositivo)
    mockApiFetch.mockResolvedValueOnce(
      okJson({
        results: [{
          clientOpId: 'op-new', status: 'conflict', reason: 'stale-write', error: 'volvió a cambiar',
          server: { record: { id: 'srv-1', name: 'Aún más nuevo', updatedAt: '2026-12-01T12:00:00.000Z' }, updatedAt: '2026-12-01T12:00:00.000Z', deleted: false },
        }],
        serverTime: '2026-12-01T12:00:00.000Z',
      })
    );

    const r1 = await resolveDeadLetter('op-c-00000010', 'merged', { name: 'Mi nombre' });
    expect(r1.ok).toBe(false);
    expect(r1.conflictAgain).toBe(true);
    expect(r1.roundsExceeded).toBe(false);

    // La MISMA entrada sigue activa con el estado FRESCO (re-diff)
    const dlq1 = await store.dlqAll();
    expect(dlq1).toHaveLength(1);
    expect(dlq1[0].resolution).toBeNull();
    expect(dlq1[0].serverState).toMatchObject({ name: 'Aún más nuevo' });
    expect(dlq1[0].serverUpdatedAt).toBe('2026-12-01T12:00:00.000Z');
    expect(dlq1[0].conflictRounds).toBe(1);
    expect(await store.outboxAll()).toHaveLength(0); // sin bucle: nada queda encolado en limbo

    // Ronda 2
    mockApiFetch.mockResolvedValueOnce(
      okJson({
        results: [{ clientOpId: 'op-new2', status: 'conflict', reason: 'stale-write', error: 'volvió a cambiar', server: { record: { name: 'Tercera versión', updatedAt: '2026-12-01T13:00:00.000Z' }, updatedAt: '2026-12-01T13:00:00.000Z', deleted: false } }],
        serverTime: '2026-12-01T13:00:00.000Z',
      })
    );
    const r2 = await resolveDeadLetter('op-c-00000010', 'merged', { name: 'Mi nombre' });
    expect(r2.conflictAgain).toBe(true);
    expect(r2.roundsExceeded).toBe(false);
    expect((await store.dlqAll())[0].conflictRounds).toBe(2);

    // Ronda 3: tope alcanzado — mensaje honesto, la entrada sigue resuelta por el USUARIO
    mockApiFetch.mockResolvedValueOnce(
      okJson({
        results: [{ clientOpId: 'op-new3', status: 'conflict', reason: 'stale-write', error: 'volvió a cambiar', server: { record: { name: 'Cuarta versión', updatedAt: '2026-12-01T14:00:00.000Z' }, updatedAt: '2026-12-01T14:00:00.000Z', deleted: false } }],
        serverTime: '2026-12-01T14:00:00.000Z',
      })
    );
    const r3 = await resolveDeadLetter('op-c-00000010', 'merged', { name: 'Mi nombre' });
    expect(r3.ok).toBe(false);
    expect(r3.conflictAgain).toBe(true);
    expect(r3.roundsExceeded).toBe(true); // aquí la UI muestra el mensaje y desactiva campo-a-campo
    expect((await store.dlqAll())[0].conflictRounds).toBe(3);
    // Sin bucle: no se generan entradas nuevas ni ops en limbo
    expect(await store.dlqAll()).toHaveLength(1);
    expect(await store.outboxAll()).toHaveLength(0);
  });

  it('merged sin red: la mezcla sobrevive en el outbox con baseUpdatedAt intacto', async () => {
    await seedActiveConflict();
    mockIsOnline.mockReturnValue(false);

    const result = await resolveDeadLetter('op-c-00000010', 'merged', { name: 'Mi nombre', color: 'Azul' });
    expect(result.ok).toBe(true);
    expect(result.requeued).toBe(true);

    const outbox = await store.outboxAll();
    expect(outbox).toHaveLength(1);
    expect(outbox[0]).toMatchObject({ action: 'update', id: 'srv-1', baseUpdatedAt: T2, data: { name: 'Mi nombre', color: 'Azul' } });
    // La decisión quedó registrada aunque la op siga pendiente
    expect((await store.dlqAll())[0].resolution).toBe('merged');
  });
});

describe('5. regresión F0: nada se pierde sin decisión (§2.6.5)', () => {
  it('el conflicto permanece en la DLQ con ambos estados hasta que el usuario decide', async () => {
    await store.put('pigeons', [{ id: 'srv-1', name: 'Mi nombre', updatedAt: T1, deletedAt: null }]);
    await store.outboxAdd({
      clientOpId: 'op-f0-0000001', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'Mi nombre' }, baseUpdatedAt: T1, enqueuedAt: 1, attempts: 0,
    });

    // Dos ciclos completos de sync: el conflicto persiste (no se borra solo).
    // Nota: en el 2º ciclo el outbox ya está vacío (la op fue a la DLQ) →
    // el push no consume mock; solo se mockean los pulls de cada ciclo.
    for (let cycle = 0; cycle < 2; cycle++) {
      mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
      if (cycle === 0) {
        mockApiFetch.mockResolvedValueOnce(
          okJson({
            results: [{ clientOpId: 'op-f0-0000001', status: 'conflict', reason: 'stale-write', error: 'stale', server: serverPayload() }],
            serverTime: T2,
          })
        );
      }
      mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
      await fullSync();
    }

    const dlq = await store.dlqAll();
    expect(dlq).toHaveLength(1); // una sola entrada (dlqAdd pisa por clientOpId)
    expect(dlq[0].resolution).toBeNull(); // sigue ACTIVA: sin decisión no se cierra
    expect(dlq[0].localState).toMatchObject({ name: 'Mi nombre' });
    expect(dlq[0].serverState).toMatchObject({ name: 'Nombre del servidor' });
    expect(await store.outboxAll()).toHaveLength(0); // y no vuelve al outbox sola
  });

  it('resolver una entrada dos veces: la segunda se rechaza (ya resuelta)', async () => {
    await store.dlqAdd({
      clientOpId: 'op-c-00000020', entity: 'pigeons', action: 'update', id: 'srv-1',
      data: { name: 'X' }, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'conflict',
      serverError: 'stale', localState: { name: 'X' },
      serverState: serverPayload().record as Record<string, unknown>,
      serverUpdatedAt: T2, serverDeleted: false, resolution: null, resolvedAt: null, conflictRounds: 0,
    });
    const first = await resolveDeadLetter('op-c-00000020', 'server');
    expect(first.ok).toBe(true);
    const second = await resolveDeadLetter('op-c-00000020', 'server');
    expect(second.ok).toBe(false); // sin doble resolución
  });
});

describe('6. compatibilidad: registros VIEJOS de la DLQ (migración Dexie v4, §2.6.6)', () => {
  it('entrada sin los campos de C1 (v4.9.0): sigue resoluble por retry/discard', async () => {
    // Registros de la v4.9.0: sin localState/serverState/resolution (undefined)
    await store.dlqAdd({
      clientOpId: 'op-old-00000001', entity: 'pigeons', action: 'update', id: 'srv-9',
      data: { name: 'X' }, enqueuedAt: 1, attempts: 3, failedAt: 2, reason: 'conflict',
      serverError: 'Paloma no encontrada',
    } as DeadLetterRow);

    // Retry: sale de la DLQ y vuelve al outbox (clientOpId NUEVO — es conflicto)
    const moved = await deadLetterRetry(['op-old-00000001']);
    expect(moved).toBe(1);
    expect(await store.dlqAll()).toHaveLength(0);
    const outbox = await store.outboxAll();
    expect(outbox).toHaveLength(1);
    expect(outbox[0].clientOpId).not.toBe('op-old-00000001');
  });

  it('el contador failed trata los undefined heredados como activos', async () => {
    const { getSyncStatusSnapshot } = await import('../store');
    await store.dlqAdd({
      clientOpId: 'op-old-00000002', entity: 'pigeons', action: 'delete', id: 'srv-8',
      data: undefined, enqueuedAt: 1, attempts: 1, failedAt: 2, reason: 'error',
      serverError: 'Campo requerido: color',
    } as DeadLetterRow);

    mockApiFetch.mockReset();
    mockApiFetch.mockResolvedValue(okJson(pullBody()));
    await fullSync();

    // undefined (heredado) === null === activo: el badge lo cuenta
    expect(getSyncStatusSnapshot().failed).toBe(1);
  });
});
