// ============================================
// SYNC OFFLINE (cliente) - Tipos compartidos
// v3.8.0 — persistencia local + sync bidireccional
// v4.1.0 (Fase C1) — pseudo-entidades 'catalog' y 'profile'
// ============================================
// Entidades sincronizadas (nombres = rutas API). Desde v4.1.0 se suman dos
// "pseudo-entidades" de contorno:
//   - catalog: ítems de ConfigurableList (colores, razas, clima, …). El pull
//     las manda COMPLETAS (lista pequeña, sin delta) y el push acepta
//     create/delete triviales.
//   - profile: el perfil del palomar (User). Registro único por usuario con
//     id local sintético 'me'; el push acepta update.
export type SyncEntity =
  | 'pigeons'
  | 'breedings'
  | 'captures'
  | 'treatments'
  | 'transactions'
  | 'catalog'
  | 'profile';

// Entidades replicadas con delta por cursor (las 5 operativas). El catálogo
// y el perfil viajan completos en cada pull (ver applyPullBatch).
export const SYNC_ENTITIES: SyncEntity[] = ['pigeons', 'breedings', 'captures', 'treatments', 'transactions'];

/** Id local sintético de la fila única del espejo de perfil. */
export const PROFILE_LOCAL_ID = 'me';

// Fila local: espejo plano del registro del servidor (fechas como ISO string)
export interface SyncRow {
  id: string;
  updatedAt: string;
  deletedAt?: string | null;
  [key: string]: unknown;
}

// Operación del outbox (aún no confirmada por el servidor).
// 'remove_patient' (Fase C3): baja de un paciente individual de un
// tratamiento activo (TreatmentPigeon) — paridad con el DELETE REST
// /api/treatments/[id]/pigeons.
export interface OutboxRow {
  seq?: number; // autoincremento de Dexie
  clientOpId: string;
  entity: SyncEntity;
  action: 'create' | 'update' | 'delete' | 'remove_patient';
  id?: string;
  data?: Record<string, unknown>;
  enqueuedAt: number;
  attempts: number;
}

// ============================================
// v4.9.0 (PG-02 + PG-04, auditoría 2026-11-28): DEAD-LETTER QUEUE.
// Operación que el servidor rechazó de forma permanente (error de
// validación tras MAX_ATTEMPTS) o que entró en conflicto con el
// estado del servidor. ANTES se eliminaba del outbox en silencio
// (console.error) — el cambio local se perdía sin vía de recuperación.
// AHORA se conserva en IndexedDB con su trazabilidad completa y la
// UI la muestra con opciones de reintentar o descartar.
// ============================================
export type DeadLetterReason = 'error' | 'conflict';

export interface DeadLetterRow {
  seq?: number; // autoincremento de Dexie
  clientOpId: string;
  entity: SyncEntity;
  action: 'create' | 'update' | 'delete' | 'remove_patient';
  id?: string;
  data?: Record<string, unknown>;
  enqueuedAt: number; // cuándo se creó la op original
  attempts: number; // intentos agotados antes de caer aquí
  failedAt: number; // cuándo entró en la DLQ
  reason: DeadLetterReason;
  serverError?: string; // último mensaje del servidor
}

/** Etiqueta legible de cada acción (para la UI de la dead-letter). */
export const DEAD_LETTER_ACTION_LABELS: Record<DeadLetterRow['action'], string> = {
  create: 'Alta',
  update: 'Edición',
  delete: 'Baja',
  remove_patient: 'Quitar paciente',
};

/** Etiqueta legible de cada entidad (para la UI de la dead-letter). */
export const DEAD_LETTER_ENTITY_LABELS: Record<SyncEntity, string> = {
  pigeons: 'Paloma',
  breedings: 'Reproducción',
  captures: 'Captura',
  treatments: 'Tratamiento',
  transactions: 'Transacción',
  catalog: 'Lista configurable',
  profile: 'Perfil del palomar',
};

// Respuesta del servidor. catalog/profile son opcionales (pseudo-entidades
// completas añadidas en v4.1.0; respuestas antiguas o de tests sin ellas se
// tratan como ausentes).
export interface PullResponse {
  cursor: string;
  epoch: number;
  hasMore: boolean;
  entities: Partial<Record<SyncEntity, SyncRow[]>>;
}

export interface PushOpResult {
  clientOpId: string;
  status: 'applied' | 'replayed' | 'conflict' | 'error';
  record?: unknown;
  error?: string;
}

export interface PushResponse {
  results: PushOpResult[];
  serverTime: string;
}

// Estado visible para la UI (Header / Configuración)
export interface SyncStatus {
  state: 'idle' | 'syncing';
  pending: number;
  /** v4.9.0 (PG-02): operaciones en la dead-letter (rechazadas o en conflicto). */
  failed: number;
  lastSyncAt: number | null;
  lastResult: 'ok' | 'partial' | 'error' | null;
}

// Genera ids únicos del lado del cliente (uuid v4):
// necesario para crear referencias offline (captura → paloma) y para la
// idempotencia del push (clientOpId).
export function genId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }
  // Fallback (WebView antiguo)
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}${Math.random().toString(36).slice(2, 10)}`;
}
