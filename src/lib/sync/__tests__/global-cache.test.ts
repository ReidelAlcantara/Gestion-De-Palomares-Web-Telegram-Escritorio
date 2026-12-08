// ============================================
// TESTS DE CACHÉ GLOBAL DE SOLO-LECTURA (Fase C4) - v4.1.0
// ============================================
// Cubre la caché con TTL de datos globales (competiciones, rankings,
// mercado): escritura best-effort, lectura con expiración y formato de
// antigüedad para el banner de la UI.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ---- Store falso en memoria ----
import type { LocalStore, GlobalCacheRow } from '../local-db';
import type { OutboxRow, SyncRow, SyncEntity, DeadLetterRow } from '../types';

class FakeStore implements LocalStore {
  rows: Record<SyncEntity, Map<string, SyncRow>> = {
    pigeons: new Map(), breedings: new Map(), captures: new Map(),
    treatments: new Map(), transactions: new Map(),
    catalog: new Map(), profile: new Map(),
    // V5 Fase D (P3): las entidades de Capturas pro en el store falso
    seasons: new Map(), rounds: new Map(), trainings: new Map(),
  };
  outboxRows: OutboxRow[] = [];
  globalCache: Map<string, GlobalCacheRow> = new Map();
  private seq = 0;
  meta: Record<string, unknown> = {};

  async list(entity: SyncEntity): Promise<SyncRow[]> { return [...this.rows[entity].values()]; }
  async get(entity: SyncEntity, id: string) { return this.rows[entity].get(id); }
  async put(entity: SyncEntity, rows: SyncRow[]) { for (const r of rows) this.rows[entity].set(r.id, r); }
  async patch(entity: SyncEntity, id: string, changes: Record<string, unknown>) {
    const prev = this.rows[entity].get(id);
    if (prev) this.rows[entity].set(id, { ...prev, ...changes });
    return this.rows[entity].get(id);
  }
  async remove(entity: SyncEntity, id: string) { this.rows[entity].delete(id); }
  async wipe() {
    for (const e of Object.keys(this.rows) as SyncEntity[]) this.rows[e].clear();
    this.outboxRows = [];
    this.meta = {};
  }
  async outboxAdd(op: Omit<OutboxRow, 'seq'>) { this.outboxRows.push({ ...op, seq: ++this.seq }); }
  async outboxAll() { return [...this.outboxRows]; }
  async outboxUpdate(op: OutboxRow) { void op; }
  async outboxRemove(clientOpIds: string[]) { void clientOpIds; }
  // v4.9.0 (PG-02): dead-letter (exigida por la interfaz)
  dlqRows: DeadLetterRow[] = [];
  async dlqAdd(row: Omit<DeadLetterRow, 'seq'>) { this.dlqRows.push({ ...row }); }
  async dlqAll() { return [...this.dlqRows]; }
  async dlqRemove(clientOpIds: string[]) { void clientOpIds; }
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
import { readGlobalCache, writeGlobalCache, formatCacheAge, GLOBAL_CACHE_TTL_MS } from '../global-cache';

let store: FakeStore;

beforeEach(() => {
  store = new FakeStore();
  setLocalStore(store);
});

describe('readGlobalCache / writeGlobalCache', () => {
  it('escritura y lectura inmediata: devuelve los datos con edad ~0', async () => {
    await writeGlobalCache('competitions', [{ id: 'c1', name: 'Copa' }]);
    const entry = await readGlobalCache<{ id: string; name: string }[]>('competitions');
    expect(entry).not.toBeNull();
    expect(entry!.data[0].name).toBe('Copa');
    expect(entry!.ageMs).toBeGreaterThanOrEqual(0);
    expect(entry!.ageMs).toBeLessThan(1000);
  });

  it('entrada expirada (TTL 24 h superado): devuelve null', async () => {
    // Entrada escrita "hace 25 horas"
    await store.globalPut({ key: 'rankings', value: [], cachedAt: Date.now() - 25 * 60 * 60 * 1000 });
    const entry = await readGlobalCache('rankings');
    expect(entry).toBeNull();
  });

  it('entrada dentro del TTL personalizado: válida', async () => {
    await store.globalPut({ key: 'market', value: { items: 3 }, cachedAt: Date.now() - 30 * 60 * 1000 });
    const entry = await readGlobalCache<{ items: number }>('market', 60 * 60 * 1000); // TTL 1 h
    expect(entry).not.toBeNull();
    expect(entry!.data.items).toBe(3);
  });

  it('clave inexistente: null (sin error)', async () => {
    expect(await readGlobalCache('no-existe')).toBeNull();
  });

  it('TTL por defecto: 24 horas', () => {
    expect(GLOBAL_CACHE_TTL_MS).toBe(24 * 60 * 60 * 1000);
  });
});

describe('formatCacheAge', () => {
  it('formatea minutos, horas y días en español', () => {
    expect(formatCacheAge(30 * 1000)).toBe('ahora mismo');
    expect(formatCacheAge(5 * 60 * 1000)).toBe('hace 5 min');
    expect(formatCacheAge(3 * 60 * 60 * 1000)).toBe('hace 3 h');
    expect(formatCacheAge(2 * 24 * 60 * 60 * 1000)).toBe('hace 2 días');
    expect(formatCacheAge(24 * 60 * 60 * 1000)).toBe('hace 1 día');
  });
});
