// ============================================
// OFFLINE QUEUE - PalomaGest
// ============================================
// Cola de sincronización para operaciones offline.
// Usa localStorage para almacenar operaciones pendientes
// cuando no hay conexión. Cuando vuelve, procesa la cola.
// ============================================
'use client';

const QUEUE_KEY = 'palomagest-offline-queue';

export interface QueuedOperation {
  id: string;
  url: string;
  method: string;
  body?: any;
  timestamp: number;
  description?: string; // Para mostrar al usuario
}

class OfflineQueue {
  private queue: QueuedOperation[] = [];
  private listeners: Set<() => void> = new Set();

  constructor() {
    this.loadFromStorage();
  }

  private loadFromStorage() {
    if (typeof window === 'undefined') return;
    try {
      const stored = localStorage.getItem(QUEUE_KEY);
      if (stored) {
        this.queue = JSON.parse(stored);
      }
    } catch {
      this.queue = [];
    }
  }

  private saveToStorage() {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
    } catch {
      // localStorage lleno o no disponible
    }
    this.notifyListeners();
  }

  private notifyListeners() {
    this.listeners.forEach(fn => fn());
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  get pendingCount(): number {
    return this.queue.length;
  }

  get pending(): QueuedOperation[] {
    return [...this.queue];
  }

  async enqueue(op: Omit<QueuedOperation, 'id' | 'timestamp'>): Promise<string> {
    const id = `op-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
    const operation: QueuedOperation = {
      ...op,
      id,
      timestamp: Date.now(),
    };
    this.queue.push(operation);
    this.saveToStorage();
    return id;
  }

  async processQueue(): Promise<{ success: number; failed: number }> {
    if (this.queue.length === 0) return { success: 0, failed: 0 };

    let success = 0;
    let failed = 0;
    const remaining: QueuedOperation[] = [];

    for (const op of this.queue) {
      try {
        const res = await fetch(op.url, {
          method: op.method,
          headers: { 'Content-Type': 'application/json' },
          body: op.body ? JSON.stringify(op.body) : undefined,
        });

        if (res.ok) {
          success++;
        } else {
          // Si es 4xx (error del cliente), no reintentar
          if (res.status >= 400 && res.status < 500) {
            failed++;
          } else {
            // 5xx: reintentar más tarde
            remaining.push(op);
            failed++;
          }
        }
      } catch {
        // Error de red: reintentar más tarde
        remaining.push(op);
        failed++;
      }
    }

    this.queue = remaining;
    this.saveToStorage();

    return { success, failed };
  }

  clear() {
    this.queue = [];
    this.saveToStorage();
  }

  remove(id: string) {
    this.queue = this.queue.filter(op => op.id !== id);
    this.saveToStorage();
  }
}

export const offlineQueue = new OfflineQueue();

// ============================================
// Hook para sincronización automática
// ============================================

import { useState, useEffect, useSyncExternalStore } from 'react';
import { isOnline, onConnectivityChange } from '@/lib/platform';

export function useOfflineSync() {
  // Estado derivado de stores externos vía useSyncExternalStore:
  // lectura inicial SIN setState-in-effect y sin riesgo de
  // "tearing". Los snapshots son primitivas (boolean/número),
  // por lo que la estabilidad referencial está garantizada.
  const online = useSyncExternalStore(
    onConnectivityChange, // subscribe: (cb) => unsubscribe — firma compatible
    isOnline,             // snapshot: navigator.onLine
    () => true            // snapshot del servidor (SSR)
  );

  const pendingCount = useSyncExternalStore(
    (onStoreChange) => offlineQueue.subscribe(onStoreChange),
    () => offlineQueue.pendingCount,
    () => 0
  );

  const [syncing, setSyncing] = useState(false);

  // Effect SOLO de efectos secundarios: al reconectar, procesar
  // la cola pendiente y avisar al resto de la app. El estado
  // (online/pendingCount) ya no se toca aquí — llega vía store.
  useEffect(() => {
    const unsubscribeConn = onConnectivityChange(async (isOn) => {
      if (isOn && offlineQueue.pendingCount > 0) {
        setSyncing(true);
        try {
          const result = await offlineQueue.processQueue();

          // Disparar evento global para que los componentes sepan que se sincronizó
          if (typeof window !== 'undefined' && result.success > 0) {
            window.dispatchEvent(new CustomEvent('palomagest-synced', { detail: result }));
          }
        } finally {
          setSyncing(false);
        }
      }
    });

    return () => {
      unsubscribeConn();
    };
  }, []);

  return { online, pendingCount, syncing };
}
