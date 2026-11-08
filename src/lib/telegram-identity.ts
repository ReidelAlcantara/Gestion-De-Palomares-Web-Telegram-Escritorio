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
