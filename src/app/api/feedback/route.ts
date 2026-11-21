// ============================================
// API: /api/feedback - Soporte y sugerencias
// ============================================
// POST - Recibe un mensaje de soporte/sugerencia del usuario y lo
//        reenvía al Telegram del administrador (canal que ya usa
//        la app para licencias y alertas de Sentry).
//
// Decisión de canal (2026-11-21): el repo NO tiene infraestructura
// de envío de email (EmailAccount es solo login) — el bot de
// Telegram ya está configurado en producción (TELEGRAM_BOT_TOKEN +
// ADMIN_TELEGRAM_ID, usados por el webhook de Sentry y el alta de
// licencias), llega al dueño en su teléfono sin verificar bandejas
// y funciona desde los 5 canales de la app (web/PWA/APK/Telegram/
// QvaPay). Un email habría exigido SMTP/Resend nuevo por cero valor.
//
// Diseño:
//  - Sesión obligatoria (extractUserId: JWT web o initData de
//    Telegram) — sin anónimos: el admin quiere poder responder al
//    remitente, y el rate-limit por usuario lo hace innecesario.
//  - Rate limit 3 mensajes / 15 min por usuario (mismo limitador
//    en memoria que QvaPay, suficiente para el volumen actual).
//  - Categoría (sugerencia/bug/otro) + mensaje de 10-2000 chars,
//    normalizados y validados server-side.
//  - El reenvío usa sendTelegramMessage: escape de Markdown, timeout
//    10 s y JAMÁS lanza (un fallo del bot no rompe el POST; queda en
//    logs y el usuario recibe 503 para reintentar).
//  - Se incluye username/palomar/plataforma para que el admin tenga
//    contexto sin preguntar (evita el "¿quién eres?" de ida y vuelta).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { sendTelegramMessage, escapeTelegramMarkdown } from '@/lib/telegram-notify';
import { APP_VERSION } from '@/lib/version';

// 3 mensajes por 15 minutos — margen cómodo para un usuario real
// y techo claro para spam.
const RATE_MAX = 3;
const RATE_WINDOW_MS = 15 * 60 * 1000;

// Longitudes del mensaje (el textarea del frontend tiene los mismos
// límites — esto es la barrera real server-side)
const MIN_LEN = 10;
const MAX_LEN = 2000;

const CATEGORIES = ['sugerencia', 'bug', 'otro'] as const;
type Category = (typeof CATEGORIES)[number];

const CATEGORY_EMOJI: Record<Category, string> = {
  sugerencia: '💡',
  bug: '🐞',
  otro: '💬',
};

function isCategory(v: unknown): v is Category {
  return typeof v === 'string' && (CATEGORIES as readonly string[]).includes(v);
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: sesión antes de tocar el body (mismo orden que el
    // resto de rutas POST del repo — fail-fast con 401)
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado. Debes iniciar sesión.' }, { status: 401 });
    }

    // Rate limit ANTES de armar/golpear el bot
    const rate = checkRateLimit(`feedback:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Has enviado varios mensajes seguidos. Espera ${Math.ceil((rate.retryAfter || 60) / 60)} minuto(s) antes de intentar de nuevo.` },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter || 60) } }
      );
    }

    const ADMIN_CHAT = process.env.ADMIN_TELEGRAM_ID || '';
    if (!ADMIN_CHAT) {
      // Misma política que el webhook de Sentry: sin destinatario
      // configurado se rechaza explícito (503), no un falso éxito
      console.error('[FEEDBACK] ADMIN_TELEGRAM_ID no configurado — mensaje descartado');
      return NextResponse.json(
        { error: 'El canal de soporte no está configurado en el servidor.' },
        { status: 503 }
      );
    }

    // --- Body: categoría + mensaje ---
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Cuerpo inválido.' }, { status: 400 });
    }
    const { category, message } = (body || {}) as { category?: unknown; message?: unknown };

    if (!isCategory(category)) {
      return NextResponse.json({ error: 'Categoría inválida.' }, { status: 400 });
    }

    // Normalizar: recortar espacios y colapsar saltos excesivos
    const text = typeof message === 'string' ? message.trim().replace(/\n{3,}/g, '\n\n') : '';
    if (text.length < MIN_LEN) {
      return NextResponse.json({ error: `Cuéntanos un poco más (mínimo ${MIN_LEN} caracteres).` }, { status: 400 });
    }
    if (text.length > MAX_LEN) {
      return NextResponse.json({ error: `El mensaje es demasiado largo (máximo ${MAX_LEN} caracteres).` }, { status: 400 });
    }

    // --- Contexto del remitente (para responder sin preguntar) ---
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        username: true,
        loftName: true,
        telegramId: true,
        qvaPayUsername: true,
        emailAccount: { select: { email: true } },
      },
    });
    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado.' }, { status: 404 });
    }

    // Cómo contactar de vuelta: canal prioritario por plataforma
    const contacto = user.telegramId
      ? `Telegram ID: \`${user.telegramId}\``
      : user.qvaPayUsername
        ? `QvaPay: ${escapeTelegramMarkdown(user.qvaPayUsername)}`
        : user.emailAccount?.email
          ? `Email: ${escapeTelegramMarkdown(user.emailAccount.email)}`
          : 'Sin canal directo (web sin email vinculado)';

    // Plataforma la reporta el cliente vía X-Palomagest-Platform (la
    // añade apiFetch en cada petición). No es crítico ni de confianza:
    // es ayuda al soporte, no una decisión de seguridad — un valor
    // desconocido se muestra como 'web'.
    const rawPlatform = request.headers.get('x-palomagest-platform') || '';
    const platform = ['web', 'telegram', 'qvapay', 'android'].includes(rawPlatform)
      ? rawPlatform
      : 'web';

    // --- Reenvío al Telegram del admin ---
    // Todo valor dinámico pasa por escapeTelegramMarkdown (lección
    // T-1: un username con "_" rompía el parseo y el mensaje nunca
    // llegaba — y el fallo era invisible).
    const lines = [
      `${CATEGORY_EMOJI[category]} *Nuevo feedback — ${escapeTelegramMarkdown(category)}*`,
      '',
      escapeTelegramMarkdown(text),
      '',
      '— — —',
      `*De:* ${escapeTelegramMarkdown(user.username)}${user.loftName ? ` (${escapeTelegramMarkdown(user.loftName)})` : ''}`,
      contacto,
      `*Plataforma:* ${platform} · *App:* v${APP_VERSION}`,
    ];

    const sent = await sendTelegramMessage(ADMIN_CHAT, lines.join('\n'));

    if (!sent) {
      // El bot falló (token, red, chat bloqueado): sendTelegramMessage
      // ya lo registró. 503 para que el usuario reintente.
      return NextResponse.json(
        { error: 'No se pudo enviar el mensaje ahora. Inténtalo de nuevo en unos minutos.' },
        { status: 503 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[FEEDBACK] error inesperado:', error);
    return NextResponse.json({ error: 'Error interno.' }, { status: 500 });
  }
}
