// ============================================
// API UTILS - PalomaGest
// Wrapper alrededor de fetch para manejar:
// - Headers de autenticación automáticos (JWT para Web/PWA/Capacitor)
// - Headers de Telegram (initData)
// - Detección de Capacitor (APK) para usar URL absoluta de Vercel
// ============================================

import { detectPlatform } from './platform';
import { clearOnboardingFlags } from './flow';

const WEB_TOKEN_KEY = 'palomagest-web-token';
const LEGACY_DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const LEGACY_DESKTOP_USER_KEY = 'palomagest-desktop-user';
export const WEB_USER_KEY = 'palomagest-web-user';

// ============================================
// Detección de Capacitor (APK Android)
// En Capacitor, los assets se cargan desde file:// o https://localhost
// pero las API calls deben ir a la URL de Vercel
// ============================================
function isCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta Capacitor en window
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

// URL del backend en Vercel — se usa cuando estamos en Capacitor (APK)
// o cuando la app se sirve desde un origen distinto al backend
const API_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || '';

type FetchOptions = RequestInit;

function readWebToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = localStorage.getItem(WEB_TOKEN_KEY);
  if (token) return token;
  const legacy = localStorage.getItem(LEGACY_DESKTOP_TOKEN_KEY);
  if (legacy) {
    localStorage.setItem(WEB_TOKEN_KEY, legacy);
    localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
    const legacyUser = localStorage.getItem(LEGACY_DESKTOP_USER_KEY);
    if (legacyUser) {
      localStorage.setItem(WEB_USER_KEY, legacyUser);
      localStorage.removeItem(LEGACY_DESKTOP_USER_KEY);
    }
    return legacy;
  }
  return null;
}

export function clearWebSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(WEB_TOKEN_KEY);
  localStorage.removeItem(WEB_USER_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_USER_KEY);
  // v4.2.0 (auditoría B-1): la caché de catálogos de localStorage y los
  // flags de onboarding son datos de la SESIÓN — tras un logout/cambio de
  // cuenta no deben sobrevivir (el siguiente usuario vería el catálogo y
  // los flags de onboarding del anterior).
  localStorage.removeItem('palomagest-lists-cache');
  clearOnboardingFlags();
}

export async function apiFetch(url: string, options: FetchOptions = {}) {
  const platform = detectPlatform();
  const capacitor = isCapacitor();
  const headers = new Headers(options.headers || {});

  // En Capacitor (APK), Web/PWA o mini-app QvaPay: incluir JWT si existe.
  // (qvapay usa el mismo Bearer que web — plan §7-F3; sin headers de Telegram)
  if (platform === 'web' || platform === 'qvapay' || capacitor) {
    const token = readWebToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  if (platform === 'telegram') {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : null;
    if (initData) {
      headers.set('X-Telegram-Init-Data', initData);
    }
  }

  // En Capacitor (APK), las API calls van a la URL de Vercel
  // porque los assets estáticos se cargan desde file:// o localhost
  let fullUrl = url;
  if (capacitor && !url.startsWith('http') && API_BASE_URL) {
    fullUrl = `${API_BASE_URL}${url}`;
  } else if (platform === 'web' && !url.startsWith('http') && API_BASE_URL) {
    fullUrl = `${API_BASE_URL}${url}`;
  }

  const response = await fetch(fullUrl, {
    ...options,
    headers,
  });

  if (response.status === 401 && (platform === 'web' || platform === 'qvapay' || capacitor)) {
    clearWebSession();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('palomagest-unauthorized'));
    }
  }

  return response;
}
