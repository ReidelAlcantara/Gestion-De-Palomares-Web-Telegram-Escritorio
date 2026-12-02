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
import { db } from '@/lib/db';
import {
  isValidQvaPayWebhook,
  isValidQvaPayUuid,
} from '@/lib/qvapay';
import { acceptedProPricesQusd } from '@/lib/pricing';
import {
  isQvaPayChargeProcessed,
  activateQvaPayLicense,
  approvePendingManualRequests,
} from '@/lib/qvapay-license-server';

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

    // ── 2b. Formato del transaction_uuid (S-5, auditoría 2026-11-14) ──
    // (con firma válida no debería llegar nada raro, pero el valor se
    //  persiste en qvapay_charges/notes: anclarlo al formato oficial
    //  8-4-4-4-12 hex evita persistir basura arbitraria)
    if (!isValidQvaPayUuid(transactionUuid)) {
      console.error('[QVAPAY WEBHOOK] transaction_uuid con formato inválido — ignorado');
      return NextResponse.json({ ok: true });
    }

    // ── 3. Validación del importe contra el precio real ──
    // (defensa extra: un payload manipulado con otro importe —o una
    //  factura de otra App reenviada con firma válida— no activa)
    // v4.24.0: el precio Pro baja a 1 qUSD; durante la ventana de
    // transición (30 días) también se acepta el legacy 4 qUSD de las
    // facturas emitidas antes del cambio (caducan a las 24 h, pero un
    // pago tardío justo tras el deploy debe activar igual).
    const amount = Number(event.amount);
    if (!acceptedProPricesQusd().some((p) => Number.isFinite(amount) && Math.abs(amount - p) <= 0.001)) {
      console.error(
        `[QVAPAY WEBHOOK] Importe inválido: ${event.amount} (esperado: ${acceptedProPricesQusd().join(' o ')} qUSD)`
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
    if (await isQvaPayChargeProcessed(transactionUuid)) {
      // B3 (ítem 7): sin transactionUuid en el log — idempotencia
      // observable por el evento, sin filtrar el identificador de pago.
      console.log('[QVAPAY WEBHOOK] Pago ya procesado (reintento)');
      return NextResponse.json({ ok: true });
    }

    // ── 6. Activación de la licencia Pro (1 año) ──
    // (misma lógica compartida con /api/license/qvapay-payment/status:
    // idempotencia por notes + herencia de extensión — ver lib)
    // v4.23.0 (F9, contabilidad): el importe validado en el paso 3
    // queda congelado en el reclamo del cargo (1 qUSD, o el legacy
    // 4 qUSD si es una factura en vuelo de la ventana de transición).
    await activateQvaPayLicense(user.id, transactionUuid, {
      importe: amount,
      moneda: 'QUSD',
    });
    await approvePendingManualRequests(user.id);

    // B3 (ítem 7): sin user.id en el log — el evento (licencia activada)
    // queda para trazabilidad; el identificador no viaja a los logs.
    console.log('[QVAPAY WEBHOOK] Licencia activada');
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[QVAPAY WEBHOOK] Error:', error);
    // 500: QvaPay reintenta a los 5 y 30 s (p.ej. cuelgue puntual de BD)
    return NextResponse.json({ error: 'Webhook Error' }, { status: 500 });
  }
}
