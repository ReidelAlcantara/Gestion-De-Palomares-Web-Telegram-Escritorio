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

import { useEffect, useSyncExternalStore } from 'react';
import { drawerNavigationEnabled, floatingBottomBarEnabled, detectPlatform } from '@/lib/platform';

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

// ============================================
// REDISEÑO WEB (sesión 22, 2026-11-13)
// ============================================
// ¿Debe montarse el shell de escritorio (rail lateral + layout de
// escritorio)? Solo en plataforma web (navegador/PWA — sin QvaPay,
// sin Telegram, sin APK). El CSS de escritorio vive bajo la clase
// `platform-web` de <html> (script anti-flash de layout.tsx) y solo
// pinta a partir de 1024px; el rail además se desmonta bajo ese
// ancho (la barra flotante sigue siendo la navegación en ventanas
// estrechas de escritorio).
// ============================================

function webShellEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  // Solo plataforma 'web' (navegador o PWA instalada con sesión JWT).
  // El bot de Telegram, la mini-app QvaPay y el APK (Capacitor → 'web'
  // pero con isNativePlatform) quedan fuera: ellos siguen con su chrome
  // móvil (drawer + barra acoplada) intacto.
  if (detectPlatform() !== 'web') return false;
  if (typeof (window as any).Capacitor?.isNativePlatform?.() === 'boolean' && (window as any).Capacitor.isNativePlatform()) return false;
  // Rail solo a partir de lg (1024px) — la clase platform-web está en
  // <html> desde antes de hidratar, pero el ancho de ventana manda.
  return window.innerWidth >= 1024;
}

/** ¿Shell de escritorio web (rail lateral)? (web/PWA en viewport ≥1024px) */
export function useWebShell(): boolean {
  return useSyncExternalStore(
    subscribeResize,
    webShellEnabled,
    () => false
  );
}

// El ancho de ventana SÍ cambia: suscripción real a resize (pasiva).
function subscribeResize(callback: () => void): () => void {
  window.addEventListener('resize', callback, { passive: true });
  return () => window.removeEventListener('resize', callback);
}

// ============================================
// SYNC POST-HIDRATACIÓN DE `platform-web` (fix 2026-11-14)
// ============================================
// El script anti-flash de layout.tsx (platform-web-noflash) vive AL
// FINAL de la cadena beforeInteractive, después de los scripts
// externos de Telegram y QvaPay. El runtime de Next (app-bootstrap)
// ejecuta esa cadena en SECUENCIA con fail-fast: si el CDN de
// telegram.org/qvapay.com falla o se bloquea, la promesa se rechaza
// y los scripts inline POSTERIORES nunca corren → sin clase
// platform-web → sin padding-left del rail → el contenido queda
// DEBAJO de la barra lateral (layout de escritorio roto,
// intermitente según la disponibilidad del CDN).
//
// Este hook es la fuente de verdad post-hidratación — el mismo
// patrón que ya usa QvaPayProvider con `in-qvapay`: replica la
// MISMA condición del script anti-flash (navegador/PWA con o sin
// sesión — el login de escritorio también vive bajo esta clase) y
// sincroniza la clase al montar: la añade si el script no corrió
// por el fallo del CDN, y la QUITA en los canales donde no
// aplica (Telegram/QvaPay/APK — limpia el estado corrupto que
// deja el script cuando telegram-web-app.js no cargó).
// ============================================
export function useSyncPlatformWebClass(): void {
  useEffect(() => {
    const isPlainWeb =
      !(window as any).QvaPay &&
      !(window.Telegram && window.Telegram.WebApp && window.Telegram.WebApp.initData) &&
      !(window as any).Capacitor?.isNativePlatform?.();
    document.documentElement.classList.toggle('platform-web', isPlainWeb);
  }, []);
}
