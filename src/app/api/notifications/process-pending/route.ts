// ============================================
// API: PROCESAR NOTIFICACIONES PENDIENTES - PalomaGest
// GET /api/notifications/process-pending
// 
// Endpoint para cron job de Vercel. Se ejecuta cada 15 minutos.
// Busca notificaciones pendientes cuya scheduledAt <= ahora,
// las envía vía Telegram Bot API y marca como enviadas.
// 
// Headers requeridos: Authorization: Bearer <CRON_SECRET>
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

// ============================================
// Token del bot y secret de cron
// ============================================
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const CRON_SECRET = process.env.CRON_SECRET || '';

// ============================================
// GET - Procesar notificaciones pendientes (protegido por secret)
// ============================================
export async function GET(request: NextRequest) {
  // Verificar autorización (FAIL-CLOSED):
  // Si CRON_SECRET no está configurada, el endpoint queda bloqueado.
  // Vercel Cron Jobs envía automáticamente el header
  // `Authorization: Bearer $CRON_SECRET` cuando la variable existe.
  const authHeader = request.headers.get('Authorization');
  const expectedAuth = `Bearer ${CRON_SECRET}`;
  
  if (!CRON_SECRET || authHeader !== expectedAuth) {
    return NextResponse.json(
      { error: 'No autorizado' },
      { status: 401 }
    );
  }

  try {
    const now = new Date();
    
    // Buscar notificaciones pendientes que deben enviarse ahora
    const pendingNotifications = await db.notification.findMany({
      where: {
        status: 'PENDING',
        scheduledAt: {
          lte: now,
        },
      },
      include: {
        user: true,
      },
    });

    const results = {
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0, // v4.2.0: cuentas sin canal de Telegram (email/Google)
    };

    // v4.2.0 (auditoría M8): las cuentas creadas por email/Google llevan
    // un telegramId SINTÉTICO ("email-…"/"google-…") — Telegram siempre
    // rechaza el envío y la notificación quedaba FAILED para siempre.
    // Para ellas la entrega ES el feed in-app: se marcan SENT (procesada,
    // visible en el feed) sin intentar el canal externo.
    //
    // v5.0 (plan QvaPay §6): las cuentas creadas vía mini-app QvaPay
    // tienen telegramId NULL — tampoco tienen canal Telegram y reciben
    // la misma entrega in-app que las sintéticas.
    const hasTelegramChannel = (id: unknown): id is string =>
      typeof id === 'string' &&
      !id.startsWith('email-') &&
      !id.startsWith('google-');

    for (const notification of pendingNotifications) {
      if (!hasTelegramChannel(notification.user?.telegramId)) {
        await db.notification.update({
          where: { id: notification.id },
          data: { status: 'SENT', sentAt: new Date() },
        });
        results.processed++;
        results.skipped++;
        continue;
      }

      results.processed++;

      try {
        // Enviar notificación via Telegram Bot API
        const success = await sendTelegramNotification(
          notification.user.telegramId,
          notification.title,
          notification.body,
          notification.actionUrl
        );

        if (success) {
          // Marcar como enviada
          await db.notification.update({
            where: { id: notification.id },
            data: {
              status: 'SENT',
              sentAt: new Date(),
            },
          });
          results.sent++;
        } else {
          // Marcar como fallida
          await db.notification.update({
            where: { id: notification.id },
            data: {
              status: 'FAILED',
            },
          });
          results.failed++;
        }
      } catch (error) {
        console.error(`Error procesando notificación ${notification.id}:`, error);
        await db.notification.update({
          where: { id: notification.id },
          data: {
            status: 'FAILED',
          },
        });
        results.failed++;
      }
    }

    return NextResponse.json({
      success: true,
      message: `Procesadas ${results.processed} notificaciones`,
      results,
      timestamp: now.toISOString(),
    });

  } catch (error) {
    console.error('Error procesando notificaciones:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ============================================
// Función para enviar mensaje via Telegram Bot
// ============================================
async function sendTelegramNotification(
  telegramId: string,
  title: string,
  body: string,
  actionUrl?: string | null
): Promise<boolean> {
  try {
    const messageText = `🔔 *${title}*\n\n${body}`;
    
    // Construir keyboard inline si hay URL de acción
    const replyMarkup = actionUrl
      ? {
          inline_keyboard: [
            [
              {
                text: 'Ver en app',
                url: actionUrl,
              },
            ],
          ],
        }
      : undefined;

    const response = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: telegramId,
          text: messageText,
          parse_mode: 'Markdown',
          reply_markup: replyMarkup,
        }),
      }
    );

    const data = await response.json();
    return data.ok === true;

  } catch (error) {
    console.error('Error enviando notificación Telegram:', error);
    return false;
  }
}
