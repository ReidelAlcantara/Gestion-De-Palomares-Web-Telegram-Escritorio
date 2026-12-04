// ============================================
// TESTS — v4.25.0: Fase 0 del informe offline 4.24.0
//   OFF-01: cuarentena por cuenta (cambio de usuario no destruye los
//           pendientes del saliente; el entrante no los ve) + resumen
//           de pendientes para el logout protegido.
//   OFF-02: commitMutation atómico (outbox + espejo juntos).
//   OFF-03: el pull NO pisa filas con ops pendientes; el diff usa
//           baseSnapshot + op.data, no un espejo sobrescrito.
//   OFF-09: pull incompleto (guard de paginación) → lastResult
//           'partial', nunca 'ok' con espejo truncado.
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import type { SyncRow, OutboxRow, DeadLetterRow } from '../types';
import type { LocalStore, GlobalCacheRow, MutationProjection } from '../local-db';

// ---- Mocks de plataforma/API (mismo patrón que engine.test.ts) ----
const mockApiFetch = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }));
const mockIsOnline = vi.hoisted(() => vi.fn(() => true));
vi.mock('@/lib/platform', () => ({
  isOnline: (...args: unknown[]) => mockIsOnline(...(args as [])),
  onConnectivityChange: () => () => {},
}));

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
  meta: Record<string, unknown> = {};
  private seq = 0;
  private dlqSeq = 0;
  /** OFF-02: registro del orden de escritura del commit atómico. */
  commitLog: string[] = [];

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
  // OFF-02: el fake registra el ORDEN (outbox → proyección); la
  // atomicidad real la garantiza la transacción Dexie en producción.
  async commitMutation(op: Omit<OutboxRow, 'seq'>, projection: MutationProjection) {
    await this.outboxAdd(op);
    this.commitLog.push('outbox:' + op.clientOpId);
    await projection();
    this.commitLog.push('projection:' + op.clientOpId);
  }
}

import {
  setLocalStore,
  syncMutate,
  fullSync,
  getOfflinePendingSummary,
  purgeLocalAccountData,
  getSyncStore,
} from '../engine';
import { getSyncStatusSnapshot } from '../store';

let store: FakeStore;

function okJson(body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function pullBody(overrides: Partial<{ cursor: string; epoch: number; hasMore: boolean; entities: Record<string, SyncRow[]> }> = {}) {
  return {
    cursor: '2026-12-01T00:00:00.000Z',
    epoch: 0,
    hasMore: false,
    entities: { pigeons: [], breedings: [], captures: [], treatments: [], transactions: [] },
    ...overrides,
  };
}

function pushOk(results: unknown[]) {
  return okJson({ results, serverTime: new Date().toISOString() });
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApiFetch.mockReset();
  mockIsOnline.mockReturnValue(true);
  store = new FakeStore();
  setLocalStore(store);
  localStorage.clear();
  localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'user-A' }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('OFF-02: syncMutate usa commitMutation (outbox + espejo atómicos)', () => {
  it('el commit encola la op ANTES de proyectar (orden observable del fake)', async () => {
    mockIsOnline.mockReturnValue(false);
    const result = await syncMutate('pigeons', 'create', {
      data: { name: 'Campeón', color: 'Azul', sex: 'MALE', role: 'CORREDOR' },
    });
    expect(result.ok).toBe(true);
    expect(result.queued).toBe(true);
    // Orden: outbox primero, proyección después (mismo commit)
    expect(store.commitLog[0]).toMatch(/^outbox:/);
    expect(store.commitLog[1]).toMatch(/^projection:/);
    // El espejo tiene la fila optimista
    const mirror = await getSyncStore().get('pigeons', store.outboxRows[0].id as string);
    expect(mirror?.name).toBe('Campeón');
  });

  it('OFF-03: los updates guardan baseSnapshot (la base del diff)', async () => {
    mockIsOnline.mockReturnValue(false);
    // Paloma existente en el espejo (llegó de un pull previo)
    await getSyncStore().put('pigeons', [
      { id: 'p-1', name: 'Vieja', color: 'Gris', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null },
    ]);
    await syncMutate('pigeons', 'update', {
      id: 'p-1',
      data: { name: 'Nueva' },
    });
    const op = store.outboxRows[0];
    expect(op.baseSnapshot).toEqual(
      expect.objectContaining({ id: 'p-1', name: 'Vieja', color: 'Gris' })
    );
    expect(op.baseUpdatedAt).toBe('2026-11-01T00:00:00.000Z');
  });

  it('los creates guardan baseSnapshot null (no hay base)', async () => {
    mockIsOnline.mockReturnValue(false);
    await syncMutate('pigeons', 'create', { data: { name: 'X', color: 'Y', sex: 'MALE', role: 'CORREDOR' } });
    expect(store.outboxRows[0].baseSnapshot).toBeNull();
  });
});

describe('OFF-03: el pull no pisa filas con ops pendientes', () => {
  it('edición pendiente: el pull trae la fila del servidor y el espejo CONSERVA la versión local', async () => {
    mockIsOnline.mockReturnValue(false);
    await getSyncStore().put('pigeons', [
      { id: 'p-1', name: 'Original', updatedAt: '2026-11-01T00:00:00.000Z', deletedAt: null },
    ]);
    await syncMutate('pigeons', 'update', { id: 'p-1', data: { name: 'Mi edición' } });

    // fullSync: pull trae la versión del servidor (más nueva) + push vacío
    mockIsOnline.mockReturnValue(true);
    mockApiFetch.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/sync/pull')) {
        return okJson(pullBody({
          entities: { pigeons: [{ id: 'p-1', name: 'Versión servidor', updatedAt: '2026-12-04T00:00:00.000Z', deletedAt: null }] },
        }));
      }
      if (String(url).includes('/api/sync/push')) {
        // El servidor rechaza con conflicto (stale-write): es el flujo OFF-03
        return pushOk([
          {
            clientOpId: store.outboxRows[0]?.clientOpId ?? 'x',
            status: 'conflict',
            reason: 'stale-write',
            error: 'cambió en el servidor',
            server: { record: { id: 'p-1', name: 'Versión servidor', updatedAt: '2026-12-04T00:00:00.000Z' }, updatedAt: '2026-12-04T00:00:00.000Z', deleted: false },
          },
        ]);
      }
      return okJson({});
    });
    await fullSync();

    // La DLQ conserva "tu versión" construida desde baseSnapshot + op.data
    // (NO desde el espejo, que el pull pudo mover)
    const dlq = store.dlqRows.find((r) => r.reason === 'conflict');
    expect(dlq).toBeDefined();
    expect(dlq?.localState).toEqual(
      expect.objectContaining({ id: 'p-1', name: 'Mi edición' })
    );
  });

  it('sin ops pendientes: el pull adopta la versión del servidor con normalidad', async () => {
    mockApiFetch.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/sync/pull')) {
        return okJson(pullBody({
          entities: { pigeons: [{ id: 'p-2', name: 'Del servidor', updatedAt: '2026-12-04T00:00:00.000Z', deletedAt: null }] },
        }));
      }
      return pushOk([]);
    });
    await fullSync();
    const row = await getSyncStore().get('pigeons', 'p-2');
    expect(row?.name).toBe('Del servidor');
  });
});

describe('OFF-09: pull incompleto → estado partial (nunca ok con espejo truncado)', () => {
  it('guard de paginación con hasMore → lastResult partial', async () => {
    let pages = 0;
    mockApiFetch.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/sync/pull')) {
        pages++;
        // SIEMPRE hasMore: el guard corta a las 101 iteraciones
        return okJson(pullBody({ hasMore: true, cursor: `2026-12-01T00:00:0${pages}.000Z` }));
      }
      return pushOk([]);
    });
    await fullSync();
    expect(getSyncStatusSnapshot().lastResult).toBe('partial');
    // El cursor avanzó con cada página aplicada (checkpoint para continuar)
    expect(pages).toBeGreaterThan(100);
  });

  it('pull completo → lastResult ok', async () => {
    mockApiFetch.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/sync/pull')) return okJson(pullBody());
      return pushOk([]);
    });
    await fullSync();
    expect(getSyncStatusSnapshot().lastResult).toBe('ok');
  });
});

describe('OFF-01: cuarentena por cuenta + logout protegido', () => {
  it('getOfflinePendingSummary cuenta outbox y conflictos activos', async () => {
    mockIsOnline.mockReturnValue(false);
    await syncMutate('pigeons', 'create', { data: { name: 'A', color: 'B', sex: 'MALE', role: 'R' } });
    await getSyncStore().dlqAdd({
      clientOpId: 'dlq-1', entity: 'pigeons', action: 'update', id: 'p-9',
      data: {}, enqueuedAt: 1, attempts: 3, failedAt: 1, reason: 'conflict',
      localState: null, serverState: null, serverUpdatedAt: null, serverDeleted: false,
      resolution: null, resolvedAt: null, conflictRounds: 0,
    });
    const summary = await getOfflinePendingSummary();
    expect(summary.pendingOps).toBe(1);
    expect(summary.activeConflicts).toBe(1);
  });

  it('cambio de cuenta: los pendientes del saliente van a cuarentena y el entrante NO los ve', async () => {
    // user-A con un cambio offline pendiente
    mockIsOnline.mockReturnValue(false);
    await syncMutate('pigeons', 'create', { data: { name: 'De A', color: 'X', sex: 'MALE', role: 'R' } });
    await getSyncStore().metaSet('userKey', 'user-A');
    expect((await getOfflinePendingSummary()).pendingOps).toBe(1);

    // user-B entra en el mismo dispositivo: fullSync detecta el cambio
    localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'user-B' }));
    mockIsOnline.mockReturnValue(true);
    mockApiFetch.mockImplementation(async (url: string) => {
      if (String(url).includes('/api/sync/pull')) {
        return okJson(pullBody({
          entities: { pigeons: [{ id: 'b-1', name: 'De B', updatedAt: '2026-12-04T00:00:00.000Z', deletedAt: null }] },
        }));
      }
      return pushOk([]);
    });
    await fullSync();

    // OF-16: el entrante ve SOLO sus datos; ni espejo, ni outbox, ni DLQ de A
    const bRow = await getSyncStore().get('pigeons', 'b-1');
    expect(bRow?.name).toBe('De B');
    expect((await getOfflinePendingSummary()).pendingOps).toBe(0);
    const mirrorOfA = await getSyncStore().list('pigeons');
    expect(mirrorOfA.find((r) => r.name === 'De A')).toBeUndefined();

    // La cuarentena de A existe y oculta (meta, no visible en espejo/outbox)
    const quarantine = store.meta['quarantine:user-A'] as { outbox: unknown[]; dlq: unknown[] };
    expect(quarantine.outbox).toHaveLength(1);

    // OF-15: A vuelve — su pendiente se RESTAURA para sincronizar
    localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'user-A' }));
    let pushedOps: Array<Record<string, unknown>> = [];
    mockApiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/sync/pull')) {
        return okJson(pullBody({ entities: { pigeons: [] } }));
      }
      if (String(url).includes('/api/sync/push') && init?.body) {
        pushedOps = (JSON.parse(String(init.body)) as { ops: unknown[] }).ops as Array<Record<string, unknown>>;
        return pushOk(pushedOps.map((o) => ({ clientOpId: o.clientOpId, status: 'applied', record: null })));
      }
      return okJson({});
    });
    await fullSync();
    // Su op viajó en el push de este ciclo (restaurada de la cuarentena)
    expect(pushedOps.some((o) => (o.data as Record<string, unknown>)?.name === 'De A')).toBe(true);
    expect((await getOfflinePendingSummary()).pendingOps).toBe(0);
  });

  it('purgeLocalAccountData: destrucción EXPLÍCITA (descarte del logout protegido)', async () => {
    mockIsOnline.mockReturnValue(false);
    await syncMutate('pigeons', 'create', { data: { name: 'Se descarta', color: 'X', sex: 'MALE', role: 'R' } });
    await purgeLocalAccountData();
    const summary = await getOfflinePendingSummary();
    expect(summary.pendingOps).toBe(0);
    expect((await getSyncStore().list('pigeons'))).toHaveLength(0);
  });
});
