// ============================================
// SYNC OFFLINE (cliente) - Provider de ciclo de vida
// ============================================
// Registra los disparadores del sync y lo arranca:
//   - Montaje (arranque de la app, con red)
//   - Reconexión (evento online)
//   - Visibilidad (tab/foreground — incluye regreso del instalador APK)
//   - Foreground nativo (Capacitor appStateChange, solo APK)
//   - Intervalo de 5 min mientras haya red (fondo de la app abierta)
//   - Manual: evento 'palomagest-sync-now' (botón en Configuración)
// ============================================
'use client';

import { useEffect } from 'react';
import { isOnline, onConnectivityChange } from '@/lib/platform';
import { fullSync } from './engine';

const SYNC_INTERVAL_MS = 5 * 60 * 1000;

export function SyncProvider({ children }: { children?: React.ReactNode }) {
  useEffect(() => {
    // Arranque (microtask: fuera del cuerpo síncrono del effect)
    queueMicrotask(() => {
      void fullSync();
    });

    // Reconexión
    const unsubConn = onConnectivityChange((online) => {
      if (online) void fullSync();
    });

    // Visibilidad (web/PWA/Telegram)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') void fullSync();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // Foreground nativo (APK): import dinámico — en web es no-op inofensivo
    let removeAppState: (() => void) | undefined;
    import('@capacitor/app')
      .then(({ App }) => {
        return App.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => {
          if (isActive) void fullSync();
        }).then((handle) => {
          removeAppState = () => {
            void handle.remove();
          };
        });
      })
      .catch(() => {
        /* @capacitor/app no disponible (web sin Capacitor) */
      });

    // Manual (Configuración → "Sincronizar ahora")
    const handleSyncNow = () => {
      void fullSync();
    };
    window.addEventListener('palomagest-sync-now', handleSyncNow as EventListener);

    // Intervalo de refresco en background de la app abierta
    const interval = setInterval(() => {
      if (isOnline()) void fullSync();
    }, SYNC_INTERVAL_MS);

    return () => {
      unsubConn();
      document.removeEventListener('visibilitychange', handleVisibility);
      removeAppState?.();
      window.removeEventListener('palomagest-sync-now', handleSyncNow as EventListener);
      clearInterval(interval);
    };
  }, []);

  return <>{children ?? null}</>;
}
