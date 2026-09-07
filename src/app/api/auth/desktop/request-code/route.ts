// ============================================
// API: SOLICITAR CÓDIGO DE VERIFICACIÓN DESKTOP
// POST /api/auth/desktop/request-code
//
// Genera un código de 6 dígitos y lo envía al usuario
// via bot de Telegram para autenticación en escritorio.
//
// Body: { telegramId: string }
// Response: { success: true, message: string }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { generateVerificationCode } from '@/lib/auth';
import { checkRequestCodeRateLimit } from '@/lib/rate-limit';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { telegramId } = body;

    if (!telegramId) {
      return NextResponse.json(
        { error: 'Se requiere el ID de Telegram' },
        { status: 400 }
      );
    }

    // ============================================
    // Rate limiting: máximo 3 códigos por 10 minutos por telegramId
    // Evita spam de códigos al mismo usuario
    // ============================================
    const rateLimit = checkRequestCodeRateLimit(telegramId.toString());
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados códigos solicitados. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateLimit.retryAfter || 60),
          },
        }
      );
    }

    // Verificar que el usuario existe en la base de datos
    const user = await db.user.findUnique({
      where: { telegramId: telegramId.toString() },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'No se encontró una cuenta vinculada a este ID de Telegram. Debes registrarte primero en la MiniApp de Telegram.' },
        { status: 404 }
      );
    }

    // Invalidar códigos anteriores no usados
    await db.verificationCode.updateMany({
      where: {
        telegramId: telegramId.toString(),
        used: false,
      },
      data: { used: true },
    });

    // Generar nuevo código
    const code = generateVerificationCode();
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000); // 5 minutos

    // Guardar en base de datos
    await db.verificationCode.create({
      data: {
        telegramId: telegramId.toString(),
        code,
        expiresAt,
      },
    });

    // Enviar código via bot de Telegram
    const message = `🔐 *Código de Verificación PalomaGest*\n\nTu código para iniciar sesión en la app de escritorio es:\n\n\`${code}\`\n\n⏰ Este código expira en 5 minutos.\n⚠️ No compartas este código con nadie.`;

    const sendRes = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: telegramId.toString(),
        text: message,
        parse_mode: 'Markdown',
      }),
    });

    // v4.2.0 (auditoría B4): verificar la respuesta del bot — antes se
    // respondía success aunque el mensaje nunca llegara (p. ej. si el
    // usuario nunca abrió chat con el bot, Telegram rechaza el envío)
    let delivered = sendRes.ok;
    if (delivered) {
      try {
        const sendBody = await sendRes.json();
        delivered = sendBody?.ok === true;
      } catch {
        delivered = false;
      }
    }
    if (!delivered) {
      console.error('[DESKTOP AUTH] El bot no pudo entregar el código (¿iniciaste chat con el bot?)');
      return NextResponse.json(
        {
          error: 'No se pudo enviar el código por Telegram. Abre primero un chat con el bot de PalomaGest (/start) e reintenta.',
        },
        { status: 502 }
      );
    }

    console.log('[DESKTOP AUTH] Código enviado vía Telegram');

    return NextResponse.json({
      success: true,
      message: 'Código de verificación enviado a tu Telegram',
      username: user.username,
    });
  } catch (error) {
    console.error('[DESKTOP AUTH] Error al solicitar código:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
