// ============================================
// API: /api/license/stars-payment - Crear factura Telegram Stars
// ============================================
// POST - Genera un invoice link de Telegram para pago con Stars.
//        El usuario paga en Telegram y el webhook /api/webhooks/telegram
//        recibe `successful_payment` y activa la licencia automáticamente.
//
// Flujo:
// 1. El usuario (autenticado) solicita pagar con Stars
// 2. Este endpoint llama a createInvoiceLink de Telegram Bot API
// 3. Retorna la URL del invoice al cliente
// 4. El cliente abre la URL en Telegram (window.open o tg.openInvoice)
// 5. Tras pago exitoso, Telegram envía update al webhook
// 6. El webhook activa la licencia por 1 año
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { PRO_PRICE_STARS } from '@/lib/pricing';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://palomagest.vercel.app';

// Precio en Telegram Stars (1 año del plan Pro) — fuente única
// v4.24.0: 50 ⭐ ≈ 1 USD al precio de compra in-app (100 ⭐ = $1.99).
// El webhook valida el importe contra ESTE MISMO valor (y además el
// legacy 200 ⭐ durante la ventana de transición de pricing.ts).
const STARS_PRICE = PRO_PRICE_STARS;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    // v4.2.0 (auditoría B2): rate limit — sin esto un usuario podía
    // martillar createInvoiceLink contra la API de Telegram
    const starsRate = checkRateLimit(`stars:${userId}`, 5, 15 * 60 * 1000);
    if (!starsRate.allowed) {
      return NextResponse.json(
        { error: `Demasiadas solicitudes. Intenta en ${starsRate.retryAfter} segundos.` },
        { status: 429, headers: { 'Retry-After': String(starsRate.retryAfter || 60) } }
      );
    }

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    if (!BOT_TOKEN) {
      return NextResponse.json(
        { error: 'TELEGRAM_BOT_TOKEN no configurado en el servidor.' },
        { status: 500 }
      );
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, telegramId: true, username: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado.' },
        { status: 404 }
      );
    }

    const invoicePayload = {
      title: 'PalomaGest Pro — 1 Año',
      description: 'Licencia anual del plan Pro de PalomaGest: registros ilimitados en todos los módulos, estadísticas avanzadas y respaldo de datos.',
      payload: JSON.stringify({ userId: user.id, type: 'STARS_PAYMENT' }),
      currency: 'XTR',
      prices: [{ label: 'Plan Pro Anual', amount: STARS_PRICE }],
      return_url: `${APP_URL}?payment=success`,
      need_name: false,
      need_phone_number: false,
      need_email: false,
      need_shipping_address: false,
      send_phone_number_to_provider: false,
      send_email_to_provider: false,
      is_flexible: false,
      subscription_period: 0,
    };

    const response = await fetch(
      `https://api.telegram.org/bot${BOT_TOKEN}/createInvoiceLink`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // 2026-11-14 (auditoría S-3): sin timeout, un hang de la Bot API
        // congela la compra hasta maxDuration (30 s)
        signal: AbortSignal.timeout(10_000),
        body: JSON.stringify(invoicePayload),
      }
    );

    const data = await response.json();

    if (!data.ok) {
      console.error('[STARS PAYMENT] Error de Telegram API:', data);
      return NextResponse.json(
        { error: data.description || 'Error al crear la factura de Telegram Stars.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      invoiceUrl: data.result,
      price: STARS_PRICE,
      currency: 'XTR (Telegram Stars)',
    });
  } catch (error) {
    console.error('Error en /api/license/stars-payment:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
