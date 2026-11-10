import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import {
  escapeTelegramMarkdown,
  sendTelegramMessage,
} from '@/lib/telegram-notify';

const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || ''; // ID del administrador para recibir notificaciones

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

    // Crear la solicitud
    const licenseRequest = await db.licenseRequest.create({
      data: {
        userId,
        type: type || 'MANUAL',
        status: 'PENDING',
        notes: notes || null,
      },
      include: {
        user: true,
      },
    });

    // Notificar al administrador vía Telegram
    if (BOT_TOKEN && ADMIN_TELEGRAM_ID) {
      // T-1(a): username y notas son datos del usuario — se escapan
      // antes de interpolarse o el Markdown legacy rompe (400 silencioso)
      const safeUsername = escapeTelegramMarkdown(licenseRequest.user.username || 'sin nombre');
      const safeNotes = escapeTelegramMarkdown(licenseRequest.notes || 'Sin notas');
      const safeType = escapeTelegramMarkdown(licenseRequest.type);
      const messageText = `🆕 *Nueva Solicitud de Licencia*\n\n` +
        `👤 *Usuario:* ${safeUsername}\n` +
        `🆔 *Telegram ID:* \`${licenseRequest.user.telegramId}\`\n` +
        `🛠 *Tipo:* ${safeType}\n` +
        `📝 *Notas:* ${safeNotes}\n\n` +
        `Para aprobar, usa el comando: \`/activar ${licenseRequest.user.telegramId}\``;

      await sendTelegramMessage(ADMIN_TELEGRAM_ID, messageText);
    }

    return NextResponse.json({
      success: true,
      message: 'Solicitud enviada correctamente. El administrador revisará tu activación.',
      request: licenseRequest,
    });
  } catch (error) {
    console.error('Error al solicitar licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al procesar la solicitud' },
      { status: 500 }
    );
  }
}
