// ============================================
// API: /api/license/qvapay-payment - Crear factura QvaPay (Fase 4)
// ============================================
// POST - Crea la factura anual de PalomaGest Pro (1 qUSD) en QvaPay
//        con las credenciales de la App (servidor-a-servidor) y la
//        devuelve al cliente para que pague:
//          - mini-app QvaPay: Q.payments.payInvoice(transactionUuid)
//            (hoja de pago nativa — doc /docs/miniapps/payments)
//          - web / APK: abrir paymentUrl (qvapay.com/pay/<uuid>) en
//            pestaña nueva y esperar el webhook / la verificación
//            de estado (/api/license/qvapay-payment/status)
//
// El producto (licencia Pro 365 días) SOLO lo entrega el webhook
// firmado (/api/webhooks/qvapay, vía principal) o la consulta
// servidor-a-servidor del endpoint de status (respaldo permitido por
// la doc oficial). Este endpoint únicamente crea la factura.
//
// remote_id = userId → así el webhook sabe a quién activar la licencia.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  createQvaPayInvoice,
  qvapayInvoicePaymentUrl,
  PRO_LICENSE_PRICE_QUSD,
  PRO_LICENSE_DAYS,
} from '@/lib/qvapay';

// Duración de la ventana de pago de la factura (doc: expire_at).
const INVOICE_EXPIRES_IN_H = 24;

// Rate limit: 5 facturas por 15 min por usuario (mismo presupuesto
// que stars-payment). Cada factura vive 24 h y martillar no cobra
// nada: solo crea facturas pendientes huérfanas en QvaPay — pero lo
// limitamos igual para no ensuciar el panel de la App.
const RATE_MAX = 5;
const RATE_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // Rate limit ANTES de tocar la API de QvaPay
    const rate = checkRateLimit(`qvapay-invoice:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!rate.allowed) {
      return NextResponse.json(
        { error: `Demasiadas solicitudes. Intenta en ${rate.retryAfter} segundos.` },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter || 60) } }
      );
    }

    // Modo dormante (igual que /api/auth/qvapay): sin credenciales
    // configuradas no se puede facturar — 503 explícito
    if (!process.env.QVAPAY_APP_ID || !process.env.QVAPAY_APP_SECRET) {
      return NextResponse.json(
        { error: 'Pagos QvaPay no configurados en el servidor.', configured: false },
        { status: 503 }
      );
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado.' },
        { status: 404 }
      );
    }

    // ── Creación de la factura (1.00 qUSD — ancla del plan §8.2) ──
    // remote_id = userId: es lo que el webhook recibe de vuelta para
    // resolver al usuario y activar SU licencia.
    let transactionUuid: string;
    try {
      const invoice = await createQvaPayInvoice({
        amount: PRO_LICENSE_PRICE_QUSD,
        description: 'PalomaGest Pro — 1 año',
        remoteId: userId,
        expiresInH: INVOICE_EXPIRES_IN_H,
      });
      transactionUuid = invoice.transactionUuid;
    } catch (error) {
      console.error('[QVAPAY PAYMENT] create_invoice falló:', error);
      return NextResponse.json(
        { error: 'No se pudo crear la factura en QvaPay. Inténtalo de nuevo en unos segundos.' },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      transactionUuid,
      paymentUrl: qvapayInvoicePaymentUrl(transactionUuid),
      amount: PRO_LICENSE_PRICE_QUSD,
      currency: 'qUSD',
      licenseDays: PRO_LICENSE_DAYS,
      expiresInH: INVOICE_EXPIRES_IN_H,
    });
  } catch (error) {
    console.error('Error en /api/license/qvapay-payment:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
