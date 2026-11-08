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
  fetchQvaPayTransactionStatus,
  PRO_LICENSE_PRICE_QUSD,
  type QvaPayTransactionStatus,
} from '@/lib/qvapay';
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

// ── Throttle de la consulta a QvaPay por factura ──
// Map en memoria por instancia (Vercel serverless): amortigua el
// polling de un mismo uuid. Resultado en caché 10 s.
const TX_QUERY_TTL_MS = 10_000;
const txQueryCache = new Map<string, { at: number; result: QvaPayTransactionStatus | null }>();

function pruneTxQueryCache(): void {
  if (txQueryCache.size < 500) return; // poda perezosa
  const now = Date.now();
  for (const [uuid, entry] of txQueryCache) {
    if (now - entry.at > TX_QUERY_TTL_MS) txQueryCache.delete(uuid);
  }
}

/** Solo para tests: reset del throttle de consultas. */
export function __resetQvaPayStatusCacheForTests(): void {
  txQueryCache.clear();
}

async function queryTxThrottled(uuid: string): Promise<QvaPayTransactionStatus | null> {
  pruneTxQueryCache();
  const cached = txQueryCache.get(uuid);
  if (cached && Date.now() - cached.at <= TX_QUERY_TTL_MS) return cached.result;
  const result = await fetchQvaPayTransactionStatus(uuid);
  txQueryCache.set(uuid, { at: Date.now(), result });
  return result;
}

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

    // ── 2) Respaldo: consultar la factura en QvaPay ──
    const tx = await queryTxThrottled(uuid);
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
    const amountOk = Math.abs(tx.amount - PRO_LICENSE_PRICE_QUSD) <= 0.001;
    if (!amountOk || tx.remoteId !== userId) {
      console.error(
        `[QVAPAY STATUS] Factura pagada rechazada (amount=${tx.amount}, remoteId=${tx.remoteId}, user=${userId})`
      );
      return NextResponse.json({ status: 'rejected' });
    }

    // ── 4) Idempotencia + activación (misma lógica que el webhook) ──
    if (await isQvaPayChargeProcessed(uuid)) {
      // Carrera con el webhook: ya se activó entre nuestro paso 1 y
      // ahora — respondemos como activada
      return NextResponse.json({ status: 'activated', isPremium: true });
    }

    const expiresAt = await activateQvaPayLicense(userId, uuid);
    await approvePendingManualRequests(userId);

    console.log('[QVAPAY STATUS] Licencia activada (vía consulta) para', userId);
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
