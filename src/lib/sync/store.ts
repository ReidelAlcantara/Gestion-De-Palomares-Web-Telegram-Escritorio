// ============================================
// SYNC OFFLINE (cliente) - Store de estado para la UI
// ============================================
// Store externo minimalista (compatible con useSyncExternalStore):
// el snapshot es un objeto estable que solo se reemplaza al cambiar.
// ============================================
import type { SyncStatus } from './types';

const listeners = new Set<() => void>();

// v4.9.0 (PG-02): failed = ops en la dead-letter (inicial 0 — los
// snapshots heredados sin el campo se tratan como sin dead-letter)
let status: SyncStatus = {
  state: 'idle',
  pending: 0,
  failed: 0,
  lastSyncAt: null,
  lastResult: null,
};

export function subscribeSyncStatus(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getSyncStatusSnapshot(): SyncStatus {
  return status;
}

// Snapshot para SSR (sin BD ni red)
export function getSyncStatusServerSnapshot(): SyncStatus {
  return status;
}

export function setSyncStatus(patch: Partial<SyncStatus>): void {
  const next: SyncStatus = { ...status, ...patch };
  // Solo notificar si cambió de verdad (referencia nueva solo en cambio real)
  if (
    next.state !== status.state ||
    next.pending !== status.pending ||
    next.failed !== status.failed ||
    next.lastSyncAt !== status.lastSyncAt ||
    next.lastResult !== status.lastResult
  ) {
    status = next;
    listeners.forEach((fn) => fn());
  }
}
