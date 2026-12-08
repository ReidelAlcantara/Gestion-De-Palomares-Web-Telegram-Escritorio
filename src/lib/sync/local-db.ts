// ============================================
// SYNC OFFLINE (cliente) - BD local (Dexie/IndexedDB)
// ============================================
// Espejo local de las 5 entidades sincronizadas + outbox + metadatos.
// v4.1.0 (Fases C1/C4): + tabla 'catalog' (ítems de listas configurables),
// 'profile' (perfil del palomar, fila única id='me') y 'global_cache'
// (caché de solo-lectura con TTL para datos globales: competiciones,
// rankings, mercado).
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
import type { SyncRow, OutboxRow, DeadLetterRow, SyncEntity } from './types';

export interface MetaRow {
  key: string;
  value: unknown;
}

// Caché global de solo-lectura (Fase C4): filas { key, value, cachedAt }
export interface GlobalCacheRow {
  key: string;
  value: unknown;
  cachedAt: number; // epoch ms — el TTL lo evalúa el lector
}

class PalomaLocalDb extends Dexie {
  pigeons!: Table<SyncRow, string>;
  breedings!: Table<SyncRow, string>;
  captures!: Table<SyncRow, string>;
  treatments!: Table<SyncRow, string>;
  transactions!: Table<SyncRow, string>;
  catalog!: Table<SyncRow, string>;
  profile!: Table<SyncRow, string>;
  global_cache!: Table<GlobalCacheRow, string>;
  // V5 Fase D (P3): espejo de Capturas pro — temporadas, jornadas y
  // entrenamientos (delta por cursor, mismas garantías del resto)
  seasons!: Table<SyncRow, string>;
  rounds!: Table<SyncRow, string>;
  trainings!: Table<SyncRow, string>;
  outbox!: Table<OutboxRow, number>;
  dlq!: Table<DeadLetterRow, number>;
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
    // v4.1.0 (Fases C1/C4): solo tablas NUEVAS (Dexie aplica la adición
    // sin tocar los datos de la versión 1)
    this.version(2).stores({
      catalog: 'id, listType, sortOrder',
      profile: 'id',
      global_cache: 'key',
    });
    // v4.9.0 (PG-02, auditoría 2026-11-28): dead-letter queue persistente.
    // Tabla NUEVA — Dexie la añade sin migrar nada de v1/v2.
    this.version(3).stores({
      dlq: '++seq, &clientOpId, entity, reason, failedAt',
    });
    // v4.15.0 (PG-04, plan fase 2 §2.3): AMBOS estados + resolución en la
    // dead-letter. Los campos nuevos NO están indexados (no se consulta por
    // ellos), así que el ESQUEMA no cambia — pero la migración versionada
    // rellena los opcionales de los registros EXISTENTES con null/false para
    // que el resolutor los vea uniformes (un registro de v4.9.0 sin
    // serverState se resuelve con las opciones viejas retry/discard y NUNCA
    // se queda sin salida — plan §2.6.6).
    this.version(4)
      .stores({
        dlq: '++seq, &clientOpId, entity, reason, failedAt',
      })
      .upgrade(async (tx) => {
        await tx
          .table('dlq')
          .toCollection()
          .modify((row) => {
            if (row.localState === undefined) row.localState = null;
            if (row.serverState === undefined) row.serverState = null;
            if (row.serverUpdatedAt === undefined) row.serverUpdatedAt = null;
            if (row.serverDeleted === undefined) row.serverDeleted = false;
            if (row.resolution === undefined) row.resolution = null;
            if (row.resolvedAt === undefined) row.resolvedAt = null;
            if (row.conflictRounds === undefined) row.conflictRounds = 0;
          });
      });
    // V5 Fase D (P3): tablas NUEVAS de Capturas pro (Dexie aplica la
    // adición sin tocar los datos de las versiones 1-4). Los índices
    // cubren las consultas del módulo: jornadas por temporada/estado y
    // entrenamientos por fecha; las capturas siguen resolviéndose por
    // su tabla y roundId en la fila.
    this.version(5).stores({
      seasons: 'id, updatedAt, deletedAt',
      rounds: 'id, updatedAt, seasonId, status, date',
      trainings: 'id, updatedAt, date',
    });
  }
}

let _db: PalomaLocalDb | null = null;

/**
 * v4.3.3 (P0-4b del informe de auditoría): el outbox es la única copia
 * durable de una operación offline. Si IndexedDB no está disponible
 * (modo privado, cuota agotada, navegador restringido), encolar debe
 * FALLAR ruido — un no-op silencioso hacía que syncMutate reportara
 * "guardado offline" (queued: true) de una operación que jamás se
 * envió. El espejo (put/patch/remove) sigue siendo best-effort: es
 * caché, perderlo no pierde datos.
 */
export class StoreUnavailableError extends Error {
  constructor(message = 'El almacenamiento local (IndexedDB) no está disponible en este dispositivo/navegador') {
    super(message);
    this.name = 'StoreUnavailableError';
  }
}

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

/**
 * v4.25.0 (OFF-02, informe offline 4.24.0 — P1): contexto de proyección
 * de una mutación. La proyección optimista (put/patch/remove del espejo)
 * corre DENTRO de la misma transacción Dexie que encola la op — así un
 * cierre abrupto entre outbox y espejo ya no puede dejar la op encolada
 * con la pantalla local sin reflejarla.
 */
export type MutationProjection = () => Promise<void>;

// ============================================
// Interfaz de almacenamiento (testeable / sustituible por SQLite)
// ============================================
export interface LocalStore {
  list(entity: SyncEntity): Promise<SyncRow[]>;
  get(entity: SyncEntity, id: string): Promise<SyncRow | undefined>;
  put(entity: SyncEntity, rows: SyncRow[]): Promise<void>;
  patch(entity: SyncEntity, id: string, changes: Record<string, unknown>): Promise<SyncRow | undefined>;
  remove(entity: SyncEntity, id: string): Promise<void>;
  wipe(): Promise<void>;
  outboxAdd(op: Omit<OutboxRow, 'seq'>): Promise<void>;
  outboxAll(): Promise<OutboxRow[]>;
  outboxUpdate(op: OutboxRow): Promise<void>;
  outboxRemove(clientOpIds: string[]): Promise<void>;
  // v4.9.0 (PG-02): dead-letter queue persistente
  dlqAdd(row: Omit<DeadLetterRow, 'seq'>): Promise<void>;
  dlqAll(): Promise<DeadLetterRow[]>;
  dlqRemove(clientOpIds: string[]): Promise<void>;
  metaGet<T = unknown>(key: string): Promise<T | undefined>;
  metaSet(key: string, value: unknown): Promise<void>;
  // Caché global de solo-lectura con TTL (Fase C4)
  globalGet(key: string): Promise<GlobalCacheRow | undefined>;
  globalPut(row: GlobalCacheRow): Promise<void>;
  globalDelete(key: string): Promise<void>;
  /**
   * v4.25.0 (OFF-02, informe offline 4.24.0 — P1): encola la op en el
   * outbox y aplica la proyección optimista del espejo en UNA SOLA
   * transacción. ANTES eran dos operaciones IndexedDB separadas
   * (outboxAdd y luego put/patch/remove): un cierre abrupto entre ambas
   * dejaba la operación encolada pero la vista local sin su cambio.
   * Si IndexedDB no está disponible lanza StoreUnavailableError (la op
   * NO puede garantizarse — P0-4b).
   */
  commitMutation(op: Omit<OutboxRow, 'seq'>, projection: MutationProjection): Promise<void>;
}

/** Implementación Dexie de LocalStore. No-op segura si no hay BD. */
export class DexieStore implements LocalStore {
  private db(): PalomaLocalDb | null {
    return getLocalDb();
  }

  async list(entity: SyncEntity): Promise<SyncRow[]> {
    const db = this.db();
    if (!db) return [];
    return db[entity].toArray();
  }

  async get(entity: SyncEntity, id: string): Promise<SyncRow | undefined> {
    const db = this.db();
    if (!db) return undefined;
    return db[entity].get(id);
  }

  async put(entity: SyncEntity, rows: SyncRow[]): Promise<void> {
    const db = this.db();
    if (!db || rows.length === 0) return;
    // bulkPut: upsert por id (duplicados entre lotes del pull, inofensivos)
    await db[entity].bulkPut(rows);
  }

  async patch(entity: SyncEntity, id: string, changes: Record<string, unknown>): Promise<SyncRow | undefined> {
    const db = this.db();
    if (!db) return undefined;
    await db[entity].update(id, changes);
    return db[entity].get(id);
  }

  async remove(entity: SyncEntity, id: string): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db[entity].delete(id);
  }

  async wipe(): Promise<void> {
    const db = this.db();
    if (!db) return;
    // NOTA: global_cache NO se limpia — son datos globales de solo-lectura
    // con TTL propio (Fase C4), no espejo del usuario
    await Promise.all([
      db.pigeons.clear(),
      db.breedings.clear(),
      db.captures.clear(),
      db.treatments.clear(),
      db.transactions.clear(),
      db.catalog.clear(),
      db.profile.clear(),
      // V5 Fase D (P3): el wipe del espejo incluye las entidades nuevas
      db.seasons.clear(),
      db.rounds.clear(),
      db.trainings.clear(),
      db.outbox.clear(),
      db.dlq.clear(),
      db.meta.clear(),
    ]);
  }

  async outboxAdd(op: Omit<OutboxRow, 'seq'>): Promise<void> {
    const db = this.db();
    // v4.3.3 (P0-4b): sin IndexedDB NO se puede garantizar la entrega
    // diferida — lanzar para que syncMutate lo reporte como error y no
    // como "guardado offline" (antes: return silencioso = op perdida).
    if (!db) throw new StoreUnavailableError();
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

  // ── Dead-letter queue (PG-02) ──

  async dlqAdd(row: Omit<DeadLetterRow, 'seq'>): Promise<void> {
    const db = this.db();
    if (!db) return; // best-effort: sin BD no hay dónde conservarla
    // Pisa una entrada previa del mismo clientOpId (reintento fallido de
    // nuevo): el índice único &clientOpId haría saltar un ConstraintError
    // en add(), así que se elimina la previa antes de insertar.
    const prev = (await db.dlq.toArray()).find((r) => r.clientOpId === row.clientOpId);
    if (prev?.seq !== undefined) await db.dlq.delete(prev.seq);
    await db.dlq.add(row);
  }

  async dlqAll(): Promise<DeadLetterRow[]> {
    const db = this.db();
    if (!db) return [];
    return db.dlq.orderBy('seq').toArray(); // orden de llegada
  }

  async dlqRemove(clientOpIds: string[]): Promise<void> {
    const db = this.db();
    if (!db || clientOpIds.length === 0) return;
    await db.dlq.bulkDelete(
      (await db.dlq.toArray()).filter((r) => clientOpIds.includes(r.clientOpId)).map((r) => r.seq!)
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

  async globalGet(key: string): Promise<GlobalCacheRow | undefined> {
    const db = this.db();
    if (!db) return undefined;
    return db.global_cache.get(key);
  }

  async globalPut(row: GlobalCacheRow): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db.global_cache.put(row);
  }

  async globalDelete(key: string): Promise<void> {
    const db = this.db();
    if (!db) return;
    await db.global_cache.delete(key);
  }

  async commitMutation(
    op: Omit<OutboxRow, 'seq'>,
    projection: MutationProjection
  ): Promise<void> {
    const db = this.db();
    // v4.25.0 (OFF-02): sin IndexedDB no hay entrega diferida posible —
    // lanzar para que syncMutate lo reporte como error (P0-4b), nunca un
    // falso "guardado offline".
    if (!db) throw new StoreUnavailableError();
    // UNA transacción Dexie 'rw' que cubre el outbox, TODAS las tablas de
    // entidades (la proyección toca la de la op; listamos todas porque la
    // proyección también puede leer pares, p. ej. remove_patient) y meta.
    // Si el proceso muere a mitad: rollback total (ni op ni espejo) o
    // commit total (ambos) — jamás op sin proyección ni viceversa.
    await db.transaction(
      'rw',
      [
        db.pigeons,
        db.breedings,
        db.captures,
        db.treatments,
        db.transactions,
        db.catalog,
        db.profile,
        // V5 Fase D (P3): las entidades de Capturas pro cubiertas por la
        // transacción atómica outbox + proyección (OFF-02)
        db.seasons,
        db.rounds,
        db.trainings,
        db.outbox,
        db.meta,
      ],
      async () => {
        await db.outbox.add(op);
        // La proyección usa los métodos del store (put/patch/remove/get):
        // dentro del callback se unen a ESTA transacción ambiente de Dexie.
        await projection();
      }
    );
  }
}
