// ============================================
// DETECCIÓN DE PLATAFORMA - PalomaGest
// Utilidad central para detectar en qué entorno
// se ejecuta la aplicación:
// - telegram: dentro de Telegram WebApp (iframe)
// - web: navegador web / PWA instalada (con autenticación JWT)
// - browser: navegador en desarrollo (sin auth)
// ============================================

export type Platform = 'telegram' | 'web' | 'browser';

// ============================================
// Detección de Capacitor (APK Android nativa)
// Capacitor inyecta window.Capacitor con isNativePlatform()
// ============================================
function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta esto en runtime
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

export function detectPlatform(): Platform {
  if (typeof window === 'undefined') return 'browser';

  // Detectar Capacitor (APK) — se trata como 'web' (usa JWT)
  // pero con assets locales y APIs remotas
  if (isCapacitorNative()) {
    return 'web';
  }

  // Detectar Telegram WebApp
  if (window.Telegram?.WebApp?.initData) {
    return 'telegram';
  }

  // Detectar si la app está instalada como PWA (standalone)
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;

  const hasWebSession = !!localStorage.getItem('palomagest-web-token');

  if (isStandalone || hasWebSession) {
    return 'web';
  }

  return 'browser';
}

export const isTelegram = () => detectPlatform() === 'telegram';
export const isWeb = () => detectPlatform() === 'web';
export const isBrowser = () => detectPlatform() === 'browser';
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
//   - Web/PWA en navegador: NO — la navegación vive en la barra
//     inferior flotante + hoja "Más" (reemplazo del drawer)
// ============================================
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta esto en runtime
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

/** ¿Debe mostrarse el drawer lateral? (APK + Telegram) */
export function drawerNavigationEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  return isNativeApp() || detectPlatform() === 'telegram';
}

/** ¿Barra inferior flotante con hoja "Más"? (web/PWA sin drawer) */
export function floatingBottomBarEnabled(): boolean {
  if (typeof window === 'undefined') return false;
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
