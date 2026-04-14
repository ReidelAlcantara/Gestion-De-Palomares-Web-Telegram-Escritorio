// ============================================
// DETECCIÓN DE PLATAFORMA - PalomaGest
// Utilidad central para detectar en qué entorno
// se ejecuta la aplicación:
// - telegram: dentro de Telegram WebApp (iframe)
// - desktop: dentro de Tauri WebView (Windows/Mac/Linux)
// - mobile: dentro de Tauri mobile (Android/iOS) - Futuro
// - browser: navegador web estándar (desarrollo/fallback)
//
// Sienta bases para futuro soporte offline con
// base de datos local y sincronización.
// ============================================

export type Platform = 'telegram' | 'desktop' | 'mobile' | 'browser';

// ============================================
// Declaración de tipos para Tauri en window
// ============================================
declare global {
  interface Window {
    __TAURI_INTERNALS__?: Record<string, unknown>;
    __TAURI__?: Record<string, unknown>;
  }
}

// ============================================
// Detectar plataforma actual
// Orden de prioridad:
// 1. Tauri desktop/mobile (más específico)
// 2. Telegram WebApp
// 3. Browser (fallback)
// ============================================
export function detectPlatform(): Platform {
  if (typeof window === 'undefined') return 'browser';

  // Detectar Tauri (desktop o mobile)
  const isTauri = !!(window.__TAURI_INTERNALS__ || window.__TAURI__);
  if (isTauri) {
    // En el futuro, diferenciar mobile vs desktop via user agent o Tauri API
    const isMobileUA = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    return isMobileUA ? 'mobile' : 'desktop';
  }

  // Detectar Telegram WebApp
  if (window.Telegram?.WebApp?.initData) {
    return 'telegram';
  }

  return 'browser';
}

// ============================================
// Helpers de plataforma
// ============================================
export const isTelegram = () => detectPlatform() === 'telegram';
export const isDesktop = () => detectPlatform() === 'desktop';
export const isMobile = () => detectPlatform() === 'mobile';
export const isBrowser = () => detectPlatform() === 'browser';
export const isTauri = () => isDesktop() || isMobile();
export const isNative = () => isTauri(); // Alias para claridad

// ============================================
// Preparación para futuro modo offline
// Detecta si hay conexión a Internet disponible
// ============================================
export function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true;
  return navigator.onLine;
}

// ============================================
// Escuchar cambios de conectividad (futuro sync)
// ============================================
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
