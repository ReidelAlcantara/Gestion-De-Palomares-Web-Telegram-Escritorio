// ============================================
// API UTILS - PalomaGest
// Wrapper alrededor de fetch para manejar:
// - Headers de autenticación automáticos (JWT para Web/PWA)
// - Headers de Telegram (initData)
// - Respuestas de error comunes
// ============================================

import { detectPlatform } from './platform';

const WEB_TOKEN_KEY = 'palomagest-web-token';
const LEGACY_DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const LEGACY_DESKTOP_USER_KEY = 'palomagest-desktop-user';
export const WEB_USER_KEY = 'palomagest-web-user';

const API_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || '';

interface FetchOptions extends RequestInit {}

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
}

export async function apiFetch(url: string, options: FetchOptions = {}) {
  const platform = detectPlatform();
  const headers = new Headers(options.headers || {});

  if (platform === 'web') {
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

  const fullUrl = platform === 'web' && !url.startsWith('http') && API_BASE_URL
    ? `${API_BASE_URL}${url}`
    : url;

  const response = await fetch(fullUrl, {
    ...options,
    headers,
  });

  if (response.status === 401 && platform === 'web') {
    clearWebSession();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('palomagest-unauthorized'));
    }
  }

  return response;
}
