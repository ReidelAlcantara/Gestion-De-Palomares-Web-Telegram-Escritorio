// ============================================
// SYNC OFFLINE (cliente) - BD local (Dexie/IndexedDB)
// ============================================
// Espejo local de las 5 entidades sincronizadas + outbox + metadatos.
// Instancia perezosa: solo en navegador (la app es client-rendered; el
// export estático de la APK prerenderiza HTML sin tocar IndexedDB).
//
// Elección de IndexedDB (ver docs/offline-sync-analisis.md): misma base de
// código en APK/web/PWA/Telegram, asíncrona, índices, decenas de MB.
// El acceso queda encapsulado en LocalStore (repo.ts) para permitir un
// futuro cambio a SQLite nativo (@capacitor-community/sqlite) sin tocar
// el motor ni las pantallas.
// ============================================
import Dexie, { type Table } from 'dexie';
import type { SyncRow, OutboxRow } from './types';

export interface MetaRow {
  key: string;
  value: unknown;
}

class PalomaLocalDb extends Dexie {
  pigeons!: Table<SyncRow, string>;
  breedings!: Table<SyncRow, string>;
  captures!: Table<SyncRow, string>;
  treatments!: Table<SyncRow, string>;
  transactions!: Table<SyncRow, string>;
  outbox!: Table<OutboxRow, number>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super('palomagest-sync');
    this.version(1).stores({
      pigeons: 'id, updatedAt, status, sex, role, motherId, fatherId',
      breedings: 'id, updatedAt, maleId, femaleId, state',
      captures: 'id, updatedAt, capturerPigeonId, captureDate',
      treatments: 'id, updatedAt, startDate, endDate',
      transactions: 'id, updatedAt, type, createdAt',
      // outbox: secuencia FIFO + unicidad de clientOpId
      outbox: '++seq, &clientOpId, entity',
      meta: 'key',
    });
  }
}

let _db: PalomaLocalDb | null = null;

/** BD local (singleton perezoso). null en servidor o si IndexedDB falla. */
export function getLocalDb(): PalomaLocalDb | null {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') return null;
  if (!_db) {
    try {
      _db = new PalomaLocalDb();
    } catch {
      _db = null;
    }
  }
  return _db;
}

// ============================================
// Interfaz de almacenamiento (testeable / sustituible por SQLite)
// ============================================
export interface LocalStore {
  list(entity: 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions'): Promise<SyncRow[]>;
  get(entity: 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions', id: string): Promise<SyncRow | undefined>;
  put(entity: 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions', rows: SyncRow[]): Promise<void>;
  patch(entity: 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions', id: string, changes: Record<string, unknown>): Promise<SyncRow | undefined>;
  remove(entity: 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions', id: string): Promise<void>;
  wipe(): Promise<void>;
  outboxAdd(op: Omit<OutboxRow, 'seq'>): Promise<void>;
  outboxAll(): Promise<OutboxRow[]>;
  outboxUpdate(op: OutboxRow): Promise<void>;
  outboxRemove(clientOpIds: string[]): Promise<void>;
  metaGet<T = unknown>(key: string): Promise<T | undefined>;
  metaSet(key: string, value: unknown): Promise<void>;
}

/** Implementación Dexie de LocalStore. No-op segura si no hay BD. */
export class DexieStore implements LocalStore {
  private db(): PalomaLocalDb | null {
    return getLocalDb();
  }

  async list(entity: Parameters<LocalStore['list']>[0]): Promise<SyncRow[]> {
    const db = this.db();
    if (!db) return [];
    return db[entity].toArray();
  }

  async get(entity: Parameters<LocalStore['get']>[0], id: string): Promise<SyncRow | undefined> {
    const db = this.db();
    if (!db) return undefined;
    return db[entity].get(id);
  }

  async put(entity: Parameters<LocalStore['put']>[0], rows: SyncRow[]): Promise<void> {
    const db = this.db();
    if (!db || rows.length === 0) return;
    // bulkPut: upsert por id (duplicados entre lotes del pull, inofensivos)
    await db[entity].bulkPut(rows);
  }

  async patch(entity: Parameters<LocalStore['patch']>[0], id: string, changes: Record<string, unknown>): Promise<SyncRow | undefined> {
    const db = this.db();
    if (!db) return undefined;
    await db[entity].update(id, changes);
    return db[entity].get(id);
  }

  async remove(entity: Parameters<LocalStore['remove']>[0], id: string): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db[entity].delete(id);
  }

  async wipe(): Promise<void> {
    const db = this.db();
    if (!db) return;
    await Promise.all([
      db.pigeons.clear(),
      db.breedings.clear(),
      db.captures.clear(),
      db.treatments.clear(),
      db.transactions.clear(),
      db.outbox.clear(),
      db.meta.clear(),
    ]);
  }

  async outboxAdd(op: Omit<OutboxRow, 'seq'>): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db.outbox.add(op);
  }

  async outboxAll(): Promise<OutboxRow[]> {
    const db = this.db();
    if (!db) return [];
    return db.outbox.orderBy('seq').toArray(); // FIFO estricto
  }

  async outboxUpdate(op: OutboxRow): Promise<void> {
    const db = this.db();
    if (!db || op.seq === undefined) return;
    // Cambios escalares (attempts) — no reescribir la fila completa para
    // evitar el tipado de UpdateSpec con índice de paths
    await db.outbox.update(op.seq, { attempts: op.attempts });
  }

  async outboxRemove(clientOpIds: string[]): Promise<void> {
    const db = this.db();
    if (!db || clientOpIds.length === 0) return;
    await db.outbox.bulkDelete(
      (await db.outbox.toArray()).filter((o) => clientOpIds.includes(o.clientOpId)).map((o) => o.seq!)
    );
  }

  async metaGet<T = unknown>(key: string): Promise<T | undefined> {
    const db = this.db();
    if (!db) return undefined;
    const row = await db.meta.get(key);
    return row?.value as T | undefined;
  }

  async metaSet(key: string, value: unknown): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db.meta.put({ key, value });
  }
}
