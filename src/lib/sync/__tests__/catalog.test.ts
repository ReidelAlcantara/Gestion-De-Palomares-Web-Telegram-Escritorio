// ============================================
// TESTS DE CATÁLOGO OFFLINE (Fase C1) - v4.1.0
// ============================================
// Cubre la fachada de listas configurables sobre el motor de sync:
//   - lectura cache-first (espejo → localStorage → REST)
//   - alta/baja offline (ops al outbox)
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
  async globalDelete(key: string) { this.globalCache?.delete?.(key); }
  async globalPut(row: GlobalCacheRow) { this.globalCache.set(row.key, row); }
  // v4.25.0 (OFF-02): commitMutation del fake — secuencial (la
  // atomicidad real la garantiza DexieStore en producción).
  async commitMutation(op: Omit<OutboxRow, 'seq'>, projection: () => Promise<void>) {
    await this.outboxAdd(op);
    await projection();
  }

}

import { setLocalStore } from '../engine';
import { getCatalogValues, loadCatalogOptions, catalogCreate, catalogDelete } from '../catalog';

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

describe('getCatalogValues', () => {
  it('filtra por listType y ordena por sortOrder', async () => {
    await store.put('catalog', [
      { id: 'c1', listType: 'colors', value: 'Azul', sortOrder: 5, updatedAt: 't' },
      { id: 'c2', listType: 'colors', value: 'Blanco', sortOrder: 1, updatedAt: 't' },
      { id: 'c3', listType: 'breeds', value: 'Racer', sortOrder: 0, updatedAt: 't' },
      { id: 'c4', listType: 'colors', value: 'Tumbado', sortOrder: 3, deletedAt: 't', updatedAt: 't' },
    ]);
    const values = await getCatalogValues('colors');
    expect(values).toEqual(['Blanco', 'Azul']); // orden por sortOrder, tumba fuera
  });
});

describe('loadCatalogOptions', () => {
  it('espejo primero: devuelve valores del espejo y refresca el localStorage', async () => {
    await store.put('catalog', [
      { id: 'c1', listType: 'colors', value: 'Azul', sortOrder: 0, updatedAt: 't' },
    ]);
    const values = await loadCatalogOptions('colors');
    expect(values).toEqual(['Azul']);
    // El localStorage queda fresco para los formularios que aún lo usan
    expect(JSON.parse(localStorage.getItem('palomagest-lists-cache') || '{}').colors).toEqual(['Azul']);
    // Sin REST: el espejo basta
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('espejo vacío → localStorage como segunda fuente', async () => {
    localStorage.setItem('palomagest-lists-cache', JSON.stringify({ colors: ['Rojo', 'Negro'] }));
    const values = await loadCatalogOptions('colors');
    expect(values).toEqual(['Rojo', 'Negro']);
    expect(mockApiFetch).not.toHaveBeenCalled();
  });

  it('sin espejo ni localStorage y con red: REST como última fuente', async () => {
    mockApiFetch.mockResolvedValueOnce(okJson(['Verde']));
    const values = await loadCatalogOptions('colors');
    expect(values).toEqual(['Verde']);
    expect(mockApiFetch).toHaveBeenCalledWith('/api/configurable-lists?type=colors');
    // Cachea en localStorage para la próxima
    expect(JSON.parse(localStorage.getItem('palomagest-lists-cache') || '{}').colors).toEqual(['Verde']);
  });

  it('sin nada y sin red: lista vacía sin lanzar errores', async () => {
    mockIsOnline.mockReturnValue(false);
    const values = await loadCatalogOptions('colors');
    expect(values).toEqual([]);
  });
});

describe('catalogCreate / catalogDelete', () => {
  it('create offline: fila optimista en el espejo + op en outbox', async () => {
    mockIsOnline.mockReturnValue(false);
    const result = await catalogCreate('colors', 'Moteado');
    expect(result.queued).toBe(true);

    const rows = await store.list('catalog');
    expect(rows).toHaveLength(1);
    expect(rows[0].listType).toBe('colors');
    expect(rows[0].value).toBe('Moteado');

    const ops = await store.outboxAll();
    expect(ops).toHaveLength(1);
    expect(ops[0].entity).toBe('catalog');
    expect(ops[0].action).toBe('create');
    expect(ops[0].data?.listType).toBe('colors');
  });

  it('delete offline: reutiliza el id de la fila espejada y la quita del espejo', async () => {
    mockIsOnline.mockReturnValue(false);
    await store.put('catalog', [
      { id: 'c1', listType: 'colors', value: 'Azul', sortOrder: 0, updatedAt: 't' },
    ]);

    const result = await catalogDelete('colors', 'Azul');
    expect(result.queued).toBe(true);

    // La fila desaparece del espejo
    expect(await store.list('catalog')).toHaveLength(0);

    // La op viaja con el id de la fila (replay idempotente por valor)
    const ops = await store.outboxAll();
    expect(ops).toHaveLength(1);
    expect(ops[0].entity).toBe('catalog');
    expect(ops[0].action).toBe('delete');
    expect(ops[0].id).toBe('c1');
    expect(ops[0].data?.value).toBe('Azul');
  });
});
