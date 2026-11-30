// ============================================
// DETECCIÓN DE PLATAFORMA - PalomaGest
// Utilidad central para detectar en qué entorno
// se ejecuta la aplicación:
// - qvapay: mini-app dentro de la app de QvaPay (webview con puente window.QvaPay)
// - telegram: dentro de Telegram WebApp (iframe)
// - web: navegador web / PWA instalada (con autenticación JWT)
// - browser: navegador en desarrollo (sin auth)
// ============================================

import { getNativeTokenSync } from './native-token';

export type Platform = 'qvapay' | 'telegram' | 'web' | 'browser';

// ============================================
// Detección de Capacitor (APK Android nativa)
// Capacitor inyecta window.Capacitor con isNativePlatform()
// ============================================
function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta esto en runtime
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

// ============================================
// Detección del puente de QvaPay (mini-app)
// La app de QvaPay inyecta window.QvaPay ANTES de que
// cargue la página (docs SDK). En el simulador lo inyecta
// sdk-sim.js (beforeInteractive en layout.tsx, así que
// también existe antes de hidratar). La presencia del
// objeto es la señal oficial y única fiable.
// ============================================
export function isQvaPayMiniApp(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - el puente se inyecta en runtime
  return typeof (window as any).QvaPay === 'object' && (window as any).QvaPay !== null;
}

export function detectPlatform(): Platform {
  if (typeof window === 'undefined') return 'browser';

  // Detectar Capacitor (APK) — se trata como 'web' (usa JWT)
  // pero con assets locales y APIs remotas
  if (isCapacitorNative()) {
    return 'web';
  }

  // Detectar mini-app de QvaPay (antes que Telegram: el webview
  // de QvaPay no puede estar dentro de Telegram ni viceversa;
  // prioridad por orden de especificidad)
  if (isQvaPayMiniApp()) {
    return 'qvapay';
  }

  // Detectar Telegram WebApp
  if (window.Telegram?.WebApp?.initData) {
    return 'telegram';
  }

  // v4.3.7 (bug del dueño: auth en bucle tras el registro): webviews de
  // Telegram donde el puente nativo no cargó (CDN de telegram.org
  // bloqueado/intermitente) reciben tgWebAppData por URL — el canal ES
  // Telegram aunque window.Telegram no exista. Sin esto, la plataforma
  // se detectaba como 'browser'/'web': las llamadas salían sin
  // X-Telegram-Init-Data (401) y el splash mandaba a usuarios ya
  // registrados a la pantalla de autenticación en CADA apertura.
  try {
    const urlInitData =
      new URLSearchParams(window.location.hash.replace(/^#/, '')).get('tgWebAppData') ||
      new URLSearchParams(window.location.search).get('tgWebAppData');
    if (urlInitData) {
      return 'telegram';
    }
  } catch {
    /* URL malformada: seguir con la detección normal */
  }

  // Detectar si la app está instalada como PWA (standalone)
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  // B2 (plan fase 1): la sesión web ya NO vive en localStorage (cookie
  // '__Host-' HttpOnly ilegible por JS). Además del token legacy —
  // clientes durante la migración — se cuenta la marca NO sensible de
  // sesión por cookie: sin ella, un navegador con sesión válida se
  // detectaría como 'browser' y el AuthProvider no restauraría nada.
  // B5: en el SHELL de la APK el token nativo vive en el storage seguro
  // (caché en memoria, cargado antes de detectar plataforma); también
  // cuenta como sesión para la detección.
  const hasWebSession =
    !!localStorage.getItem('palomagest-web-token') ||
    localStorage.getItem('palomagest-web-session') === 'cookie' ||
    !!getNativeTokenSync();

  if (isStandalone || hasWebSession) {
    return 'web';
  }

  return 'browser';
}

export const isTelegram = () => detectPlatform() === 'telegram';
export const isWeb = () => detectPlatform() === 'web';
export const isBrowser = () => detectPlatform() === 'browser';
export const isQvaPay = () => detectPlatform() === 'qvapay';
export const isPWA = () => {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true
  );
};

// ============================================
// v4.0.0 — NATIVO (APK Capacitor)
// Determina si el shell debe usar el menú lateral (drawer):
//   - APK nativa: SÍ conserva drawer (decisión de producto)
//   - Telegram MiniApp: SÍ conserva drawer
//   - QvaPay mini-app: SÍ conserva drawer (móvil puro, mismo
//     contorno que APK/Telegram — plan §7-F2)
//   - Web/PWA en navegador: NO — la navegación vive en la barra
//     inferior flotante + hoja "Más" (reemplazo del drawer)
// ============================================
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta esto en runtime
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

/** ¿Debe mostrarse el drawer lateral? (APK + Telegram + QvaPay) */
export function drawerNavigationEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return isNativeApp() || detectPlatform() === 'telegram' || isQvaPayMiniApp();
}

/** ¿Barra inferior flotante con hoja "Más"? (web/PWA sin drawer) */
export function floatingBottomBarEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  // QvaPay usa la barra ACOPADA (mismo contorno que APK/Telegram)
  if (isQvaPayMiniApp()) return false;
  return !isNativeApp() && detectPlatform() !== 'telegram';
}

// Alias de compatibilidad hacia atrás
export const isDesktop = () => isWeb();
export const isMobile = () => isWeb();
export const isTauri = () => false;
export const isNative = () => false;

export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine;
}

export function onConnectivityChange(callback: (online: boolean) => void): () => void {
  const handleOnline = () => callback(true);
  const handleOffline = () => callback(false);

  window.addEventListener('online', handleOnline);
  window.addEventListener('offline', handleOffline);

  return () => {
    window.removeEventListener('online', handleOnline);
    window.removeEventListener('offline', handleOffline);
  };
}
