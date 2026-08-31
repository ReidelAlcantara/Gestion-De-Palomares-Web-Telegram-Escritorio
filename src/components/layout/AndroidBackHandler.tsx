// ============================================
// ANDROID BACK HANDLER - PalomaGest
// ============================================
// Cablea el botón de retroceso físico/gestual de Android
// a la navegación interna de la app (historial Zustand).
//
// ¿Por qué es necesario? La app es un SPA de ruta única:
// las pantallas son estado, no entradas del historial del
// navegador. Sin este handler, Capacitor no tiene "atrás"
// que retroceder en el WebView y Android cierra la app al
// pulsar el botón del sistema.
//
// Comportamiento (en orden de prioridad):
//   1. Drawer abierto → se cierra (el "atrás" lo cierra)
//   2. Existe pantalla anterior real en el historial
//      (y no es la splash, que es transitoria) → goBack()
//   3. Se está en la raíz de la app → doble pulsación
//      para salir (aviso con toast, ventana de 2 s)
//
// Solo activo en la APK nativa (Capacitor). En web, PWA y
// Telegram el componente no registra nada (el botón atrás
// del navegador ya lo gestiona el propio navegador).
// ============================================
'use client';

import { useEffect, useRef } from 'react';
import { App as CapApp } from '@capacitor/app';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store';
import { isNativeApp } from '@/lib/apk-updater';

// Ventana para la doble pulsación de salida (ms)
const DOUBLE_PRESS_WINDOW = 2000;

export function AndroidBackHandler() {
  const lastPressRef = useRef(0);

  useEffect(() => {
    // Web / PWA / Telegram: sin acción (no hay botón de sistema)
    if (!isNativeApp()) return;

    let disposed = false;
    let handle: { remove: () => Promise<void> } | null = null;

    const handleBackButton = () => {
      const { isDrawerOpen, closeDrawer, navigationHistory, goBack } =
        useAppStore.getState();

      // 1) Drawer abierto → cerrarlo
      if (isDrawerOpen) {
        closeDrawer();
        return;
      }

      // 2) Pantalla anterior real → retroceder en el historial
      //    ('splash' es transitoria: nunca se vuelve a ella)
      const prev =
        navigationHistory.length > 1
          ? navigationHistory[navigationHistory.length - 2]
          : null;
      if (prev && prev !== 'splash') {
        goBack();
        return;
      }

      // 3) Raíz de la app → doble pulsación para salir
      const now = Date.now();
      if (now - lastPressRef.current < DOUBLE_PRESS_WINDOW) {
        CapApp.exitApp();
      } else {
        lastPressRef.current = now;
        toast('Pulsa atrás de nuevo para salir', {
          duration: DOUBLE_PRESS_WINDOW,
        });
      }
    };

    // El evento backButton solo existe con el plugin @capacitor/app
    // instalado; si falla el registro, la app sigue funcionando
    // (el botón haría el comportamiento por defecto de Android).
    CapApp.addListener('backButton', handleBackButton)
      .then((h) => {
        if (disposed) h.remove().catch(() => {});
        else handle = h;
      })
      .catch(() => { /* registro no disponible: sin acción */ });

    return () => {
      disposed = true;
      handle?.remove().catch(() => {});
    };
  }, []);

  // Componente sin UI: solo registra/desregistra el listener
  return null;
}
