// ============================================
// API: PROCESAR NOTIFICACIONES PENDIENTES - PalomaGest
// GET /api/notifications/process-pending
//
// Endpoint para cron job de Vercel. Se ejecuta cada 15 minutos.
// Busca notificaciones pendientes cuya scheduledAt <= ahora,
// las envía vía Telegram Bot API y marca como enviadas.
//
// Headers requeridos: Authorization: Bearer <CRON_SECRET>
//
// P1-16 (I-4, auditoría 2026-11-10): antes el findMany era SIN
// límite — una acumulación grande (p. ej. tras un fallo prolongado
// del bot) procesaba todo en un solo request y agotaba el
// maxDuration (30 s), muriendo a mitad sin haber terminado. Ahora:
//   - LOTES de 100 con re-consulta (las procesadas salen del filtro
//     status=PENDING — no hace falta cursor)
//   - PRESUPUESTO DE TIEMPO: corta con margen y responde resumen;
//     las que quedaron se procesan en el siguiente ciclo (15 min)
// ============================================

import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId, isAdminUser } from "@/lib/auth";
import {
  escapeTelegramMarkdown,
  sendTelegramMessage,
} from "@/lib/telegram-notify";

// ============================================
// Secret de cron (el token del bot lo lee el helper compartido)
// ============================================
const CRON_SECRET = process.env.CRON_SECRET || "";

// ============================================
// GET - Procesar notificaciones pendientes
// Protegido por: Bearer <CRON_SECRET> (cron) O usuario admin (JWT/
// initData). v4.3.3 (P1-20 del informe): el botón "Forzar Sync de
// Notificaciones" del Panel Admin llama a este endpoint con la sesión
// del admin — antes el botón solo procesaba la cola offline local y
// NUNCA disparaba el envío real de notificaciones.
// ============================================
export async function GET(request: NextRequest) {
  // Verificar autorización (FAIL-CLOSED):
  // 1) Cron: Authorization: Bearer $CRON_SECRET (Vercel Cron lo envía
  //    automáticamente cuando la variable existe)
  // 2) Admin: sesión válida con rol de administrador
  const authHeader = request.headers.get("Authorization");
  const expectedAuth = `Bearer ${CRON_SECRET}`;
  const isCron = !!CRON_SECRET && authHeader === expectedAuth;

  let isAdmin = false;
  if (!isCron) {
    try {
      const uid = await extractUserId(request);
      isAdmin = !!uid && (await isAdminUser(uid));
    } catch {
      isAdmin = false;
    }
  }

  if (!isCron && !isAdmin) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  try {
    const now = new Date();

    const results = {
      processed: 0,
      sent: 0,
      failed: 0,
      skipped: 0, // v4.2.0: cuentas sin canal de Telegram (email/Google)
      stoppedEarly: false, // P1-16: presupuesto de tiempo agotado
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
      typeof id === "string" &&
      !id.startsWith("email-") &&
      !id.startsWith("google-");

    // P1-16: presupuesto de tiempo con margen sobre el maxDuration
    // (30 s en vercel.json) — el resto queda PENDING y lo toma el
    // siguiente ciclo del cron (15 min)
    const TIME_BUDGET_MS = 22_000;
    const startedAt = Date.now();

    // P1-16: lotes con take (antes: findMany sin límite). Las
    // procesadas cambian de status y salen solas del filtro; por eso
    // no hace falta cursor — solo re-consultar el siguiente lote.
    for (;;) {
      const pendingNotifications = await db.notification.findMany({
        where: {
          status: "PENDING",
          scheduledAt: {
            lte: now,
          },
        },
        take: 100,
        include: {
          user: true,
        },
      });
      if (pendingNotifications.length === 0) break;

      for (const notification of pendingNotifications) {
        if (!hasTelegramChannel(notification.user?.telegramId)) {
          await db.notification.update({
            where: { id: notification.id },
            data: { status: "SENT", sentAt: new Date() },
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
            notification.actionUrl,
          );

          if (success) {
            // Marcar como enviada
            await db.notification.update({
              where: { id: notification.id },
              data: {
                status: "SENT",
                sentAt: new Date(),
              },
            });
            results.sent++;
          } else {
            // Marcar como fallida
            await db.notification.update({
              where: { id: notification.id },
              data: {
                status: "FAILED",
              },
            });
            results.failed++;
          }
        } catch (error) {
          console.error(
            `Error procesando notificación ${notification.id}:`,
            error,
          );
          await db.notification.update({
            where: { id: notification.id },
            data: {
              status: "FAILED",
            },
          });
          results.failed++;
        }
      }

      // P1-16: cortar con margen antes del maxDuration
      if (Date.now() - startedAt > TIME_BUDGET_MS) {
        results.stoppedEarly = true;
        break;
      }
    }

    return NextResponse.json({
      success: true,
      message: `Procesadas ${results.processed} notificaciones${
        results.stoppedEarly
          ? " (lote parcial — el resto en el siguiente ciclo)"
          : ""
      }`,
      results,
      timestamp: now.toISOString(),
    });
  } catch (error) {
    console.error("Error procesando notificaciones:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}

// ============================================
// Función para enviar mensaje via Telegram Bot
// ============================================
// P1-9 (T-1a): título y cuerpo llevan datos del usuario (nombres de
// palomas, bandas…) — se escapan antes del parse_mode Markdown y el
// envío usa el helper compartido (comprueba res.ok y registra fallos).
async function sendTelegramNotification(
  telegramId: string,
  title: string,
  body: string,
  actionUrl?: string | null,
): Promise<boolean> {
  const messageText = `🔔 *${escapeTelegramMarkdown(title)}*\n\n${escapeTelegramMarkdown(body)}`;

  // Construir keyboard inline si hay URL de acción
  const replyMarkup = actionUrl
    ? {
        inline_keyboard: [
          [
            {
              text: "Ver en app",
              url: actionUrl,
            },
          ],
        ],
      }
    : undefined;

  return sendTelegramMessage(telegramId, messageText, { replyMarkup });
}
