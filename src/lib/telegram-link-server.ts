// ============================================
// TELEGRAM LINK (server) - Login web/APK con Telegram (v4.6.0)
// ============================================
// Patrón tipo WhatsApp Web: el navegador o la APK muestran un código
// de 6 caracteres + un enlace profundo al bot (t.me/<bot>?start=web-
// <code>). El usuario pulsa «✅ Conceder acceso» en el bot (callback
// weblogin:<code>): el bot ya conoce su telegramId REAL (firmado por
// Telegram), crea/verifica la cuenta y canjea el código de forma
// atómica. El polling del navegador recibe entonces un JWT de 30 días
// idéntico al de Google/QvaPay (mismas rutas API, revocable con tv).
//
// Sustituye a qvapay-link (v4.6.0): la web/APK autentican
// EXCLUSIVAMENTE con Telegram o Google; QvaPay solo entra por su
// mini-app (directriz de auth por plataforma del dueño).
//
// SEGURIDAD:
// - Código: 6 chars de un alfabeto SIN ambiguos (sin I/O/0/1) →
//   31^6 ≈ 887 millones de combinaciones, generado con crypto.randomInt.
// - Vida: 10 minutos. Canje atómico con UPDATE ... WHERE consumedAt IS
//   NULL (una sola request gana; la perdedora ve count 0 → rechazo
//   genérico, sin revelar si el código existió).
// - Fuerza bruta: cubierta por rate limits específicos (callback del
//   bot 10/10 min por usuario, start 5/10 min por IP) además del
//   global 300/60 s del proxy.
// - La identidad confirmante la firma Telegram (el update llega por el
//   webhook sellado con TELEGRAM_WEBHOOK_SECRET): nunca se piden
//   credenciales en la web.
// ============================================
import { randomInt } from 'crypto';
import { db } from '@/lib/db';

// Alfabeto sin caracteres ambiguos: A-Z sin I ni O, dígitos 2-9
// (0 y 1 fuera — se confunden con O y I en muchas fuentes).
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const LINK_CODE_LENGTH = 6;
export const LINK_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutos
// Vida total de una fila no usada: TTL + 1 h de gracia para que el
// polling pueda informar 'expired' (y no 'invalid') un rato más.
const EXPIRED_GRACE_MS = 60 * 60 * 1000;

// Forma válida: 6 chars del MISMO alfabeto sin ambiguos (sin I/O/0/1),
// derivado del alfabeto (fuente única de verdad). Así una errata con
// caracteres ambiguos se reporta como "formato inválido" y no como
// "código no encontrado" (más útil para el usuario).
const CODE_SHAPE = new RegExp(`^[${CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`);

/** Prefijo del payload de /start que abre el flujo en el bot. */
export const START_PAYLOAD_PREFIX = 'web-';

/** Prefijo del callback_data del botón «✅ Conceder acceso». */
export const WEBLOGIN_CALLBACK_PREFIX = 'weblogin:';

/** Genera un código aleatorio de 6 chars (crypto-random, sin ambiguos). */
export function generateLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Normaliza una entrada de código: trim, mayúsculas, sin espacios ni
 * guiones ("ab-3d 7k" → "AB3D7K"). Devuelve null si no tiene la forma
 * válida (6 chars A-Z2-9 tras normalizar).
 */
export function normalizeLinkCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input.trim().toUpperCase().replace(/[\s-]/g, '');
  return CODE_SHAPE.test(normalized) ? normalized : null;
}

/**
 * Extrae el código del payload de /start ("web-AB3D7K" → "AB3D7K").
 * Acepta mayúsculas/minúsculas en el prefijo. Devuelve null si el
 * payload no corresponde al flujo o no normaliza.
 */
export function codeFromStartPayload(payload: unknown): string | null {
  if (typeof payload !== 'string') return null;
  if (!payload.toUpperCase().startsWith(START_PAYLOAD_PREFIX.toUpperCase())) return null;
  return normalizeLinkCode(payload.slice(START_PAYLOAD_PREFIX.length));
}

/**
 * Extrae el código del callback_data del bot ("weblogin:AB3D7K" →
 * "AB3D7K"). Devuelve null si no corresponde al flujo o no normaliza.
 */
export function codeFromCallbackData(data: unknown): string | null {
  if (typeof data !== 'string') return null;
  if (!data.startsWith(WEBLOGIN_CALLBACK_PREFIX)) return null;
  return normalizeLinkCode(data.slice(WEBLOGIN_CALLBACK_PREFIX.length));
}

/** ¿La fila sigue viva para efectos del polling? (no entregada aún) */
export function isLinkCodeLive(expiresAt: Date): boolean {
  return expiresAt.getTime() > Date.now();
}

/**
 * Crea un código nuevo de login web.
 * - Limpieza oportunista: borra filas caducadas hace >1 h (barato con
 *   el índice @@index([expiresAt]); evita que la tabla crezca).
 * - Colisión (unique): reintenta con un código nuevo. Con 31^6 de
 *   espacio y TTL de 10 min es prácticamente imposible, pero el
 *   constraint decide la carrera si dos IPs generan el mismo código.
 */
export async function createTelegramLinkCode(): Promise<{ code: string; expiresAt: Date }> {
  // Limpieza: una llamada por start (rate-limited), no por poll
  await db.telegramLinkCode
    .deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - EXPIRED_GRACE_MS) } },
    })
    .catch(() => {
      /* la limpieza es best-effort: no bloquea la creación */
    });

  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateLinkCode();
    try {
      await db.telegramLinkCode.create({ data: { code, expiresAt } });
      return { code, expiresAt };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isUniqueViolation =
        message.includes('Unique constraint') || message.includes('P2002');
      if (!isUniqueViolation || attempt === 2) throw error;
      // reintento con otro código
    }
  }
  /* inalcanzable: el loop retorna o lanza */
  throw new Error('No se pudo generar el código de acceso');
}

/**
 * Canje ATÓMICO del código por el usuario Telegram que confirmó en el
 * bot. La cuenta debe existir ya (el bot la crea/verifica ANTES de
 * llamar aquí, con el telegramId firmado por Telegram).
 *
 * Un solo UPDATE condicionado (`WHERE code = ? AND consumedAt IS NULL
 * AND expiresAt > now`) decide el ganador entre confirmaciones
 * concurrentes: solo la primera obtiene count 1. Devuelve false si el
 * código no existe, ya fue consumido o expiró — el llamador responde
 * el MISMO mensaje genérico en los tres casos (anti-enumeración).
 */
export async function consumeTelegramLinkCode(
  code: string,
  userId: string,
  telegramId: string
): Promise<boolean> {
  const result = await db.telegramLinkCode.updateMany({
    where: {
      code,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { consumedAt: new Date(), userId, telegramId },
  });
  return result.count === 1;
}

// ============================================
// Usuario del bot (upsert por telegramId)
// ============================================
// Misma lógica que /api/auth/telegram (mini-app): upsert por
// telegramId; el username por defecto viene del perfil de Telegram.
// Extraída a lib para reutilizarla en el flujo de confirmación del
// bot (el webhook NO pasa por esa ruta).
export interface TelegramBotUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export async function upsertTelegramUser(from: TelegramBotUser) {
  const telegramId = from.id.toString();
  const defaultUsername =
    from.username || from.first_name || `Usuario_${telegramId.slice(-4)}`;

  return db.user.upsert({
    where: { telegramId },
    update: {},
    create: {
      telegramId,
      username: defaultUsername.trim(),
      loftPhoto: null,
      isDarkMode: false,
      reducedMotion: false,
      tipsCompleted: false,
    },
  });
}

// ============================================
// Username del bot (para el enlace t.me) — getMe cacheado
// ============================================
// El cliente necesita t.me/<bot>?start=web-<code>. El username se
// consulta a la Bot API (getMe) una vez por instancia y se cachea
// 1 h: si Telegram falla, el flujo degrada (la UI muestra el código
// sin enlace y pide abrir el bot a mano).
let cachedBotUsername: { value: string; at: number } | null = null;
const BOT_USERNAME_TTL_MS = 60 * 60 * 1000;

export async function getBotUsername(): Promise<string | null> {
  if (cachedBotUsername && Date.now() - cachedBotUsername.at < BOT_USERNAME_TTL_MS) {
    return cachedBotUsername.value;
  }
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  if (!botToken) return null;
  try {
    const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`, {
      signal: AbortSignal.timeout(5_000),
    });
    const data = (await res.json()) as { ok?: boolean; result?: { username?: string } };
    if (data.ok && data.result?.username) {
      cachedBotUsername = { value: data.result.username, at: Date.now() };
      return data.result.username;
    }
    return null;
  } catch {
    return null;
  }
}
