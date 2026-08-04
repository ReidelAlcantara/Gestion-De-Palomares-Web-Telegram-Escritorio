// ============================================
// DETECCIÓN DE PLATAFORMA - PalomaGest
// Utilidad central para detectar en qué entorno
// se ejecuta la aplicación:
// - telegram: dentro de Telegram WebApp (iframe)
// - web: navegador web / PWA instalada (con autenticación JWT)
// - browser: navegador en desarrollo (sin auth)
// ============================================

export type Platform = 'telegram' | 'web' | 'browser';

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        [key: string]: unknown;
      };
    };
  }
}

export function detectPlatform(): Platform {
  if (typeof window === 'undefined') return 'browser';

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
