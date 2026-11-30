// ============================================
// VALIDACIÓN CENTRALIZADA DE INITDATA — PalomaGest v4.8.1
// ============================================
// server-only. Fuente única de la validación de la initData firmada
// de Telegram. La usan:
//   - /api/auth/telegram (login de la mini-app)
//   - /api/auth/telegram/exchange (canje initData → sesión, plan fase 1)
//   - license-manual.ts (canal de contacto del pago manual)
//
// CAUSA RAÍZ PRIMARIA (bug crítico, 27-11-2026): «intento iniciar
// sesión en Telegram con dos cuentas distintas y ambas me ponen
// "Tu sesión de Telegram no es válida o expiró"». En la lib
// @telegram-apps/init-data-node 1.2.2 (la del lockfile desde
// siempre) validate() retorna UNDEFINED cuando la firma es válida
// (processSign es void) — el login leía data.user de ese retorno
// → siempre undefined → 'no-user' → 401 para TODAS las cuentas,
// SIEMPRE. Entró en 6932dad (14-nov) y quedó enmascarado mientras
// se entraba con identidad QvaPay/Google; v4.6.0 (mini-app solo
// Telegram) lo destapó. El usuario ahora se obtiene con parse().
//
// CAUSA RAÍZ SECUNDARIA (misma ventana de fix): los clientes de
// Telegram (escritorio y Android) MANTIENEN vivo el webview de la
// mini-app en segundo plano: al reabrirla «desde el bot» no se
// recarga la página y window.Telegram.WebApp.initData conserva el
// auth_date del PRIMER arranque.
//
// Dos defensas, ambas compatibles hacia atrás:
//
// 1. VENTANA DE FRESCURA (TELEGRAM_INITDATA_MAX_AGE_S). La firma HMAC
//    del bot sigue siendo OBLIGATORIA e infalsificable: la ventana
//    solo acota el REPLAY.
//
//    B6 (teardown, plan fase 1 — PG-06): 7 días → **24 h**. La
//    initData YA NO viaja en cada request (B3): se usa SOLO en el
//    momento del canje y en el login. El caso del webview vivo que
//    motivó los 7 días queda cubierto por la SESIÓN PROPIA deslizante
//    de 7 días (la cookie sigue viva mientras se use); con más de 24 h
//    de webview vivo, el usuario re-canjea al reabrir desde el bot,
//    que trae initData fresca. Parámetro conservado para ajuste fino
//    con los logs de reason:'expired'.
//
// 2. MULTI-TOKEN (TELEGRAM_BOT_TOKEN + TELEGRAM_BOT_TOKEN_ALT). Si
//    la mini-app se mueve a otro bot (o se valida contra uno viejo
//    tras una reconfiguración de BotFather), basta añadir el token
//    del otro bot en _ALT — separados por comas — para que las tres
//    vías acepten initData firmada por cualquiera de ellos, sin
//    tocar código. Evita el 401 masivo por «firma inválida».
//
// Además, el rechazo devuelve un MOTIVO (reason) sin PII ni
// secretos — el login lo expone al cliente (mensajes diferenciados
// por causa) y todos lo dejan en el log del servidor.
// ============================================

import { validate } from '@telegram-apps/init-data-node';

/**
 * Ventana máxima de frescura de la initData (segundos).
 * B6 (plan fase 1): 24 h — la initData solo se usa en el canje/login;
 * el webview vivo queda cubierto por la sesión deslizante de 7 días.
 */
export const TELEGRAM_INITDATA_MAX_AGE_S = 24 * 60 * 60; // 24 h

export type InitDataRejectionReason =
  | 'expired'
  | 'invalid-signature'
  | 'no-user';

export type InitDataValidation =
  | { ok: true; user: { id: number; username?: string; firstName?: string } }
  | { ok: false; reason: InitDataRejectionReason };

/**
 * Tokens de bot aceptados para firmar initData:
 * TELEGRAM_BOT_TOKEN (principal) + TELEGRAM_BOT_TOKEN_ALT (uno o
 * varios, separados por comas — p. ej. durante una migración de
 * bot o si la mini-app está adjunta a dos bots).
 */
export function getInitDataBotTokens(): string[] {
  const tokens: string[] = [];
  const primary = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (primary) tokens.push(primary);
  const alt = process.env.TELEGRAM_BOT_TOKEN_ALT?.trim();
  if (alt) {
    for (const part of alt.split(',')) {
      const token = part.trim();
      if (token && !tokens.includes(token)) tokens.push(token);
    }
  }
  return tokens;
}

/**
 * Valida la initData contra CADA token aceptado. El orden importa
 * solo para el rendimiento (el principal va primero): cualquiera
 * que firme con éxito autentica. Si todos fallan, el reason refleja
 * el motivo más útil — 'expired' gana sobre 'invalid-signature'
 * porque es el que el usuario puede resolver solo.
 */
export function validateInitData(initData: string): InitDataValidation {
  const tokens = getInitDataBotTokens();
  let sawExpired = false;

  for (const botToken of tokens) {
    try {
      validate(initData, botToken, {
        expiresIn: TELEGRAM_INITDATA_MAX_AGE_S,
      });
      // ⚠️ BUG CRÍTICO v4.8.1 (causa raíz del 401 masivo): en
      // @telegram-apps/init-data-node 1.2.2 validate() NO retorna
      // los datos — devuelve undefined cuando la firma es válida
      // (processSign es void). El login (desde 6932dad, 14-nov) leía
      // data.user del retorno de validate() → SIEMPRE undefined →
      // 'no-user' → 401 para TODAS las cuentas. Quedó enmascarado
      // mientras se entraba con QvaPay/Google; v4.6.0 hizo de
      // Telegram la única identidad de la mini-app y lo destapó.
      // El usuario se extrae de los parámetros (mismo patrón robusto
      // que extractUserId, probado en producción): parse() de la lib
      // NO sirve — exige el campo `signature` que Telegram no siempre
      // incluye y lanza con initData sin él.
      const rawUser = new URLSearchParams(initData).get('user');
      if (!rawUser) return { ok: false, reason: 'no-user' };
      const user = JSON.parse(rawUser) as {
        id?: unknown;
        username?: string;
        first_name?: string;
      };
      if (typeof user?.id !== 'number') {
        return { ok: false, reason: 'no-user' };
      }
      return {
        ok: true,
        user: { id: user.id, username: user.username, firstName: user.first_name },
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (/expir/i.test(message) || /auth_date/i.test(message)) {
        sawExpired = true;
      }
      // Firma inválida con ESTE token: probar el siguiente (la
      // initData puede estar firmada por un bot alternativo).
      // Un user JSON malformado también cae aquí y termina en
      // invalid-signature — initData sin user válido jamás autentica.
    }
  }

  // Sin tokens configurados también termina aquí: firma imposible
  // de verificar → mismo tratamiento que firma inválida.
  return { ok: false, reason: sawExpired ? 'expired' : 'invalid-signature' };
}

/** Mensaje de log por motivo (sin PII) — lo comparten los tres puntos de uso. */
export function initdataRejectionHint(reason: InitDataRejectionReason): string {
  switch (reason) {
    case 'expired':
      return 'initData con auth_date > ventana máxima (24 h desde B6): cerrar del todo la mini-app (✕) y reabrir desde el bot trae initData fresca para el canje';
    case 'no-user':
      return 'initData sin usuario (contexto sin usuario)';
    case 'invalid-signature':
      return 'firma inválida con todos los tokens configurados: ¿la mini-app se abrió desde otro bot? (TELEGRAM_BOT_TOKEN / _ALT)';
  }
}
