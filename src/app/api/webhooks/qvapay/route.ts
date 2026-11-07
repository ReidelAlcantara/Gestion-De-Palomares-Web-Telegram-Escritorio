// ============================================
// API: /api/webhooks/qvapay - Webhook de pagos QvaPay (Fase 1)
// ============================================
// POST - Recibe las notificaciones de pago de las facturas creadas
//        por /v2/create_invoice (mini-app QvaPay, Fase 4).
//
// Directrices oficiales (qvapay.com/docs/miniapps/payments):
//  - Firma obligatoria: x-qvapay-signature "sha256=<hex>" =
//    HMAC-SHA256 del cuerpo CRUDO con el app-secret (se valida contra
//    el string recibido, NUNCA re-serializado).
//  - x-qvapay-timestamp: unix segundos, ventana anti-replay de 5 min.
//  - Responder 2xx RÁPIDO (QvaPay reintenta a los 5 y 30 s).
//  - IDEMPOTENTE: el mismo pago puede llegar varias veces; la clave
//    es transaction_uuid (patrón stars_charge:<id> → qvapay_charge:<id>).
//  - El producto (licencia) SOLO se entrega aquí, nunca por frontend.
//
// FAIL-CLOSED: sin QVAPAY_APP_SECRET configurado, el endpoint
// responde 401 siempre (un atacante no puede forjar pagos).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { db } from '@/lib/db';
import {
  isValidQvaPayWebhook,
  PRO_LICENSE_PRICE_QUSD,
  PRO_LICENSE_DAYS,
} from '@/lib/qvapay';

export async function POST(request: NextRequest) {
  try {
    // ── 1. Firma del webhook sobre el CUERPO CRUDO ──
    // (request.text() preserva el cuerpo exacto que QvaPay firmó;
    //  request.json() re-serializaría y rompería el HMAC)
    const rawBody = await request.text();
    const signature = request.headers.get('x-qvapay-signature');
    const timestamp = request.headers.get('x-qvapay-timestamp');

    if (!isValidQvaPayWebhook(rawBody, signature, timestamp)) {
      console.error('[QVAPAY WEBHOOK] Firma inválida, faltante o secret no configurado');
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // ── 2. Parseo del evento ──
    // Body documentado: { transaction_uuid, remote_id, status, amount,
    //                     signed, created_at, updated_at }
    let event: {
      transaction_uuid?: string;
      remote_id?: string;
      status?: string;
      amount?: string | number;
    };
    try {
      event = JSON.parse(rawBody);
    } catch {
      // Firma válida pero cuerpo corrupto: 2xx para que QvaPay no
      // reintente indefinidamente; el error queda en el log
      console.error('[QVAPAY WEBHOOK] Cuerpo no-JSON con firma válida');
      return NextResponse.json({ ok: true });
    }

    const transactionUuid = event.transaction_uuid || '';
    const remoteId = event.remote_id || '';
    const status = (event.status || '').toLowerCase();

    // Solo los pagos confirmados activan la licencia. Otros estados
    // (FAILED / USER_CANCELLED / NETWORK / pending) se asumen (2xx).
    if (status !== 'paid') {
      console.log('[QVAPAY WEBHOOK] Evento ignorado (status):', status);
      return NextResponse.json({ ok: true });
    }

    if (!transactionUuid || !remoteId) {
      console.error('[QVAPAY WEBHOOK] Evento paid sin transaction_uuid/remote_id');
      return NextResponse.json({ ok: true });
    }

    // ── 3. Validación del importe contra el precio real ──
    // (defensa extra: un payload manipulado con otro importe —o una
    //  factura de otra App reenviada con firma válida— no activa)
    const amount = Number(event.amount);
    if (!Number.isFinite(amount) || Math.abs(amount - PRO_LICENSE_PRICE_QUSD) > 0.001) {
      console.error(
        `[QVAPAY WEBHOOK] Importe inválido: ${event.amount} (esperado: ${PRO_LICENSE_PRICE_QUSD} qUSD)`
      );
      return NextResponse.json({ ok: true });
    }

    // ── 4. Usuario destino (remote_id = userId de la factura) ──
    const user = await db.user.findUnique({ where: { id: remoteId } });
    if (!user) {
      console.error('[QVAPAY WEBHOOK] Usuario del remote_id no encontrado');
      return NextResponse.json({ ok: true });
    }

    // ── 5. Idempotencia global por transaction_uuid ──
    // (el uuid de transacción es único en QvaPay: buscar por notes a
    //  nivel global impide la doble activación incluso si el mismo
    //  cargo llegara referenciado desde otra cuenta)
    const alreadyProcessed = await db.license.findFirst({
      where: { notes: `qvapay_charge:${transactionUuid}` },
      select: { id: true },
    });
    if (alreadyProcessed) {
      console.log('[QVAPAY WEBHOOK] Pago ya procesado (reintento):', transactionUuid);
      return NextResponse.json({ ok: true });
    }

    // ── 6. Activación de la licencia Pro (1 año) ──
    await activateQvaPayLicense(user.id, transactionUuid);

    console.log('[QVAPAY WEBHOOK] Licencia activada para', user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[QVAPAY WEBHOOK] Error:', error);
    // 500: QvaPay reintenta a los 5 y 30 s (p.ej. cuelgue puntual de BD)
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
  }
}

// ============================================
// Activación de licencia por pago QvaPay.
// Espejo del activateLicense del webhook de Telegram (patrón Stars
// probado en producción) con las mejoras del plan (§7-F4):
//  - type: 'QVAPAY'
//  - notes: 'qvapay_charge:<transaction_uuid>' (idempotencia)
//  - herencia de extensión: si la licencia aún no vence, el año nuevo
//    se suma DESDE expiresAt (renovación temprana sin perder días);
//    si ya venció, desde hoy (igual que Stars).
// ============================================
async function activateQvaPayLicense(userId: string, transactionUuid: string): Promise<void> {
  const notes = `qvapay_charge:${transactionUuid}`;

  const existingLicense = await db.license.findFirst({ where: { userId } });

  if (existingLicense) {
    const base =
      existingLicense.expiresAt > new Date() ? existingLicense.expiresAt : new Date();
    const expiresAt = new Date(base);
    expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);

    await db.license.update({
      where: { id: existingLicense.id },
      data: {
        type: 'QVAPAY',
        isActive: true,
        activatedAt: new Date(),
        expiresAt,
        notes,
      },
    });
  } else {
    // Clave generada con PRNG criptográfico (mismo formato que Stars:
    // XXXX-XXXX-XXXX-XXXX)
    const randomKey = Array.from({ length: 16 }, () =>
      randomInt(0, 32).toString(32).padStart(1, '0')
    )
      .join('')
      .slice(0, 16)
      .replace(/(.{4})(?=.)/g, '$1-')
      .toUpperCase();

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);

    await db.license.create({
      data: {
        userId,
        licenseKey: randomKey,
        type: 'QVAPAY',
        isActive: true,
        activatedAt: new Date(),
        expiresAt,
        notes,
      },
    });
  }

  // Marcar solicitudes manuales pendientes como aprobadas (el pago
  // online supersede la solicitud manual si el usuario hizo ambas)
  await db.licenseRequest.updateMany({
    where: { userId, status: 'PENDING' },
    data: { status: 'APPROVED' },
  });
}
