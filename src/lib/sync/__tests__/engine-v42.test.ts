// ============================================
// TESTS v4.2.0 — Auditoría: fixes del motor de sync
// ============================================
// Regresiones de los hallazgos de la auditoría exhaustiva:
//   C-1: userKey 'anon' (401/logout) NO purga el outbox
//   A-3: syncMutate con 5xx/429/401 encola (solo 4xx revierte)
//   M-3: pull de catálogo no revive ítems con delete pendiente
//   A-2: pull de treatments conserva el enriquecimiento local
//   A-1: getCatalogValues acepta filas con listType enum de BD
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

// ---- Store falso en memoria (mismo patrón que engine.test.ts) ----
import type { LocalStore, GlobalCacheRow } from '../local-db';
import type { DeadLetterRow, OutboxRow, SyncRow } from '../types';

type Entity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions' | 'catalog' | 'profile';

class FakeStore implements LocalStore {
  rows: Record<Entity, Map<string, SyncRow>> = {
    pigeons: new Map(), breedings: new Map(), captures: new Map(),
    treatments: new Map(), transactions: new Map(),
    catalog: new Map(), profile: new Map(),
  };
  outboxRows: OutboxRow[] = [];
  globalCache: Map<string, GlobalCacheRow> = new Map();
  private seq = 0;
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

  // v4.9.0 (PG-02): dead-letter (no usada por estos tests, exigida por la interfaz)
  dlqRows: DeadLetterRow[] = [];
  private dlqSeq = 0;
  async dlqAdd(row: Omit<DeadLetterRow, 'seq'>) {
    this.dlqRows = this.dlqRows.filter((r) => r.clientOpId !== row.clientOpId);
    this.dlqRows.push({ ...row, seq: ++this.dlqSeq });
  }
  async dlqAll() { return [...this.dlqRows]; }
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

import { setLocalStore, syncMutate, fullSync } from '../engine';
import { getCatalogValues } from '../catalog';

let store: FakeStore;

function okJson(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response;
}

function errJson(status: number) {
  return { ok: false, status, json: async () => ({ error: 'x' }) } as Response;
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

function pullBody(overrides: Partial<{ cursor: string; epoch: number; hasMore: boolean; entities: Record<string, SyncRow[]> }> = {}) {
  return {
    cursor: '2026-09-07T10:00:00.000Z',
    epoch: 0,
    hasMore: false,
    entities: { pigeons: [], breedings: [], captures: [], treatments: [], transactions: [] },
    ...overrides,
  };
}

describe('C-1: sesión expirada (anon) no purga el outbox', () => {
  it('con userKey anon: fullSync NO hace wipe — el outbox sobrevive al 401', async () => {
    // El 401 de apiFetch borra localStorage → resolveUserKey() = 'anon'
    localStorage.removeItem('palomagest-web-user');
    await store.metaSet('userKey', 'user-1');
    await store.outboxAdd({
      clientOpId: 'op-1', entity: 'pigeons', action: 'create',
      id: 'p1', data: { name: 'Alicante' }, enqueuedAt: 1, attempts: 0,
    });
    await store.put('pigeons', [{ id: 'p1', name: 'Alicante', updatedAt: '2026-09-01T00:00:00.000Z' }]);

    await fullSync();

    // Invariante documentado: 401 → el outbox NO se purga
    expect(await store.outboxAll()).toHaveLength(1);
    // El espejo tampoco se limpia (no hay wipe por 'cambio de usuario')
    expect(await store.list('pigeons')).toHaveLength(1);
    // Y no se consume la API (nada que sincronizar sin sesión)
    expect(mockApiFetch).not.toHaveBeenCalled();
  });
});

describe('A-3: syncMutate clasifica los errores del servidor', () => {
  it('500 (cold start): conserva el cambio local y ENCOLA la op', async () => {
    await store.put('pigeons', [{ id: 'p1', name: 'Original', updatedAt: '2026-09-01T00:00:00.000Z' }]);
    mockApiFetch.mockResolvedValueOnce(errJson(500));

    const r = await syncMutate('pigeons', 'update', { id: 'p1', data: { name: 'Renombrada' } });

    expect(r.queued).toBe(true);
    expect(r.ok).toBe(true);
    const [row] = await store.list('pigeons');
    // El optimismo local NO se revierte
    expect(row?.name).toBe('Renombrada');
    expect(await store.outboxAll()).toHaveLength(1);
  });

  it('429 (rate limit): igual — encola sin revertir', async () => {
    mockApiFetch.mockResolvedValueOnce(errJson(429));
    const r = await syncMutate('pigeons', 'update', { id: 'p1', data: { name: 'X' } });
    expect(r.queued).toBe(true);
    expect(await store.outboxAll()).toHaveLength(1);
  });

  it('401 (sesión revocada): encola y conserva (reintento tras re-login)', async () => {
    mockApiFetch.mockResolvedValueOnce(errJson(401));
    const r = await syncMutate('pigeons', 'update', { id: 'p1', data: { name: 'X' } });
    expect(r.queued).toBe(true);
    expect(await store.outboxAll()).toHaveLength(1);
  });

  it('400 (validación): revierte el optimismo y NO encola', async () => {
    mockApiFetch.mockResolvedValueOnce(errJson(400));
    const r = await syncMutate('pigeons', 'update', { id: 'p1', data: { name: 'X' } });
    expect(r.ok).toBe(false);
    expect(r.queued).toBe(false);
    expect(await store.outboxAll()).toHaveLength(0);
  });
});

describe('M-3: el pull no revive ítems de catálogo con delete pendiente', () => {
  it('ítem con op delete en outbox: el pull replace lo excluye del espejo', async () => {
    // delete local aplicado + op pendiente
    await syncMutate('catalog', 'delete', {
      id: 'c1',
      data: { listType: 'colors', value: 'Blanco' },
    });
    mockApiFetch.mockReset(); // simular que el push no salió (offline→online)

    // El pull trae la lista completa CON el ítem todavía (server no conoce el delete)
    mockApiFetch.mockResolvedValueOnce(
      okJson(pullBody({
        entities: {
          catalog: [
            { id: 'c1', listType: 'colors', value: 'Blanco', sortOrder: 0, updatedAt: '2026-09-01T00:00:00.000Z' },
            { id: 'c2', listType: 'colors', value: 'Negro', sortOrder: 1, updatedAt: '2026-09-01T00:00:00.000Z' },
          ],
        },
      }))
    );
    mockApiFetch.mockResolvedValue(okJson(pullBody({ entities: { catalog: [] } })));

    await fullSync();

    const values = await getCatalogValues('colors');
    // 'Blanco' tiene delete pendiente → NO revive
    expect(values).toEqual(['Negro']);
    // La op sigue pendiente (se aplicará en el próximo push)
    expect(await store.outboxAll()).toHaveLength(1);
  });
});

describe('A-2: el pull conserva el enriquecimiento local de tratamientos', () => {
  it('fila cruda del server no borra pigeons/pigeonIds del espejo', async () => {
    // Detalle visto online: fila enriquecida con pacientes
    await store.put('treatments', [{
      id: 't1', disease: 'Tricomoniasis', updatedAt: '2026-09-01T00:00:00.000Z',
      pigeonIds: ['pg1', 'pg2'], pigeons: [{ id: 'pg1' }, { id: 'pg2' }], pigeonCount: 2,
    } as SyncRow]);

    // El pull trae la fila cruda (sin pacientes) porque el server tocó updatedAt
    mockApiFetch.mockResolvedValue(
      okJson(pullBody({
        entities: {
          treatments: [{ id: 't1', disease: 'Tricomoniasis', updatedAt: '2026-09-05T00:00:00.000Z' }],
        },
      }))
    );

    await fullSync();

    const [row] = await store.list('treatments');
    expect(row?.pigeonIds).toEqual(['pg1', 'pg2']);
    expect((row as { pigeons?: unknown[] })?.pigeons).toHaveLength(2);
    // La clave del server sí se actualiza
    expect(row?.updatedAt).toBe('2026-09-05T00:00:00.000Z');
  });
});

describe('A-1: getCatalogValues acepta el dominio enum de BD (defensivo)', () => {
  it('filas con listType "PIGEON_COLORS" (enum crudo) matchean la clave corta', async () => {
    await store.put('catalog', [
      { id: 'x1', listType: 'PIGEON_COLORS', value: 'Azul', sortOrder: 1, updatedAt: '2026-09-01T00:00:00.000Z' },
      { id: 'x2', listType: 'DISEASES', value: 'Coccidiosis', sortOrder: 0, updatedAt: '2026-09-01T00:00:00.000Z' },
    ]);

    expect(await getCatalogValues('colors')).toEqual(['Azul']);
    expect(await getCatalogValues('diseases')).toEqual(['Coccidiosis']);
    expect(await getCatalogValues('breeds')).toEqual([]);
  });

  it('deduplica por valor (id local + id server del mismo ítem)', async () => {
    await store.put('catalog', [
      { id: 'local-1', listType: 'colors', value: 'Rojo', sortOrder: 0, updatedAt: '2026-09-01T00:00:00.000Z' },
      { id: 'server-9', listType: 'colors', value: 'Rojo', sortOrder: 1, updatedAt: '2026-09-01T00:00:00.000Z' },
    ]);
    expect(await getCatalogValues('colors')).toEqual(['Rojo']);
  });
});
