// ============================================
// API: /api/auth/telegram-link/start - Login web/APK con Telegram (v4.6.0)
// ============================================
// POST (sin body; sin auth — el dispositivo aún no tiene sesión)
//
// Genera un código de 6 caracteres (10 min de vida) que el usuario
// confirma desde el BOT de Telegram (enlace t.me/<bot>?start=web-<code>
// → botón «✅ Conceder acceso»). Patrón WhatsApp Web: quien confirma es
// una cuenta Telegram REAL verificada por Telegram, así el navegador
// JAMÁS recibe ni pide credenciales.
//
// Respuestas:
//   200 { success:true, code:'AB3D7K', expiresAt, ttlSeconds:600,
//        botUsername:'PalomaGestBot', deepLink:'https://t.me/...' }
//        · botUsername/deepLink pueden ser null (getMe falló): la UI
//          degrada mostrando solo el código.
//   429 rate limit (5 códigos / 10 min por IP)
//   500 error interno
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkTelegramLinkStartRateLimit, getClientIP } from '@/lib/rate-limit';
import {
  createTelegramLinkCode,
  getBotUsername,
  LINK_CODE_TTL_MS,
} from '@/lib/telegram-link-server';

export async function POST(request: NextRequest) {
  try {
    // Rate limit por IP: frenar flood a la tabla (crear códigos no
    // expone nada — el canje exige confirmación en el bot — pero no
    // tiene sentido permitir ráfagas).
    const clientIP = getClientIP(request);
    const rateLimit = await checkTelegramLinkStartRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados códigos solicitados. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    // Crear el código (con limpieza oportunista de caducados)
    const { code, expiresAt } = await createTelegramLinkCode();

    // Username del bot para el enlace profundo (cacheado; null si la
    // Bot API no responde — la UI degrada con el código a secas)
    const botUsername = await getBotUsername();
    const deepLink = botUsername
      ? `https://t.me/${botUsername}?start=web-${code}`
      : null;

    return NextResponse.json({
      success: true,
      code,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: Math.floor(LINK_CODE_TTL_MS / 1000),
      botUsername,
      deepLink,
    });
  } catch (error) {
    console.error('[TELEGRAM-LINK] Error generando código:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
