import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || '';
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || '';

export async function POST(request: NextRequest) {
  try {
    // Verificar firma del webhook para prevenir llamadas no autorizadas
    const signature = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    if (WEBHOOK_SECRET && signature !== WEBHOOK_SECRET) {
      console.error('[TELEGRAM WEBHOOK] Firma inválida o faltante');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const update = await request.json();
    console.log('[TELEGRAM WEBHOOK] Update recibido:', JSON.stringify(update));

    // 1. Manejar Pagos con Stars (Pre-Checkout)
    if (update.pre_checkout_query) {
      // Validar el pago (aquí podrías verificar stock o condiciones)
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pre_checkout_query_id: update.pre_checkout_query.id,
          ok: true,
        }),
      });
      return NextResponse.json({ ok: true });
    }

    // 2. Manejar Pagos Exitosos
    if (update.message?.successful_payment) {
      const payment = update.message.successful_payment;
      const telegramId = update.message.from.id.toString();
      
      // El payload "invoice_payload" debería contener el userId o similar
      const userId = payment.invoice_payload;

      if (userId) {
        await activateLicense(userId, 'STARS');
        
        // Notificar al usuario
        await sendMessage(telegramId, '✅ *¡Pago exitoso!* Tu licencia de 1 año ha sido activada automáticamente. Reinicia la aplicación para ver los cambios.');
      }
      return NextResponse.json({ ok: true });
    }

    // 3. Manejar Comandos de Administrador
    if (update.message?.text && update.message.from.id.toString() === ADMIN_TELEGRAM_ID) {
      const text = update.message.text;

      // Comando: /activar [telegramId]
      if (text.startsWith('/activar')) {
        const parts = text.split(' ');
        if (parts.length < 2) {
          await sendMessage(ADMIN_TELEGRAM_ID, 'Uso: `/activar [ID_TELEGRAM]`');
          return NextResponse.json({ ok: true });
        }

        const targetTelegramId = parts[1];
        const user = await db.user.findUnique({ where: { telegramId: targetTelegramId } });

        if (!user) {
          await sendMessage(ADMIN_TELEGRAM_ID, `❌ Usuario con ID \`${targetTelegramId}\` no encontrado.`);
        } else {
          await activateLicense(user.id, 'MANUAL');
          await sendMessage(ADMIN_TELEGRAM_ID, `✅ Licencia activada para *${user.username}* por 1 año.`);
          
          // Notificar al usuario activado
          await sendMessage(targetTelegramId, '🎉 *¡Licencia Activada!* El administrador ha aprobado tu solicitud. Tu acceso premium es válido por 1 año.');
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[TELEGRAM WEBHOOK] Error:', error);
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
  }
}

// Función auxiliar para activar la licencia
async function activateLicense(userId: string, type: 'MANUAL' | 'STARS' | 'GIFT') {
  const expiresAt = new Date();
  expiresAt.setFullYear(expiresAt.getFullYear() + 1); // 1 año de duración

  // Intentar encontrar una licencia existente para actualizarla o crear una nueva
  const existingLicense = await db.license.findFirst({
    where: { userId },
  });

  if (existingLicense) {
    await db.license.update({
      where: { id: existingLicense.id },
      data: {
        type,
        isActive: true,
        activatedAt: new Date(),
        expiresAt,
      },
    });
  } else {
    // Generar una clave aleatoria para completar el modelo si es necesario
    const randomKey = Math.random().toString(36).substring(2, 18).toUpperCase();
    await db.license.create({
      data: {
        userId,
        licenseKey: randomKey,
        type,
        isActive: true,
        activatedAt: new Date(),
        expiresAt,
      },
    });
  }

  // Marcar solicitudes pendientes como aprobadas
  await db.licenseRequest.updateMany({
    where: { userId, status: 'PENDING' },
    data: { status: 'APPROVED' },
  });
}

// Función auxiliar para enviar mensajes
async function sendMessage(chatId: string, text: string) {
  await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'Markdown',
    }),
  });
}
