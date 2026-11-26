import { NextRequest, NextResponse } from 'next/server';
import { randomInt, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';
import {
  claimChargeOnceTx,
  isStarsChargeProcessed,
  type ClaimTxClient,
} from '@/lib/qvapay-license-server';
import {
  escapeTelegramMarkdown,
  sendTelegramMessage,
} from '@/lib/telegram-notify';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || '';
const WEBHOOK_SECRET = process.env.TELEGRAM_WEBHOOK_SECRET || '';

// Precio de la licencia anual en Telegram Stars (debe coincidir
// con STARS_PRICE en /api/license/stars-payment)
const STARS_PRICE = 500;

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
      const amountOk =
        pcq.currency === 'XTR' && pcq.total_amount === STARS_PRICE;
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
        console.error(`[TELEGRAM WEBHOOK] Pre-checkout rechazado por importe: ${pcq.total_amount} ${pcq.currency} (esperado: ${STARS_PRICE} XTR)`);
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
      // ============================================
      if (payment.total_amount !== STARS_PRICE || payment.currency !== 'XTR') {
        console.error(`[TELEGRAM WEBHOOK] Importe de pago inválido: ${payment.total_amount} ${payment.currency} (esperado: ${STARS_PRICE} XTR)`);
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
            console.log('[TELEGRAM WEBHOOK] Pago ya procesado (reintento):', chargeId);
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
            await activateLicense(userId, 'STARS', chargeId);
          } catch (grantError) {
            console.error('[TELEGRAM WEBHOOK] Fallo al otorgar la licencia (transacción revertida — reintento podrá otorgar):', chargeId);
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

    // 3. Manejar Comandos de Administrador
    if (update.message?.text && update.message.from.id.toString() === ADMIN_TELEGRAM_ID) {
      const text = update.message.text;

      // Comando: /activar [telegramId]
      if (text.startsWith('/activar')) {
        const parts = text.split(' ');
        if (parts.length < 2) {
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, 'Uso: `/activar [ID_TELEGRAM]`');
          return NextResponse.json({ ok: true });
        }

        const targetTelegramId = parts[1];
        const user = await db.user.findUnique({ where: { telegramId: targetTelegramId } });

        if (!user) {
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `❌ Usuario con ID \`${targetTelegramId}\` no encontrado.`);
        } else {
          await activateLicense(user.id, 'MANUAL');
          // T-1(a): username es dato del usuario — sin escape, un
          // nombre con _ o * rompe el Markdown y el mensaje no se entrega.
          const safeUsername = escapeTelegramMarkdown(user.username || 'sin nombre');
          await sendTelegramMessage(ADMIN_TELEGRAM_ID, `✅ Licencia activada para *${safeUsername}* por 1 año.`);

          // Notificar al usuario activado
          await sendTelegramMessage(targetTelegramId, '🎉 *¡Licencia Activada!* El administrador ha aprobado tu solicitud. Tu acceso premium es válido por 1 año.');
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[TELEGRAM WEBHOOK] Error:', error);
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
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
async function activateLicense(userId: string, type: 'MANUAL' | 'STARS' | 'GIFT', chargeId?: string) {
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
        userId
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
