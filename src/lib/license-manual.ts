// ============================================
// FLUJO DE ACTIVACIÓN MANUAL — PalomaGest v4.5.0
// ============================================
// server-only. Cierra el circuito de la activación manual contra el
// bot de Telegram:
//
//   App (Licencia → Solicitud Directa)
//     → POST /api/license/request
//        · registra LicenseRequest con requestCode (LQ-XXXXX),
//          contactTelegramId y priceCup
//        · el bot envía AL USUARIO la tarjeta bancaria para la
//          transferencia en CUP (canal Telegram)
//        · el bot notifica AL ADMIN con el contexto completo y
//          botones ✅/❌ (callback lic:approve/reject:<código>)
//   Usuario paga → envía la CAPTURA como foto al bot
//     → webhook guarda proofFileId y reenvía la foto al admin
//   Admin aprueba → /activar LQ-XXXXX (o botón inline, o el
//     telegramId histórico) → activateLicense + aviso al usuario
//     por su canal de contacto real.
//
// Por qué NO se usa users.telegramId como identificador del flujo:
// desde v4.0 (QvaPay auth) las cuentas con identidad QvaPay o email
// lo tienen en NULL. La notificación "Telegram ID: null" con comando
// "/activar null" del 27-11-2026 fue exactamente ese caso.
// ============================================

import { randomInt } from 'crypto';
import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';
import { escapeTelegramMarkdown } from '@/lib/telegram-notify';
import { PRO_PRICE_CUP } from '@/lib/pricing';
import { validateInitData } from '@/lib/telegram-initdata';

// ============================================
// Formato de importes en CUP
// ============================================
// Separador de miles con punto (es-CU) pero DETERMINISTA: Node sin
// ICU completo (CI, runtimes mínimos) no agrupa con toLocaleString
// y el mismo código mostraría "1150" en un entorno y "1.150" en
// otro. Se formatea a mano — mismo resultado en todas partes.
export function formatCup(amount: number): string {
  return amount.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

// ============================================
// Tipos
// ============================================

export interface ManualPaymentConfig {
  /** Número de la tarjeta bancaria (16 dígitos) — env MANUAL_PAYMENT_CARD */
  card: string | null;
  /** Titular de la tarjeta — env MANUAL_PAYMENT_HOLDER */
  holder: string | null;
  /** Banco emisor (p. ej. BPA) — env MANUAL_PAYMENT_BANK */
  bank: string | null;
  /**
   * Móvil a confirmar al hacer la transferencia (Transfermóvil, Cuba) —
   * env MANUAL_PAYMENT_MOBILE. Se muestra solo si está configurado.
   */
  mobile: string | null;
  /** Equivalencia CUP del precio anual (1 qUSD) — env MANUAL_PAYMENT_PRICE_CUP */
  priceCup: number | null;
}

export interface LicenseRequestWithUser {
  id: string;
  requestCode: string | null;
  contactTelegramId: string | null;
  priceCup: number | null;
  proofFileId: string | null;
  proofReceivedAt: Date | null;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  createdAt: Date;
  user: {
    id: string;
    username: string;
    telegramId: string | null;
    qvaPayUsername: string | null;
    emailAccount?: { email: string } | null;
  };
}

export interface ActivationTarget {
  user: { id: string; username: string; telegramId: string | null };
  request: LicenseRequestWithUser | null;
}

// ============================================
// Configuración del pago manual (env vars)
// ============================================

/** Lee la configuración del pago manual desde el entorno. */
export function getManualPaymentConfig(): ManualPaymentConfig {
  const rawPrice = process.env.MANUAL_PAYMENT_PRICE_CUP;
  let priceCup: number | null = null;
  if (rawPrice) {
    const parsed = Number.parseInt(rawPrice, 10);
    if (Number.isFinite(parsed) && parsed > 0) priceCup = parsed;
  }
  // v4.24.0: tarifa del dueño — 500 CUP/año por defecto (la env
  // MANUAL_PAYMENT_PRICE_CUP puede ajustarla al cambio sin deploy;
  // actualizada en producción el mismo día del cambio de precios)
  if (priceCup === null) priceCup = PRO_PRICE_CUP;
  return {
    card: process.env.MANUAL_PAYMENT_CARD?.trim() || null,
    holder: process.env.MANUAL_PAYMENT_HOLDER?.trim() || null,
    bank: process.env.MANUAL_PAYMENT_BANK?.trim() || null,
    mobile: process.env.MANUAL_PAYMENT_MOBILE?.trim() || null,
    priceCup,
  };
}

// ============================================
// Código corto de la solicitud (LQ-XXXXX)
// ============================================

// Alfabeto SIN caracteres ambiguos (sin 0/O, 1/I/L) — el admin lo
// teclea a mano en /activar LQ-XXXXX desde el móvil.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Genera un código corto legible tipo "LQ-7K3M9".
 * 31^5 ≈ 28,6 millones de combinaciones — la unicidad real la
 * garantiza el índice unique de la BD con reintento en la ruta.
 */
export function generateRequestCode(): string {
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += CODE_ALPHABET[randomInt(0, CODE_ALPHABET.length)];
  }
  return `LQ-${code}`;
}

// ============================================
// Canal de contacto: initData de Telegram como METADATO
// ============================================
// Con identidad QvaPay elegida en la mini-app de Telegram, apiFetch
// autentica con JWT y la initData NO se usa como identidad (F6). Pero
// el canal de Telegram existe: el cliente la manda en la cabecera
// X-Telegram-Contact-Data y AQUÍ se lee, con firma validada, SOLO
// como canal de contacto (nunca como identidad de la sesión — eso
// sigue siendo exclusivo del JWT o de X-Telegram-Init-Data).

/**
 * Extrae el chat de Telegram de contacto de la petición, validando
 * la firma de la initData. Devuelve null si no hay cabecera, si la
 * firma no pasa o si falta el usuario embebido.
 *
 * NOTA de diseño: se valida la MISMA firma criptográfica que usa la
 * autenticación (lib oficial @telegram-apps/init-data-node). Un
 * atacante no puede inyectar un chat ajeno: necesitaría la firma
 * HMAC del bot sobre una initData con ese user.id.
 */
export function extractContactTelegramId(request: Request): string | null {
  const initData =
    request.headers.get('X-Telegram-Contact-Data') ||
    request.headers.get('X-Telegram-Init-Data');
  if (!initData) return null;

  // v4.8.1: validación centralizada (lib/telegram-initdata) — misma
  // ventana de 7 días y multi-token que la autenticación. Antes 24 h:
  // un webview vivo más de un día dejaba al usuario sin canal de
  // contacto para la tarjeta bancaria del pago manual.
  const validated = validateInitData(initData);
  if (!validated.ok) return null; // firma inválida o caducada: sin canal

  // La firma garantiza el user embebido — el id es el chat de contacto
  return typeof validated.user.id === 'number'
    ? validated.user.id.toString()
    : null;
}

// ============================================
// Mensajes del bot
// ============================================

/** Etiqueta legible de la identidad del usuario (la que exista). */
export function formatUserIdentity(user: LicenseRequestWithUser['user']): string {
  if (user.telegramId) return `Telegram \`${user.telegramId}\``;
  if (user.qvaPayUsername) return `QvaPay @${user.qvaPayUsername}`;
  if (user.emailAccount?.email) return `email ${user.emailAccount.email}`;
  return 'sin identidad de contacto';
}

/**
 * Mensaje para el USUARIO con la tarjeta bancaria y los pasos del
 * pago manual. Si no hay tarjeta configurada (env vars vacías),
 * devuelve el mensaje de reserva (el admin le pasará los datos).
 */
export function buildUserPaymentInstructions(
  config: ManualPaymentConfig,
  requestCode: string
): string {
  const safeCode = escapeTelegramMarkdown(requestCode);

  if (!config.card) {
    return (
      `📝 *Solicitud de activación manual recibida*\n\n` +
      `Código de solicitud: \`${safeCode}\`\n\n` +
      `El administrador te enviará en breve los datos de la tarjeta para la transferencia. ` +
      `Cuando realices el pago, envía la captura del comprobante como foto a este mismo bot.`
    );
  }

  const safeCard = escapeTelegramMarkdown(config.card);
  const priceLine = config.priceCup
    ? `💰 *Importe:* ${formatCup(config.priceCup)} CUP (1 año)`
    : `💰 *Importe:* el equivalente en CUP al cambio vigente (te lo confirma el administrador)`;

  // Datos del destino del pago: cada línea solo si está configurada.
  // En el flujo real de Cuba basta tarjeta + móvil a confirmar; el
  // titular y el banco son opcionales (env vars vacías → línea fuera).
  const paymentLines = [`💳 *Tarjeta:* \`${safeCard}\``];
  if (config.mobile) {
    paymentLines.push(`📱 *Móvil a confirmar:* \`${escapeTelegramMarkdown(config.mobile)}\``);
  }
  if (config.holder) {
    paymentLines.push(`👤 *Titular:* ${escapeTelegramMarkdown(config.holder)}`);
  }
  if (config.bank) {
    paymentLines.push(`🏛 *Banco:* ${escapeTelegramMarkdown(config.bank)}`);
  }

  return (
    `🏦 *Pago por transferencia bancaria*\n\n` +
    `Código de solicitud: \`${safeCode}\`\n\n` +
    `${priceLine}\n\n` +
    `${paymentLines.join('\n')}\n\n` +
    `1️⃣ Realiza la transferencia del importe a la tarjeta (confirma el móvil indicado).\n` +
    `2️⃣ Envía en este bot la *captura de pantalla* del comprobante.\n` +
    `3️⃣ El administrador la revisará y activará tu licencia de 1 año.\n\n` +
    `ℹ️ Este método de pago aplica para usuarios en Cuba (transferencia en CUP).`
  );
}

/**
 * Mensaje para el ADMIN con la nueva solicitud: TODAS las identidades
 * disponibles, el código corto, el precio fijado y el comando de
 * aprobación. Ya no depende del telegramId.
 */
export function buildAdminRequestNotification(
  request: LicenseRequestWithUser,
  config: ManualPaymentConfig
): string {
  const safeUsername = escapeTelegramMarkdown(request.user.username || 'sin nombre');
  const safeIdentity = formatUserIdentity(request.user);
  const safeCode = escapeTelegramMarkdown(request.requestCode || '—');
  const priceLine = request.priceCup
    ? `${formatCup(request.priceCup)} CUP`
    : 'sin precio CUP configurado (MANUAL_PAYMENT_PRICE_CUP)';

  const contactLine = request.contactTelegramId
    ? `\`${request.contactTelegramId}\` (canal del bot)`
    : 'sin canal de Telegram — contactar por la app';

  return (
    `🆕 *Nueva Solicitud de Licencia Manual*\n\n` +
    `👤 *Usuario:* ${safeUsername}\n` +
    `🆔 *Identidad:* ${safeIdentity}\n` +
    `📲 *Contacto:* ${contactLine}\n` +
    `🎫 *Código:* \`${safeCode}\`\n` +
    `💰 *Precio fijado:* ${priceLine}\n\n` +
    `El bot ya le envió la tarjeta bancaria para la transferencia. ` +
    `Cuando el usuario envíe la captura del pago, llegará a este chat.\n\n` +
    `Para aprobar: \`/activar ${safeCode}\`\n` +
    `Para rechazar: \`/rechazar ${safeCode}\``
  );
}

/**
 * Teclado inline de aprobación que viaja con la notificación al
 * admin. callback_data corto: el payload de Telegram máx. 64 bytes.
 */
export function buildRequestInlineKeyboard(requestCode: string | null): unknown | null {
  if (!requestCode) return null;
  return {
    inline_keyboard: [
      [
        { text: '✅ Aprobar', callback_data: `lic:approve:${requestCode}` },
        { text: '❌ Rechazar', callback_data: `lic:reject:${requestCode}` },
      ],
    ],
  };
}

// ============================================
// Resolución del objetivo de /activar y /rechazar
// ============================================
// Orden de resolución del argumento:
//   1. Código de solicitud (LQ-XXXXX) → la solicitud + su usuario
//      (funciona para CUALQUIER identidad: Telegram, QvaPay, email)
//   2. telegramId numérico → comportamiento histórico del comando
//   3. userId (cuid) → fallback para admins desde la web
export async function resolveActivationTarget(
  arg: string
): Promise<ActivationTarget | null> {
  const value = arg.trim();

  // 1) Código de solicitud
  if (/^LQ-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/.test(value)) {
    const request = (await db.licenseRequest.findUnique({
      where: { requestCode: value },
      include: {
        user: { include: { emailAccount: true } },
      },
    })) as LicenseRequestWithUser | null;
    if (request) {
      return { user: request.user, request };
    }
    return null;
  }

  // 2) telegramId (numérico — histórico) o 3) userId (cuid)
  const user = await db.user.findUnique({
    where: /^LQ-/.test(value) || /^\d+$/.test(value)
      ? { telegramId: value }
      : { id: value },
    include: { emailAccount: true },
  });
  if (!user) return null;

  // Si se resolvió por usuario directo, adjuntar su solicitud MANUAL
  // pendiente más reciente (para notificar por el canal correcto).
  const pending = (await db.licenseRequest.findFirst({
    where: { userId: user.id, type: 'MANUAL', status: 'PENDING' },
    orderBy: { createdAt: 'desc' },
    include: { user: { include: { emailAccount: true } } },
  })) as LicenseRequestWithUser | null;

  return { user, request: pending };
}

/**
 * Canal real para avisar al usuario tras aprobar/rechazar: su
 * telegramId de cuenta si existe y, si no, el canal de contacto de
 * la solicitud (identidad QvaPay/email dentro de la mini-app).
 */
export function resolveUserNotificationChannel(
  user: ActivationTarget['user'],
  request: LicenseRequestWithUser | null
): string | null {
  return user.telegramId || request?.contactTelegramId || null;
}
