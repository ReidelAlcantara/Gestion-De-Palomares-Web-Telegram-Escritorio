// ============================================
// API: /api/license/qvapay-payment/status - Estado de la factura (Fase 4)
// ============================================
// GET ?uuid=<transaction_uuid> - Polling del cliente mientras espera
//        el pago (mini-app tras payInvoice / web tras abrir la pestaña
//        de qvapay.com). Responde:
//   { status: 'activated', isPremium: true, expiresAt }  → licencia activa
//   { status: 'pending' }      → factura aún sin pagar
//   { status: 'cancelled' }    → factura cancelada en QvaPay
//   { status: 'rejected' }     → pagada pero NO válida (importe/titular)
//   { status: 'unknown' }      → no se pudo consultar (seguir polling)
//
// DOS vías de confirmación, en orden:
//   1. BD local: el webhook (/api/webhooks/qvapay) ya activó la
//      licencia → 'activated' inmediato (sin tocar la API de QvaPay).
//   2. Respaldo: consulta servidor-a-servidor de la factura en QvaPay
//      (POST /v2/transactions/:uuid con credenciales de App), vía de
//      entrega expresamente permitida por la doc oficial de mini-apps
//      ("entrega el producto únicamente cuando llegue el webhook
//      firmado o cuando tu servidor consulte la factura"). Cubre
//      webhooks perdidos o lentos.
//
// SEGURIDAD:
//   - La licencia SOLO se activa si QvaPay dice 'paid' Y el importe
//     es 1.00 qUSD Y el remote_id de la factura es ESTE usuario
//     (una factura ajena o manipulada no activa nada).
//   - Idempotencia global por notes='qvapay_charge:<uuid>' (compartida
//     con el webhook): ni reintentos ni doble vía activan dos veces.
//   - Throttle por uuid: la consulta a QvaPay sale como máx. 1 vez
//     cada 10 s por factura (el rate limit de QvaPay para endpoints
//     de cobro es de 5 requests / 20 s por App — verificado en su doc
//     de Introducción). El polling del cliente (~4 s) golpea nuestra
//     BD, no la API de QvaPay.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  isValidQvaPayUuid,
  fetchQvaPayTransactionStatusThrottled,
} from '@/lib/qvapay';
import { acceptedProPricesQusd } from '@/lib/pricing';
import {
  qvaPayChargeNotes,
  isQvaPayChargeProcessed,
  activateQvaPayLicense,
  approvePendingManualRequests,
} from '@/lib/qvapay-license-server';

// Rate limit: 90 consultas / 5 min por usuario. El polling del cliente
// es de ~4 s mientras la ventana de pago está abierta (2-3 min) más el
// refresco al volver el foco — muy por debajo del límite; esto solo
// corta a un cliente desbocado.
const RATE_MAX = 90;
const RATE_WINDOW_MS = 5 * 60 * 1000;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    const uuid = request.nextUrl.searchParams.get('uuid') || '';
    if (!isValidQvaPayUuid(uuid)) {
      return NextResponse.json(
        { error: 'uuid de factura inválido.' },
        { status: 400 }
      );
    }

    const rate = checkRateLimit(`qvapay-status:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Demasiadas consultas. Intenta en ${rate.retryAfter} segundos.` },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter || 60) } }
      );
    }

    // ── 1) ¿Ya la activó el webhook? (BD local, barato) ──
    const license = await db.license.findFirst({
      where: { notes: qvaPayChargeNotes(uuid) },
      select: { userId: true, expiresAt: true },
    });
    if (license) {
      // La factura fue creada por nuestro servidor con remote_id=userId;
      // si la licencia pertenece a otro usuario, el cargo no es de quien
      // pregunta → no filtramos su fecha de vencimiento.
      if (license.userId === userId) {
        return NextResponse.json({
          status: 'activated',
          isPremium: true,
          expiresAt: license.expiresAt,
        });
      }
      return NextResponse.json({ status: 'rejected' });
    }

    // ── 2) Respaldo: consultar la factura en QvaPay (throttled) ──
    const tx = await fetchQvaPayTransactionStatusThrottled(uuid);
    if (!tx) {
      // Error de red/credenciales o factura inexistente: el cliente
      // sigue pollando (el webhook puede llegar igual)
      return NextResponse.json({ status: 'unknown' });
    }

    if (tx.status !== 'paid') {
      return NextResponse.json({
        status: tx.status === 'cancelled' ? 'cancelled' : 'pending',
      });
    }

    // ── 3) Pagada: validar importe y titular ANTES de activar ──
    // (defensa anti-fraude: una factura ajena —de otro remote_id— o de
    // otro importe no activa NADA, aunque QvaPay diga 'paid')
    // v4.24.0: precio nuevo 1 qUSD; durante la ventana de transición
    // (30 días) también activa el legacy 4 qUSD de facturas emitidas
    // antes del cambio (ver pricing.ts).
    const amountOk = acceptedProPricesQusd().some((p) => Math.abs(tx.amount - p) <= 0.001);
    if (!amountOk || tx.remoteId !== userId) {
      // B3 (ítem 7, plan fase 4): sin remoteId/userId en el log — el
      // evento (factura rechazada por importe o titular) queda para
      // trazabilidad; los identificadores no viajan a los logs.
      console.error(
        `[QVAPAY STATUS] Factura pagada rechazada (amount=${tx.amount})`
      );
      return NextResponse.json({ status: 'rejected' });
    }

    // ── 4) Idempotencia + activación (misma lógica que el webhook) ──
    if (await isQvaPayChargeProcessed(uuid)) {
      // Carrera con el webhook: ya se activó entre nuestro paso 1 y
      // ahora — respondemos como activada
      return NextResponse.json({ status: 'activated', isPremium: true });
    }

    // v4.23.0 (F9, contabilidad): el importe ya validado contra el
    // precio real (paso 3) queda congelado en el reclamo del cargo.
    const expiresAt = await activateQvaPayLicense(userId, uuid, {
      importe: tx.amount,
      moneda: 'QUSD',
    });
    await approvePendingManualRequests(userId);

    // B3 (item 7, plan fase 4): sin userId en el log — el evento queda
  // para trazabilidad; el identificador no viaja a los logs de Vercel.
  console.log('[QVAPAY STATUS] Licencia activada (vía consulta)');
    return NextResponse.json({
      status: 'activated',
      isPremium: true,
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    });
  } catch (error) {
    console.error('Error en /api/license/qvapay-payment/status:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
