// ============================================
// ELECCIÓN DE IDENTIDAD EN LA MINI-APP DE TELEGRAM (F6, plan v1.1)
// ============================================
// Decisión del orquestador (2026-11-09): la mini-app de Telegram SE
// MANTIENE como canal, con login de **Telegram o QvaPay** a elección
// del usuario. Esta lib centraliza esa elección:
//
//   'telegram'    → identidad Telegram clásica (initData automática)
//   'qvapay'      → identidad QvaPay: JWT de 30 días obtenido con el
//                   patrón de código de F5 (qvapay-link/start|status),
//                   canjeado desde la mini-app de QvaPay
//   'logged-out'  → sesión cerrada por el usuario: NO autenticado ni
//                   con initData ni con JWT hasta que vuelva a elegir
//   null (ausente)→ comportamiento histórico: initData de Telegram
//                   cuenta como sesión (los usuarios existentes del
//                   canal NO se desloguean con el deploy de F6)
//
// La elección vive en localStorage del webview de Telegram y se
// anuncia con un CustomEvent para que AuthProvider re-evalúe la
// sesión sin recargar.
// ============================================

export const TELEGRAM_IDENTITY_KEY = 'palomagest-telegram-identity';
export const TELEGRAM_IDENTITY_EVENT = 'palomagest:telegram-identity';

export type TelegramIdentityChoice = 'telegram' | 'qvapay' | 'logged-out';

/** Lee la elección guardada (null si no existe o el valor es inválido). */
export function getTelegramIdentityChoice(): TelegramIdentityChoice | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = localStorage.getItem(TELEGRAM_IDENTITY_KEY);
    return value === 'telegram' || value === 'qvapay' || value === 'logged-out'
      ? value
      : null;
  } catch {
    // localStorage bloqueado (webview restrictivo): comportamiento histórico
    return null;
  }
}

/**
 * Guarda la elección y anuncia el cambio por CustomEvent
 * (AuthProvider escucha y re-evalúa isAuthenticated al vuelo).
 */
export function setTelegramIdentityChoice(choice: TelegramIdentityChoice): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TELEGRAM_IDENTITY_KEY, choice);
  } catch {
    /* localStorage bloqueado: la elección solo vive en esta pantalla */
  }
  window.dispatchEvent(new CustomEvent(TELEGRAM_IDENTITY_EVENT, { detail: choice }));
}

/** Borra la elección (vuelve al comportamiento histórico). */
export function clearTelegramIdentityChoice(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TELEGRAM_IDENTITY_KEY);
  } catch {
    /* best-effort */
  }
  window.dispatchEvent(new CustomEvent(TELEGRAM_IDENTITY_EVENT, { detail: null }));
}

/**
 * ¿Está autenticada la mini-app de Telegram con los datos dados?
 *
 * - 'qvapay'     → solo con JWT vivo (la initData de Telegram NO cuenta:
 *                  el usuario eligió explícitamente otra identidad)
 * - 'logged-out' → nunca (ni initData ni JWT: sesión cerrada a propósito)
 * - null/'telegram' → con initData presente (comportamiento histórico,
 *                  también el de los usuarios existentes del canal)
 */
// ============================================
// v4.3.7 (bug reportado por el dueño): lectura robusta de initData
// ============================================
// En webviews de Telegram donde el puente nativo (script de
// telegram.org) no carga — CDN bloqueado/intermitente, clientes de
// escritorio, primer pintado — la mini-app recibe tgWebAppData por
// URL (hash o query). Antes solo se miraba window.Telegram.WebApp:
// sin puente, el canal Telegram se degradaba a 'browser', las llamadas
// salían sin X-Telegram-Init-Data (401) y el splash mandaba a usuarios
// YA REGISTRADOS a la pantalla de autenticación en cada apertura.

/** La initData del canal, del puente nativo o del parámetro de URL. */
export function getTelegramInitData(): string | null {
  if (typeof window === 'undefined') return null;
  const native = (window as unknown as {
    Telegram?: { WebApp?: { initData?: string } };
  }).Telegram?.WebApp?.initData;
  if (native) return native;
  try {
    const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const searchParams = new URLSearchParams(window.location.search);
    return hashParams.get('tgWebAppData') || searchParams.get('tgWebAppData') || null;
  } catch {
    return null;
  }
}

/** Usuario crudo de Telegram embebido en la initData (parámetro user=…). */
export function parseTelegramUserFromInitData(
  initData: string
): { id: number; first_name?: string; last_name?: string; username?: string; language_code?: string; is_premium?: boolean; photo_url?: string } | null {
  try {
    const params = new URLSearchParams(initData);
    const rawUser = params.get('user');
    if (!rawUser) return null;
    const u = JSON.parse(rawUser) as { id?: unknown };
    if (typeof u?.id !== 'number') return null;
    return u as { id: number };
  } catch {
    return null;
  }
}

export function isTelegramAuthenticated(params: {
  choice: TelegramIdentityChoice | null;
  hasTelegramUser: boolean;
  hasToken: boolean;
}): boolean {
  if (params.choice === 'qvapay') return params.hasToken;
  if (params.choice === 'logged-out') return false;
  return params.hasTelegramUser;
}

/** ¿Usa esta sesión de Telegram el JWT (identidad QvaPay elegida)? */
export function telegramIdentityUsesJwt(choice: TelegramIdentityChoice | null): boolean {
  return choice === 'qvapay';
}
