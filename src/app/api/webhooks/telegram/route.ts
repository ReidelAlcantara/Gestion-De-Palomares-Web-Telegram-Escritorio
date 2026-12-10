import { NextRequest, NextResponse } from 'next/server';
import { randomInt, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';
import { checkWebLoginConfirmRateLimit } from '@/lib/rate-limit';
import { acceptedProPricesStars } from '@/lib/pricing';
import {
  claimChargeOnceTx,
  isStarsChargeProcessed,
  type ClaimTxClient,
} from '@/lib/qvapay-license-server';
import {
  escapeTelegramMarkdown,
  sendTelegramApi,
  sendTelegramMessage,
} from '@/lib/telegram-notify';
import {
  formatCup,
  resolveActivationTarget,
  resolveUserNotificationChannel,
  type LicenseRequestWithUser,
} from '@/lib/license-manual';
import {
  codeFromCallbackData,
  codeFromStartPayload,
  consumeTelegramLinkCode,
  upsertTelegramUser,
  WEBLOGIN_CALLBACK_PREFIX,
} from '@/lib/telegram-link-server';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || '';
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || '';

// Precio de la licencia anual en Telegram Stars — fuente única
// (v4.8.0: coincide con /api/license/stars-payment por construcción)
// v4.24.0: la validación de importe usa acceptedProPricesStars()
// (precio vigente 50 ⭐ + legacy 200 ⭐ en la ventana de transición).

export async function POST(request: NextRequest) {
  try {
    // Verificar firma del webhook (FAIL-CLOSED) para prevenir
    // llamadas forjadas. Si TELEGRAM_WEBHOOK_SECRET no está
    // configurada, el endpoint queda bloqueado por completo:
    // un atacante podía enviar successful_payment falsos y
    // obtener licencias premium gratis.
    const signature = request.headers.get('X-Telegram-Bot-Api-Secret-Token');
    // v4.2.0 (auditoría B3): comparación timing-safe (=== filtraba la
    // longitud por prefijo; el resto del código ya usaba safeEqual)
    if (
      !WEBHOOK_SECRET ||
      !signature ||
      signature.length !== WEBHOOK_SECRET.length ||
      !timingSafeEqual(Buffer.from(signature), Buffer.from(WEBHOOK_SECRET))
    ) {
      console.error('[TELEGRAM WEBHOOK] Firma inválida, faltante o secret no configurado');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const update = await request.json();
    // v4.2.0 (auditoría B3): sin volcado completo del update (PII de
    // Telegram en logs) — solo el tipo de update
    console.log('[TELEGRAM WEBHOOK] Update recibido:', Object.keys(update).join(','));

    // 1. Manejar Pagos con Stars (Pre-Checkout)
    if (update.pre_checkout_query) {
      const pcq = update.pre_checkout_query;
      // v4.3.1 (hallazgo #5 del informe — pre-checkout ciego): ANTES
      // respondía ok:true SIEMPRE; el importe solo se validaba tras el
      // pago (successful_payment), así que una factura con importe
      // incorrecto COBRABA al usuario y luego no activaba nada. Ahora
      // se valida el importe ANTES de aprobar el checkout: si no
      // coincide con el precio real, se rechaza y Telegram NO cobra.
      // v4.24.0: el precio baja a 50 ⭐; durante la ventana de
      // transición (30 días) también se aprueba el legacy 200 ⭐ de
      // facturas emitidas por el bot antes del cambio (ver pricing.ts).
      const amountOk =
        pcq.currency === 'XTR' && acceptedProPricesStars().includes(pcq.total_amount);
      await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/answerPreCheckoutQuery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // 2026-11-14 (auditoría S-3): Telegram espera esta respuesta en
        // segundos — sin timeout un hang de la Bot API deja el pago
        // colgado hasta maxDuration
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify({
          pre_checkout_query_id: pcq.id,
          ok: amountOk,
          ...(amountOk ? {} : {
            error_message: 'El importe de esta factura no coincide con el precio vigente de la licencia. Vuelve a generar la compra desde la app.',
          }),
        }),
      });
      if (!amountOk) {
        console.error(`[TELEGRAM WEBHOOK] Pre-checkout rechazado por importe: ${pcq.total_amount} ${pcq.currency} (esperado: ${acceptedProPricesStars().join(' o ')} XTR)`);
      }
      return NextResponse.json({ ok: true });
    }

    // 2. Manejar Pagos Exitosos
    if (update.message?.successful_payment) {
      const payment = update.message.successful_payment;
      const telegramId = update.message.from.id.toString();

      // ============================================
      // Validar el importe del pago contra el precio real
      // (defensa extra: aunque la firma sea válida, un payload
      // manipulado con otro importe no activa la licencia)
      // v4.24.0: precio nuevo 50 ⭐ + legacy 200 ⭐ durante la
      // ventana de transición (mismo criterio del pre-checkout).
      // ============================================
      if (payment.currency !== 'XTR' || !acceptedProPricesStars().includes(payment.total_amount)) {
        console.error(`[TELEGRAM WEBHOOK] Importe de pago inválido: ${payment.total_amount} ${payment.currency} (esperado: ${acceptedProPricesStars().join(' o ')} XTR)`);
        await sendTelegramMessage(telegramId, '❌ El importe del pago no coincide con la licencia anual. Contacta al administrador.');
        return NextResponse.json({ ok: true });
      }

      // ============================================
      // El payload es un JSON: { userId, type }
      // (BUG FIX: antes se usaba el string JSON completo como
      // userId, por lo que la activación de licencias por Stars
      // NUNCA funcionó correctamente)
      // ============================================
      let userId: string | null = null;
      try {
        const payload = JSON.parse(payment.invoice_payload || '{}');
        userId = payload.userId || null;
      } catch {
        // Compatibilidad: payload plano con el userId directo
        userId = payment.invoice_payload || null;
      }

      if (userId) {
        const user = await db.user.findUnique({ where: { id: userId } });
        if (user) {
          // ============================================
          // v4.2.0 (auditoría B3c) + P1-9 (auditoría T-1b):
          // idempotencia de pagos Stars. Telegram REINTENTA los
          // webhooks; el charge id (id de cargo de Stars) es único
          // por pago.
          //
          // ANTES: la clave vivía solo en licenses.notes — un segundo
          // pago Stars (o cualquier activación que sobrescribiera
          // notes) dejaba sin llave al primero y un reintento tardío
          // re-extendía +1 año duplicado.
          //
          // AHORA: doble capa —
          //   1. Lectura rápida isStarsChargeProcessed (rastro en
          //      notes de pagos pre-P1-9 + reclamos de la tabla).
          //   2. Reclamo ATÓMICO en qvapay_charges (patrón F5,
          //      unique constraint decide la carrera). El reclamo es
          //      la autoridad; notes queda como trazabilidad.
          // ============================================
          const chargeId = payment.telegram_payment_charge_id || '';

          if (!chargeId) {
            // Sin charge id no hay idempotencia posible: fail-closed
            // (mejor una activación manual del admin que un año
            // duplicado). Telegram siempre lo envía en un pago real.
            console.error('[TELEGRAM WEBHOOK] Pago sin telegram_payment_charge_id — ignorado');
            await sendTelegramMessage(telegramId, '❌ No se pudo verificar el pago. Contacta al administrador.');
            return NextResponse.json({ ok: true });
          }

          const alreadyProcessed = await isStarsChargeProcessed(chargeId);
          if (alreadyProcessed) {
            // B3 (ítem 7): sin chargeId en el log — idempotencia observable
            // por el evento, sin filtrar el identificador de pago.
            console.log('[TELEGRAM WEBHOOK] Pago ya procesado (reintento)');
            return NextResponse.json({ ok: true });
          }

          // v4.3.14 (P0-2 salvedad, 3ª verificación): claim y grant en la
          // MISMA transacción (dentro de activateLicense), con el reclamo
          // por ON CONFLICT DO NOTHING — la carrera webhook-reentrante NO
          // aborta la transacción: quien pierde el reclamo devuelve la
          // expiración vigente sin extender (dentro de activateLicense)
          // y este flujo responde ok. Cualquier OTRO fallo revierte la
          // transacción completa (claim incluido) y el reintento del
          // webhook podrá otorgar de verdad.
          try {
            // v4.23.0 (F9, contabilidad): total_amount ya validado
            // (== precio vigente XTR, o legacy en transición) queda congelado
            // en el reclamo.
            await activateLicense(userId, 'STARS', chargeId, {
              importe: payment.total_amount,
              moneda: 'STARS',
            });
          } catch (grantError) {
            // B3 (ítem 7): sin chargeId en el log — el evento queda, el
            // identificador de pago no viaja a los logs de Vercel.
            console.error('[TELEGRAM WEBHOOK] Fallo al otorgar la licencia (transacción revertida — reintento podrá otorgar)');
            throw grantError;
          }

          // Notificar al usuario
          await sendTelegramMessage(telegramId, '✅ *¡Pago exitoso!* Tu licencia de 1 año ha sido activada automáticamente. Reinicia la aplicación para ver los cambios.');
        } else {
          console.error('[TELEGRAM WEBHOOK] Usuario del payload no encontrado');
        }
      }
      return NextResponse.json({ ok: true });
    }

    // ============================================
    // 3. v4.5.0: Callbacks de los botones inline del admin
    // (lic:approve:LQ-XXXXX / lic:reject:LQ-XXXXX)
    // ============================================
    if (update.callback_query) {
      const cb = update.callback_query;
      const fromId = cb.from.id.toString();

      // ============================================
      // v4.6.0: «✅ Conceder acceso» — login web/APK con Telegram
      // (weblogin:<code>). CUALQUIER usuario (no solo el admin): es
      // el canal de confirmación del flujo WhatsApp Web.
      // ============================================
      if (String(cb.data || '').startsWith(WEBLOGIN_CALLBACK_PREFIX)) {
        // Cancelar: el usuario ignora la solicitud (el código muere solo
        // a los 10 min; nadie entra sin confirmación). NOTA: 'cancelar'
        // tiene 8 chars — NUNCA colisiona con un código real de 6.
        if (cb.data === 'weblogin:cancelar') {
          await sendTelegramApi('answerCallbackQuery', {
            callback_query_id: cb.id,
            text: 'Solicitud ignorada.',
          });
          if (cb.message?.chat?.id && cb.message.message_id) {
            await sendTelegramApi('editMessageText', {
              chat_id: cb.message.chat.id,
              message_id: cb.message.message_id,
              text: '❌ *Solicitud ignorada.* Nadie entró con ese código.',
              parse_mode: 'Markdown',
            });
          }
          return NextResponse.json({ ok: true });
        }

        const code = codeFromCallbackData(cb.data);

        // Rate limit por usuario de Telegram: 10 intentos / 10 min —
        // la fuerza bruta de códigos por el canal del bot es
        // inaccesible (31^6 combinaciones).
        if (!code || !checkWebLoginConfirmRateLimit(fromId).allowed) {
          await sendTelegramApi('answerCallbackQuery', {
            callback_query_id: cb.id,
            text: 'Código inválido o expirado. Pide uno nuevo en la web.',
            show_alert: true,
          });
          return NextResponse.json({ ok: true });
        }

        // Verificar que el código existe y sigue vivo (antes de crear
        // cuentas): mensaje genérico si no (anti-enumeración).
        const row = code
          ? await db.telegramLinkCode.findUnique({ where: { code } })
          : null;
        if (!row || row.consumedAt || row.expiresAt.getTime() <= Date.now()) {
          await sendTelegramApi('answerCallbackQuery', {
            callback_query_id: cb.id,
            text: 'Código inválido o expirado. Pide uno nuevo en la web.',
            show_alert: true,
          });
          return NextResponse.json({ ok: true });
        }

        // Crear/verificar la cuenta del usuario que confirma (su
        // telegramId viene firmado por Telegram en el update).
        const user = await upsertTelegramUser(cb.from);

        // Canje atómico: solo el primero gana (consumedAt es el
        // candado anti-replay).
        const consumed = await consumeTelegramLinkCode(code, user.id, fromId);
        if (!consumed) {
          await sendTelegramApi('answerCallbackQuery', {
            callback_query_id: cb.id,
            text: 'Este código ya fue usado. Pide uno nuevo en la web.',
            show_alert: true,
          });
          return NextResponse.json({ ok: true });
        }

        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: '✅ Acceso concedido',
        });
        if (cb.message?.chat?.id && cb.message.message_id) {
          await sendTelegramApi('editMessageText', {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            text: '✅ *Acceso concedido*\n\nYa puedes volver al navegador: tu sesión empezará sola en unos segundos.',
            parse_mode: 'Markdown',
          });
        }
        return NextResponse.json({ ok: true });
      }

      // Solo el admin puede usar los botones (viven en su chat privado,
      // pero el check evita que un reenvío/otro chat los dispare)
      if (fromId !== ADMIN_TELEGRAM_ID || !ADMIN_TELEGRAM_ID) {
        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'No autorizado.',
        });
        return NextResponse.json({ ok: true });
      }

      const data = String(cb.data || '');
      const match = data.match(/^lic:(approve|reject):(LQ-[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5})$/);
      if (!match) {
        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: 'Acción no reconocida.',
        });
        return NextResponse.json({ ok: true });
      }

      const [, action, requestCode] = match;
      const target = await resolveActivationTarget(requestCode);

      if (!target || !target.request) {
        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `No encontré la solicitud ${requestCode}.`,
          show_alert: true,
        });
        return NextResponse.json({ ok: true });
      }

      if (target.request.status !== 'PENDING') {
        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `La solicitud ${requestCode} ya fue procesada.`,
          show_alert: true,
        });
        return NextResponse.json({ ok: true });
      }

      const safeUsername = escapeTelegramMarkdown(target.user.username || 'sin nombre');

      if (action === 'approve') {
        try {
          await activateLicense(target.user.id, 'MANUAL');
        } catch (error) {
          console.error('[TELEGRAM WEBHOOK] Error al aprobar por botón:', error);
          await sendTelegramApi('answerCallbackQuery', {
            callback_query_id: cb.id,
            text: 'Error al activar. Intenta con /activar ' + requestCode,
            show_alert: true,
          });
          return NextResponse.json({ ok: true });
        }

        // Avisar al usuario por su canal real (cuenta o contacto)
        const channel = resolveUserNotificationChannel(target.user, target.request);
        if (channel) {
          await sendTelegramMessage(
            channel,
            '🎉 *¡Licencia Activada!* El administrador ha aprobado tu solicitud. Tu acceso premium es válido por 1 año.'
          );
        }

        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `Licencia activada para ${target.user.username}.`,
        });
        // Editar la notificación original para dejarla como historial
        if (cb.message?.chat?.id && cb.message.message_id) {
          await sendTelegramApi('editMessageText', {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            text: `✅ *Solicitud ${requestCode} APROBADA*\n👤 Usuario: *${safeUsername}* — licencia de 1 año activada.`,
            parse_mode: 'Markdown',
          });
        }
      } else {
        await db.licenseRequest.update({
          where: { id: target.request.id },
          data: { status: 'REJECTED' },
        });
        const channel = resolveUserNotificationChannel(target.user, target.request);
        if (channel) {
          await sendTelegramMessage(
            channel,
            '❌ *Solicitud de Licencia Rechazada*\n\nTu solicitud de activación manual fue rechazada. Si tienes preguntas, escribe al administrador.'
          );
        }
        await sendTelegramApi('answerCallbackQuery', {
          callback_query_id: cb.id,
          text: `Solicitud ${requestCode} rechazada.`,
        });
        if (cb.message?.chat?.id && cb.message.message_id) {
          await sendTelegramApi('editMessageText', {
            chat_id: cb.message.chat.id,
            message_id: cb.message.message_id,
            text: `❌ *Solicitud ${requestCode} RECHAZADA*\n👤 Usuario: *${safeUsername}*.`,
            parse_mode: 'Markdown',
          });
        }
      }

      return NextResponse.json({ ok: true });
    }

    // ============================================
    // 4. v4.5.0: Fotos del usuario = captura de pago manual
    // ============================================
    // El flujo manual automatizado: la app registra la solicitud, el
    // bot envía la tarjeta, el usuario paga y envía la captura AQUÍ.
    // Se localiza la solicitud por el canal de contacto (cubre
    // identidades QvaPay/email con users.telegramId null) o por el
    // telegramId histórico de la cuenta, se guarda el file_id y la
    // foto se reenvía al admin con el contexto.
    if (update.message?.photo && !update.message?.successful_payment) {
      const fromId = update.message.from.id.toString();
      const messageId = update.message.message_id;
      // photo[] viene ordenado de menor a mayor tamaño — la última es la original
      const sizes = update.message.photo as { file_id: string; file_size?: number }[];
      const largest = sizes[sizes.length - 1];

      const pendingRequest = (await db.licenseRequest.findFirst({
        where: {
          status: 'PENDING',
          type: 'MANUAL',
          OR: [
            { contactTelegramId: fromId },
            { user: { telegramId: fromId } },
          ],
        },
        orderBy: { createdAt: 'asc' },
        include: { user: { include: { emailAccount: true } } },
      })) as LicenseRequestWithUser | null;

      if (!pendingRequest) {
        await sendTelegramMessage(
          fromId,
          '🤔 No encontré una solicitud de activación manual pendiente para tu cuenta.\n\n' +
          'Para solicitarla: abre la app → Licencia → *Solicitud Directa*, y el bot te enviará aquí los datos de la tarjeta.'
        );
        return NextResponse.json({ ok: true });
      }

      const isFirstProof = !pendingRequest.proofFileId;
      await db.licenseRequest.update({
        where: { id: pendingRequest.id },
        data: {
          proofFileId: largest.file_id,
          proofReceivedAt: new Date(),
        },
      });

      // Confirmar al usuario
      await sendTelegramMessage(
        fromId,
        isFirstProof
          ? '🖼 *Captura recibida.* El administrador la revisará y activará tu licencia en breve. Te avisaré por este chat.'
          : '🖼 *Captura adicional recibida.* El administrador ya tiene tu comprobante; esta foto se añadió a la solicitud.'
      );

      // Reenviar la foto al admin (forwardMessage conserva el
      // remitente original: el dueño verifica de quién viene)
      if (BOT_TOKEN && ADMIN_TELEGRAM_ID) {
        await sendTelegramApi('forwardMessage', {
          chat_id: ADMIN_TELEGRAM_ID,
          from_chat_id: fromId,
          message_id: messageId,
        });

        const safeUsername = escapeTelegramMarkdown(pendingRequest.user.username || 'sin nombre');
        const safeCode = escapeTelegramMarkdown(pendingRequest.requestCode || '—');
        const priceLine = pendingRequest.priceCup
          ? `${formatCup(pendingRequest.priceCup)} CUP`
          : 'precio no fijado';
        await sendTelegramMessage(
          ADMIN_TELEGRAM_ID,
          `${isFirstProof ? '🖼 *Comprobante de pago recibido*' : '🖼 *Comprobante adicional*'} — solicitud \`${safeCode}\`\n\n` +
          `👤 *Usuario:* ${safeUsername}\n` +
          `💰 *Importe pactado:* ${priceLine}\n\n` +
          `Revisa la captura y aprueba con \`/activar ${safeCode}\` si es correcta.`,
          {
            // Botones solo si la solicitud tiene código (las legadas
            // pre-v4.5.0 no lo tienen — el comando textual siempre funciona)
            replyMarkup: pendingRequest.requestCode
              ? {
                  inline_keyboard: [[
                    { text: '✅ Aprobar', callback_data: `lic:approve:${pendingRequest.requestCode}` },
                    { text: '❌ Rechazar', callback_data: `lic:reject:${pendingRequest.requestCode}` },
                  ]],
                }
              : undefined,
          }
        );
      }

      return NextResponse.json({ ok: true });
    }

    // ============================================
    // 4.5 v4.6.0: /start — entrada al bot (cualquier usuario)
    // ============================================
    // Dos variantes:
    //   a) /start web-AB3D7K → login web/APK (flujo WhatsApp Web):
    //      el navegador mostró el código, el usuario llegó aquí por
    //      el enlace profundo t.me/<bot>?start=web-<code> y confirma
    //      con el botón «✅ Conceder acceso» (callback weblogin:).
    //   b) /start a secas → bienvenida con el botón que abre la
    //      mini-app (el menú del bot ya la abre; esto cubre al que
    //      teclea /start a mano).
    if (update.message?.text?.startsWith('/start')) {
      const fromId = update.message.from.id.toString();
      const payload = update.message.text.trim().split(/\s+/)[1];
      const code = codeFromStartPayload(payload);

      if (code) {
        // Login web: validar el código y ofrecer el botón de confirmación
        const row = await db.telegramLinkCode.findUnique({ where: { code } });
        if (!row || row.consumedAt || row.expiresAt.getTime() <= Date.now()) {
          await sendTelegramMessage(
            fromId,
            '⌛ *Código inválido o expirado.*\n\nVuelve al navegador y pulsa «Reenviar código» para generar uno nuevo.'
          );
          return NextResponse.json({ ok: true });
        }

        const safeCode = escapeTelegramMarkdown(code);
        await sendTelegramMessage(
          fromId,
          '🌐 *Solicitud de acceso web*\n\n' +
          `Alguien está entrando a PalomaGest con el código \`${safeCode}\`.\n\n` +
          'Si fuiste tú, confirma para abrir tu sesión en ese dispositivo. ' +
          'Si no reconoces la solicitud, ignora este mensaje (nadie entra sin tu confirmación).',
          {
            replyMarkup: {
              inline_keyboard: [[
                { text: '✅ Conceder acceso', callback_data: `weblogin:${code}` },
                { text: 'Cancelar', callback_data: 'weblogin:cancelar' },
              ]],
            },
          }
        );
        return NextResponse.json({ ok: true });
      }

      // Bienvenida general: el botón web_app abre la mini-app (la URL
      // ya está vinculada al bot por BotFather). Fallback: mensaje
      // sin botón si no hay APP_URL configurada.
      const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://gestiondepalomares.cu';
      await sendTelegramMessage(
        fromId,
        '👋 *Bienvenido a PalomaGest*\n\n' +
        'La forma más completa de gestionar tu palomar: palomas, reproducción, tratamientos, capturas, estadísticas y más.\n\n' +
        'Pulsa el botón para entrar:',
        {
          replyMarkup: {
            inline_keyboard: [[
              { text: '🚀 Abrir PalomaGest', web_app: { url: appUrl } },
            ]],
          },
        }
      );
      return NextResponse.json({ ok: true });
    }

    // ============================================
    // 4.6 V5 Fase G (P5-1): COPILOTO EN EL BOT — texto libre que no es
    // comando ni admin va al asistente. El plan exige «disponible en el
    // bot de Telegram y dentro de la app»: misma cuota diaria y misma
    // auditoría sin PII (source BOT), respuestas idénticas al chat de
    // la app (motor determinista compartido).
    // ============================================
    if (
      update.message?.text &&
      !update.message.text.startsWith('/') &&
      update.message.from.id.toString() !== ADMIN_TELEGRAM_ID
    ) {
      await handleCopilotInBot(update.message.from.id.toString(), update.message.text);
      return NextResponse.json({ ok: true });
    }

    // 5. Manejar Comandos de Administrador
    if (update.message?.text && update.message.from.id.toString() === ADMIN_TELEGRAM_ID) {
      const text = update.message.text;
      const parts = text.trim().split(/\s+/);

      // Comando: /activar [código LQ-XXXXX | telegramId | userId]
      // v4.5.0: ya NO depende del telegramId — acepta el código corto
      // de la solicitud (cubre identidades QvaPay/email cuyo
      // telegramId es null) y mantiene compatibilidad histórica.
      if (text.startsWith('/activar')) {
        if (parts.length < 2) {
          await sendTelegramMessage(
            ADMIN_TELEGRAM_ID,
            'Uso: `/activar [código]` — p. ej. `/activar LQ-7K3M9`\n' +
            'También acepta el ID de Telegram histórico o el userId.\n' +
            'Solicitudes pendientes: `/solicitudes`'
          );
          return NextResponse.json({ ok: true });
        }

        const target = await resolveActivationTarget(parts[1]);

        if (!target) {
          const safeArg = escapeTelegramMarkdown(parts[1]);
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `❌ No encontré usuario ni solicitud con \`${safeArg}\`.`);
        } else {
          await activateLicense(target.user.id, 'MANUAL');
          // T-1(a): username es dato del usuario — sin escape, un
          // nombre con _ o * rompe el Markdown y el mensaje no se entrega.
          const safeUsername = escapeTelegramMarkdown(target.user.username || 'sin nombre');
          const codeLine = target.request?.requestCode
            ? ` (solicitud \`${escapeTelegramMarkdown(target.request.requestCode)}\`)`
            : '';
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `✅ Licencia activada para *${safeUsername}*${codeLine} por 1 año.`);

          // Notificar al usuario activado por su canal real
          const channel = resolveUserNotificationChannel(target.user, target.request);
          if (channel) {
            await sendTelegramMessage(channel, '🎉 *¡Licencia Activada!* El administrador ha aprobado tu solicitud. Tu acceso premium es válido por 1 año.');
          } else {
            console.warn('[TELEGRAM WEBHOOK] Usuario activado sin canal de Telegram para avisar');
          }
        }
      }

      // Comando: /rechazar [código] — v4.5.0
      else if (text.startsWith('/rechazar')) {
        if (parts.length < 2) {
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, 'Uso: `/rechazar [código]` — p. ej. `/rechazar LQ-7K3M9`');
          return NextResponse.json({ ok: true });
        }

        const target = await resolveActivationTarget(parts[1]);
        if (!target || !target.request) {
          const safeArg = escapeTelegramMarkdown(parts[1]);
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `❌ No encontré una solicitud con \`${safeArg}\`.`);
        } else if (target.request.status !== 'PENDING') {
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `ℹ️ La solicitud ya fue procesada (${target.request.status}).`);
        } else {
          await db.licenseRequest.update({
            where: { id: target.request.id },
            data: { status: 'REJECTED' },
          });
          const safeUsername = escapeTelegramMarkdown(target.user.username || 'sin nombre');
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `❌ Solicitud de *${safeUsername}* rechazada.`);

          const channel = resolveUserNotificationChannel(target.user, target.request);
          if (channel) {
            await sendTelegramMessage(channel, '❌ *Solicitud de Licencia Rechazada*\n\nTu solicitud de activación manual fue rechazada. Si tienes preguntas, escribe al administrador.');
          }
        }
      }

      // Comando: /solicitudes — listado de manuales pendientes (v4.5.0)
      else if (text.startsWith('/solicitudes')) {
        const pending = (await db.licenseRequest.findMany({
          where: { status: 'PENDING', type: 'MANUAL' },
          orderBy: { createdAt: 'asc' },
          include: { user: true },
          take: 15,
        })) as LicenseRequestWithUser[];

        if (pending.length === 0) {
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, '📭 No hay solicitudes manuales pendientes.');
        } else {
          const lines = pending.map((r) => {
            const safeUsername = escapeTelegramMarkdown(r.user.username || 'sin nombre');
            // v4.5.1: las solicitudes legadas (pre-v4.5.0) no tienen código
            // LQ — se muestra el userId para poder aprobarlas con
            // /activar <userId> (tap-to-copy en Telegram). Sin esto, el
            // caso "Telegram ID: null" quedaba atrapado sin salida.
            const code = r.requestCode
              ? `\`${escapeTelegramMarkdown(r.requestCode)}\``
              : `legada · \`/activar ${escapeTelegramMarkdown(r.user.id)}\``;
            const proof = r.proofFileId ? '🖼' : '⏳';
            const price = r.priceCup ? ` · ${formatCup(r.priceCup)} CUP` : '';
            const age = r.createdAt ? Math.max(0, Math.floor((Date.now() - new Date(r.createdAt).getTime()) / 3600000)) : 0;
            return `${proof} ${code} — *${safeUsername}*${price} · hace ${age < 24 ? `${age} h` : `${Math.floor(age / 24)} d`}`;
          });
          await sendTelegramMessage(
            ADMIN_TELEGRAM_ID,
            `📋 *Solicitudes manuales pendientes (${pending.length})*\n\n` +
            lines.join('\n') +
            `\n\n_(⏳ sin captura · 🖼 con comprobante · las legadas se aprueban por userId)_`
          );
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[TELEGRAM WEBHOOK] Error:', error);
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
  }
}

// ============================================
// V5 Fase G (P5-1): COPILOTO EN EL BOT — maneja el texto libre del
// usuario: detecta la intención, responde con los datos reales de su
// cuenta y registra la consulta con source BOT (misma cuota diaria
// que la app — 30/día, plan §7.3). SIN PII: la pregunta nunca se
// persiste (auditoría copilot_queries con intención + latencia).
// ============================================
async function handleCopilotInBot(telegramId: string, question: string) {
  try {
    // Identidad del usuario por su telegramId firmado por Telegram
    const user = await db.user.findUnique({ where: { telegramId } });
    if (!user) {
      await sendTelegramMessage(
        telegramId,
        '🤖 El copiloto necesita una cuenta: entra a la mini-app y regístrate primero.'
      );
      return;
    }

    // Función Pro (plan §7.3) — misma puerta que la app
    const { userHasActivePremium } = await import('@/lib/license-guard');
    if (!(await userHasActivePremium(user.id))) {
      await sendTelegramMessage(
        telegramId,
        '✨ *El copiloto es una función del plan Pro.*\n\n' +
        'Actívalo (1 USD/año) y podré responder sobre tu palomar, tu cría, ' +
        'la salud y las finanzas — aquí mismo en el bot.'
      );
      return;
    }

    // Cuota diaria compartida (APP + BOT cuentan igual)
    const { checkCopilotQuota, recordCopilotQuery } = await import('@/lib/copilot-quota');
    const quota = await checkCopilotQuota(user.id);
    if (!quota.allowed) {
      await sendTelegramMessage(
        telegramId,
        `⏳ Has agotado las consultas de hoy (${quota.used}). El límite se reinicia a medianoche (UTC).`
      );
      return;
    }

    // Motor determinista compartido con la app
    const { detectIntent, validateQuestion } = await import('@/lib/copilot-engine');
    const validation = validateQuestion(question);
    if (!validation.ok) {
      await sendTelegramMessage(telegramId, `🤖 ${validation.message}`);
      return;
    }

    const startedAt = Date.now();
    const intent = detectIntent(question);
    const { answerForIntent } = await import('@/lib/copilot-aggregate');
    const answer = await answerForIntent(intent, user.id, user.loftName);
    const latencyMs = Date.now() - startedAt;

    await recordCopilotQuery(user.id, intent, {
      source: 'BOT',
      recordsUsed: answer.recordsUsed,
      latencyMs,
    });

    // Respuesta del bot (Markdown legacy — se escapan los datos)
    const safeAnswer = answer.text.split('\n').map(escapeTelegramMarkdown).join('\n');
    await sendTelegramMessage(telegramId, safeAnswer);
  } catch (error) {
    console.error('[TELEGRAM WEBHOOK] Copiloto falló:', error);
    await sendTelegramMessage(
      telegramId,
      '🤖 El copiloto no pudo responder ahora — reintenta en unos minutos.'
    );
  }
}

// Función auxiliar para activar la licencia.
// v4.2.0: `chargeId` (idempotencia de pagos Stars) queda registrado en
// `notes` — un reintento del webhook con el mismo cargo no re-extiende.
// P1-9: notes es ahora solo TRAZABILIDAD legible; la autoridad de la
// idempotencia es el reclamo atómico en qvapay_charges (ver arriba).
// v4.3.13 (P0-2, verificación externa 2026-11-24): cuando hay chargeId
// (pagos Stars), el reclamo y el grant van en la MISMA $transaction —
// antes el claim vivía fuera y la compensación (delete) podía fallar,
// dejando el pago cobrado sin licencia para siempre. Ahora si el grant
// revierte, el claim revierte con él. MANUAL/GIFT (sin cargo) no
// necesitan reclamo: solo grant.
async function activateLicense(
  userId: string,
  type: 'MANUAL' | 'STARS' | 'GIFT',
  chargeId?: string,
  // v4.23.0 (F9, contabilidad): importe validado del canal Stars que
  // queda congelado en el reclamo; MANUAL/GIFT no generan cargo.
  { importe, moneda }: { importe?: number; moneda?: 'STARS' } = {}
) {
  // 2026-11-14 (auditoría S-9): HERENCIA DE EXTENSIÓN — mismo criterio
  // que activateQvaPayLicense: si el usuario ya tenía licencia vigente,
  // el año NUEVO se suma desde el vencimiento ACTUAL (antes se pisaba
  // expiresAt desde hoy y un pago con meses restantes los perdía).
  const now = new Date();
  const claimKey = chargeId ? `stars:${chargeId}` : null;

  await db.$transaction(async (tx) => {
    // Reclamo DENTRO de la transacción (solo pagos con cargo idempotente).
    // v4.3.14 (P0-2 salvedad, 3ª verificación): ON CONFLICT DO NOTHING
    // vía $executeRaw — el INSERT normal, al chocar con el unique,
    // ABORTA la transacción de PostgreSQL y la licencia quedaba sin
    // otorgar en la carrera webhook-reentrante. Con DO NOTHING: si el
    // cargo ya fue reclamado (0 filas), se salta el grant y se devuelve
    // la expiración vigente SIN extender (misma semántica del
    // pre-chequeo isStarsChargeProcessed, pero sin ventana de carrera).
    // v4.3.19 (P0-2, 5ª verificación): el SQL inline duplicado usaba
    // columnas snake_case inexistentes y omitía "id" — el claim nunca
    // persistía (pago cobrado, licencia sin entregar). Ahora usa el
    // MISMO claimChargeOnceTx de qvapay-license-server (única fuente
    // del SQL, corregido y cubierto por qvapay-claim-sql.test.ts).
    if (claimKey) {
      const inserted = await claimChargeOnceTx(
        tx as unknown as ClaimTxClient,
        claimKey,
        userId,
        { importe, moneda }
      );
      if (!inserted) {
        // Ya reclamado: no extender (la carrera la ganó otro delivery
        // del webhook o la consulta de estado). Devuelve sin tocar.
        const current = await tx.license.findFirst({
          where: { userId },
          orderBy: { expiresAt: 'desc' },
          select: { expiresAt: true },
        });
        return current?.expiresAt ?? null;
      }
    }

    const existingLicense = await tx.license.findFirst({
      where: { userId },
      orderBy: { expiresAt: 'desc' }, // v4.3.1: licencia más vigente
    });

    if (existingLicense) {
      const base = existingLicense.expiresAt > now ? existingLicense.expiresAt : now;
      const expiresAt = new Date(base);
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);
      await tx.license.update({
        where: { id: existingLicense.id },
        data: {
          type,
          isActive: true,
          activatedAt: now,
          expiresAt,
          ...(chargeId ? { notes: `stars_charge:${chargeId}` } : {}),
        },
      });
    } else {
      const expiresAt = new Date(now);
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);
      // v4.2.0 (auditoría B3d): clave generada con PRNG criptográfico
      // (antes Math.random() — predecible en teoría). Formato XXXX-XXXX-XXXX.
      const randomKey = Array.from({ length: 16 }, () =>
        randomInt(0, 32).toString(32).padStart(1, '0')
      ).join('').slice(0, 16).replace(/(.{4})(?=.)/g, '$1-').toUpperCase();
      await tx.license.create({
        data: {
          userId,
          licenseKey: randomKey,
          type,
          isActive: true,
          activatedAt: new Date(),
          expiresAt,
          ...(chargeId ? { notes: `stars_charge:${chargeId}` } : {}),
        },
      });
    }

    // Marcar solicitudes pendientes como aprobadas
    await tx.licenseRequest.updateMany({
      where: { userId, status: 'PENDING' },
      data: { status: 'APPROVED' },
    });
  });

  // P0-C3: licencia activa → invalidar la caché del guard de escrituras
  invalidateLicenseGuardCache(userId);
}
