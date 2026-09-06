// ============================================
// HOOK DE LAYOUT POR PLATAFORMA - PalomaGest (v4.0.0)
// Decide qué chrome de navegación usa cada plataforma:
//   - APK nativa + Telegram MiniApp → drawer lateral + barra acoplada
//   - Web / PWA (navegador)         → barra inferior FLOTANTE + hoja "Más"
//
// Implementado con useSyncExternalStore (patrón recomendado para
// "external system" = el entorno del navegador):
//   - getServerSnapshot → false (SSR / hidratación)
//   - getSnapshot       → decisión real en cliente
// React re-renderiza limpiamente tras la hidratación SIN mismatch
// y SIN setState síncrono dentro de effects.
// ============================================
'use client';

import { useSyncExternalStore } from 'react';
import { drawerNavigationEnabled, floatingBottomBarEnabled } from '@/lib/platform';

// La plataforma no cambia durante la vida de la pestaña:
// suscripción vacía (re-render solo por hidratación → snapshot).
const subscribeNoop = () => () => {};

/** ¿Esta plataforma usa drawer lateral? (APK + Telegram) */
export function useDrawerNavigation(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => drawerNavigationEnabled(),
    () => false
  );
}

/** ¿Esta plataforma usa barra inferior flotante + hoja "Más"? (web/PWA) */
export function useFloatingBottomBar(): boolean {
  return useSyncExternalStore(
    subscribeNoop,
    () => floatingBottomBarEnabled(),
    () => false
  );
}
