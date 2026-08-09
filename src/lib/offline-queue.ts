// ============================================
// OFFLINE QUEUE - PalomaGest
// ============================================
// Cola de sincronización para operaciones offline.
// Usa IndexedDB (via localStorage como fallback simple)
// para almacenar operaciones pendientes cuando no hay conexión.
//
// Cuando vuelve la conexión, procesa la cola automáticamente.
//
// Uso:
//   import { offlineQueue, useOfflineSync } from '@/lib/offline-queue';
//
//   // Encolar operación
//   await offlineQueue.enqueue({
//     url: '/api/pigeons',
//     method: 'POST',
//     body: { name: 'Nueva paloma', ... },
//   });
//
//   // En componente: procesar cola cuando vuelve online
//   useOfflineSync();
// ============================================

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
'use client';

import { useState, useEffect } from 'react';
import { isOnline, onConnectivityChange } from '@/lib/platform';

export function useOfflineSync() {
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    setOnline(isOnline());
    setPendingCount(offlineQueue.pendingCount);

    const unsubscribeConn = onConnectivityChange(async (isOn) => {
      setOnline(isOn);
      if (isOn && offlineQueue.pendingCount > 0) {
        setSyncing(true);
        const result = await offlineQueue.processQueue();
        setSyncing(false);
        setPendingCount(offlineQueue.pendingCount);

        // Disparar evento global para que los componentes sepan que se sincronizó
        if (typeof window !== 'undefined' && result.success > 0) {
          window.dispatchEvent(new CustomEvent('palomagest-synced', { detail: result }));
        }
      }
    });

    const unsubscribeQueue = offlineQueue.subscribe(() => {
      setPendingCount(offlineQueue.pendingCount);
    });

    return () => {
      unsubscribeConn();
      unsubscribeQueue();
    };
  }, []);

  return { online, pendingCount, syncing };
}
