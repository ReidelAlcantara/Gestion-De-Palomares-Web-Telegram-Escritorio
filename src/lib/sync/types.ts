// ============================================
// SYNC OFFLINE (cliente) - Tipos compartidos
// v3.8.0 — persistencia local + sync bidireccional
// ============================================
// Entidades sincronizadas (nombres = rutas API):
export type SyncEntity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions';

export const SYNC_ENTITIES: SyncEntity[] = ['pigeons', 'breedings', 'captures', 'treatments', 'transactions'];

// Fila local: espejo plano del registro del servidor (fechas como ISO string)
export interface SyncRow {
  id: string;
  updatedAt: string;
  deletedAt?: string | null;
  [key: string]: unknown;
}

// Operación del outbox (aún no confirmada por el servidor)
export interface OutboxRow {
  seq?: number; // autoincremento de Dexie
  clientOpId: string;
  entity: SyncEntity;
  action: 'create' | 'update' | 'delete';
  id?: string;
  data?: Record<string, unknown>;
  enqueuedAt: number;
  attempts: number;
}

// Respuesta del servidor
export interface PullResponse {
  cursor: string;
  epoch: number;
  hasMore: boolean;
  entities: Record<SyncEntity, SyncRow[]>;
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
