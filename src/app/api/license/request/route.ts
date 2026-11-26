import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { sendTelegramMessage } from '@/lib/telegram-notify';
import {
  buildAdminRequestNotification,
  buildRequestInlineKeyboard,
  buildUserPaymentInstructions,
  extractContactTelegramId,
  generateRequestCode,
  getManualPaymentConfig,
  type LicenseRequestWithUser,
} from '@/lib/license-manual';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || ''; // ID del administrador para recibir notificaciones

// Reintentos ante colisión del requestCode (31^5 ≈ 28,6M combos:
// colisión prácticamente imposible, pero el unique index decide).
const CODE_MAX_ATTEMPTS = 5;

export async function POST(request: NextRequest) {
  try {
    // Extraer userId de los headers (soporta Telegram initData y JWT Desktop)
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    const body = await request.json();
    const { type, notes } = body;

    // Verificar si ya existe una solicitud pendiente
    const existingRequest = await db.licenseRequest.findFirst({
      where: {
        userId,
        status: 'PENDING',
      },
    });

    if (existingRequest) {
      return NextResponse.json(
        { error: 'Ya tienes una solicitud de activación pendiente.' },
        { status: 400 }
      );
    }

    // ============================================
    // v4.5.0: canal de contacto + precio CUP + código corto
    //
    // El telegramId de la CUENTA es null para identidades QvaPay y
    // email (notificación "Telegram ID: null" del 27-11-2026). El
    // canal de contacto se extrae de la initData FIRMADA del webview
    // (cabecera X-Telegram-Contact-Data — metadato, no identidad) y
    // permite al bot enviar la tarjeta y recibir la captura aunque
    // la sesión autentique por JWT.
    // ============================================
    const contactTelegramId = extractContactTelegramId(request);
    const paymentConfig = getManualPaymentConfig();

    // Crear la solicitud (reintento si el código choca con el unique)
    let licenseRequest: LicenseRequestWithUser | null = null;
    for (let attempt = 0; attempt < CODE_MAX_ATTEMPTS; attempt++) {
      const requestCode = generateRequestCode();
      try {
        licenseRequest = (await db.licenseRequest.create({
          data: {
            userId,
            type: type || 'MANUAL',
            status: 'PENDING',
            notes: notes || null,
            requestCode,
            contactTelegramId,
            priceCup: paymentConfig.priceCup,
          },
          include: {
            user: { include: { emailAccount: true } },
          },
        })) as LicenseRequestWithUser;
        break;
      } catch (error) {
        // P2002 = colisión de unique (requestCode) → reintento con otro código.
        // Cualquier OTRO error se propaga (no enmascarar fallos reales).
        const code = (error as { code?: string })?.code;
        if (code !== 'P2002' || attempt === CODE_MAX_ATTEMPTS - 1) {
          throw error;
        }
      }
    }
    if (!licenseRequest) {
      throw new Error('No se pudo generar un código único de solicitud');
    }

    // ============================================
    // Automatización del flujo manual (solo canal Telegram)
    // ============================================
    // 1. El bot le envía al USUARIO la tarjeta bancaria para la
    //    transferencia en CUP (Cuba) con los pasos del pago.
    // 2. El ADMIN recibe la notificación con TODAS las identidades,
    //    el código corto y botones ✅/❌.
    let instructionsSentToBot = false;
    const instructionsText = buildUserPaymentInstructions(
      paymentConfig,
      licenseRequest.requestCode || '—'
    );

    if (BOT_TOKEN && contactTelegramId) {
      instructionsSentToBot = await sendTelegramMessage(
        contactTelegramId,
        instructionsText
      );
    }

    if (BOT_TOKEN && ADMIN_TELEGRAM_ID) {
      const messageText = buildAdminRequestNotification(licenseRequest, paymentConfig);
      await sendTelegramMessage(ADMIN_TELEGRAM_ID, messageText, {
        replyMarkup: buildRequestInlineKeyboard(licenseRequest.requestCode) ?? undefined,
      });
    }

    return NextResponse.json({
      success: true,
      message: 'Solicitud enviada correctamente. El administrador revisará tu activación.',
      request: licenseRequest,
      // v4.5.0: la UI muestra los pasos del pago manual. Si el bot ya
      // entregó la tarjeta por Telegram, se indica; si no (web sin
      // canal), el usuario ve que el admin le contactará.
      manualFlow: {
        requestCode: licenseRequest.requestCode,
        priceCup: licenseRequest.priceCup,
        instructions: instructionsText,
        sentByBot: instructionsSentToBot,
        hasTelegramChannel: !!contactTelegramId,
      },
    });
  } catch (error) {
    console.error('Error al solicitar licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al procesar la solicitud' },
      { status: 500 }
    );
  }
}
