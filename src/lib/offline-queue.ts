// ============================================
// OFFLINE QUEUE - PalomaGest
// ============================================
// v3.8.0 — REESCRITO sobre el motor de sync bidireccional
// (src/lib/sync/). La cola "offline" histórica nunca llegó a cablearse a
// ninguna pantalla y su processQueue() usaba fetch crudo (sin JWT ni URL
// absoluta: habría fallado con 401 en la APK).
//
// Este módulo mantiene la API pública original (useOfflineSync, offlineQueue)
// para no romper Header/AdminScreen, delegando en el sistema real:
//   - pendingCount = operaciones del outbox (reales, con idempotencia)
//   - syncing = ciclo pull/push en curso
//   - offlineQueue.processQueue() = fullSync() (compat AdminScreen)
// ============================================
'use client';

import { useSyncExternalStore } from 'react';
import { isOnline, onConnectivityChange } from '@/lib/platform';
import { subscribeSyncStatus, getSyncStatusSnapshot, getSyncStatusServerSnapshot } from '@/lib/sync/store';
import { fullSync } from '@/lib/sync/engine';

export function useOfflineSync() {
  // Lectura sin setState-in-effect: stores externos con snapshot estable
  const online = useSyncExternalStore(
    onConnectivityChange, // subscribe: (cb) => unsubscribe — firma compatible
    isOnline,             // snapshot: navigator.onLine
    () => true            // snapshot del servidor (SSR)
  );

  const status = useSyncExternalStore(
    subscribeSyncStatus,
    getSyncStatusSnapshot,
    getSyncStatusServerSnapshot
  );

  return {
    online,
    pendingCount: status.pending,
    failed: status.failed,
    syncing: status.state === 'syncing',
    lastSyncAt: status.lastSyncAt,
    lastResult: status.lastResult,
  };
}

// Compatibilidad AdminScreen: el "procesar cola" ahora es un sync completo
export const offlineQueue = {
  async processQueue(): Promise<{ success: number; failed: number }> {
    await fullSync();
    const s = getSyncStatusSnapshot();
    const failed = s.pending; // pendientes = no confirmadas todavía
    return { success: 0, failed };
  },
  get pendingCount(): number {
    return getSyncStatusSnapshot().pending;
  },
};
