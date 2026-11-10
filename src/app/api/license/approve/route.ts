import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';

const ADMIN_TELEGRAM_ID = process.env.ADMIN_TELEGRAM_ID || '';
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

export async function POST(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // Verificar que el usuario es el administrador.
    // v4.2.0 (auditoría B1): isAdminUser acepta ambas vías (ADMIN_TELEGRAM_ID
    // y ADMIN_EMAIL) como el resto de la app — antes un admin de correo
    // no podía aprobar licencias.
    if (!(await isAdminUser(userId))) {
      return NextResponse.json(
        { error: 'No autorizado. Solo el administrador puede aprobar solicitudes.' },
        { status: 403 }
      );
    }

    const body = await request.json();
    const { requestId, action, licenseKey } = body;

    if (!requestId || !action) {
      return NextResponse.json(
        { error: 'ID de solicitud y acción son requeridos' },
        { status: 400 }
      );
    }

    if (!['APPROVE', 'REJECT'].includes(action)) {
      return NextResponse.json(
        { error: 'Acción inválida. Debe ser APPROVE o REJECT.' },
        { status: 400 }
      );
    }

    // Buscar la solicitud
    const licenseRequest = await db.licenseRequest.findUnique({
      where: { id: requestId },
      include: { user: true },
    });

    if (!licenseRequest) {
      return NextResponse.json(
        { error: 'Solicitud no encontrada.' },
        { status: 404 }
      );
    }

    if (licenseRequest.status !== 'PENDING') {
      return NextResponse.json(
        { error: 'Esta solicitud ya ha sido procesada.' },
        { status: 400 }
      );
    }

    if (action === 'REJECT') {
      // Rechazar la solicitud
      const updatedRequest = await db.licenseRequest.update({
        where: { id: requestId },
        data: { status: 'REJECTED' },
      });

      // Notificar al usuario via Telegram
      if (BOT_TOKEN && licenseRequest.user.telegramId) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: licenseRequest.user.telegramId,
            text: `❌ *Solicitud de Licencia Rechazada*\n\nTu solicitud de activación ha sido rechazada. Si tienes preguntas, contacta al administrador.`,
            parse_mode: 'Markdown',
          }),
        });
      }

      return NextResponse.json({
        success: true,
        message: 'Solicitud rechazada exitosamente.',
        request: updatedRequest,
      });
    }

    // APROBAR la solicitud
    if (action === 'APPROVE') {
      // Verificar si se proporcionó una clave de licencia
      if (!licenseKey) {
        return NextResponse.json(
          { error: 'Se requiere una clave de licencia para aprobar la solicitud.' },
          { status: 400 }
        );
      }

      // Verificar que la clave exista y esté activa
      const license = await db.license.findUnique({
        where: { licenseKey },
      });

      if (!license) {
        return NextResponse.json(
          { error: 'Clave de licencia no válida o inexistente.' },
          { status: 404 }
        );
      }

      if (!license.isActive) {
        return NextResponse.json(
          { error: 'Esta clave de licencia está desactivada.' },
          { status: 400 }
        );
      }

      if (license.userId && license.userId !== licenseRequest.userId) {
        return NextResponse.json(
          { error: 'Esta clave ya ha sido utilizada por otro usuario.' },
          { status: 400 }
        );
      }

      // Activar la licencia por 1 año
      const activatedAt = new Date();
      const expiresAt = new Date();
      expiresAt.setFullYear(expiresAt.getFullYear() + 1);

      const updatedLicense = await db.license.update({
        where: { id: license.id },
        data: {
          userId: licenseRequest.userId,
          activatedAt,
          expiresAt,
          isActive: true,
          type: 'MANUAL',
        },
      });

      // P0-C3: licencia activa → invalidar la caché del guard de escrituras
      invalidateLicenseGuardCache(licenseRequest.userId);

      // Actualizar la solicitud
      const updatedRequest = await db.licenseRequest.update({
        where: { id: requestId },
        data: { status: 'APPROVED' },
      });

      // Notificar al usuario via Telegram
      if (BOT_TOKEN && licenseRequest.user.telegramId) {
        await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            chat_id: licenseRequest.user.telegramId,
            text: `✅ *Solicitud de Licencia Aprobada*\n\n¡Felicidades! Tu licencia ha sido activada exitosamente.\n\n*Fecha de expiración:* ${expiresAt.toLocaleDateString('es-ES')}\n\nDisfruta de todas las funciones premium de PalomaGest.`,
            parse_mode: 'Markdown',
          }),
        });
      }

      return NextResponse.json({
        success: true,
        message: 'Solicitud aprobada y licencia activada exitosamente.',
        license: updatedLicense,
        request: updatedRequest,
      });
    }

    return NextResponse.json(
      { error: 'Acción no reconocida.' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error al procesar solicitud de licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al procesar la solicitud' },
      { status: 500 }
    );
  }
}
