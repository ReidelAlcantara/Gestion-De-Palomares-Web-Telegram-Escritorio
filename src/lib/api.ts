// ============================================
// API UTILS - PalomaGest
// Wrapper alrededor de fetch para manejar:
// - Headers de autenticación automáticos (JWT para Desktop)
// - Headers de Telegram (initData)
// - Respuestas de error comunes
// - Detección de base URL (futuro)
// ============================================

import { detectPlatform } from './platform';

const DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const API_BASE_URL = 'https://gestion-de-palomares-web-telegram-e.vercel.app';

interface FetchOptions extends RequestInit {
  // Opciones adicionales si se necesitan
}

/**
 * Fetch aumentado que incluye automáticamente los tokens
 * de autenticación según la plataforma actual.
 */
export async function apiFetch(url: string, options: FetchOptions = {}) {
  const platform = detectPlatform();
  const headers = new Headers(options.headers || {});

  // 1. Si estamos en Desktop/Mobile, incluir JWT
  if (platform === 'desktop' || platform === 'mobile') {
    const token = typeof window !== 'undefined' ? localStorage.getItem(DESKTOP_TOKEN_KEY) : null;
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }

  // 2. Si estamos en Telegram, incluir initData
  if (platform === 'telegram') {
    const initData = typeof window !== 'undefined' ? window.Telegram?.WebApp?.initData : null;
    if (initData) {
      headers.set('X-Telegram-Init-Data', initData);
    }
  }

  // Desktop/Mobile (local Tauri build) necesita URLs absolutas al backend en Vercel
  const fullUrl = (platform === 'desktop' || platform === 'mobile') && !url.startsWith('http')
    ? `${API_BASE_URL}${url}`
    : url;

  // Ejecutar petición
  const response = await fetch(fullUrl, {
    ...options,
    headers,
  });

  // Manejo básico de errores de sesión
  if (response.status === 401 && (platform === 'desktop' || platform === 'mobile')) {
    // Token inválido/expirado en desktop: limpiar y forzar login
    if (typeof window !== 'undefined') {
      localStorage.removeItem(DESKTOP_TOKEN_KEY);
      localStorage.removeItem('palomagest-desktop-user');
      // Podríamos disparar un evento para que AppShell redirija
      window.dispatchEvent(new CustomEvent('palomagest-unauthorized'));
    }
  }

  return response;
}
