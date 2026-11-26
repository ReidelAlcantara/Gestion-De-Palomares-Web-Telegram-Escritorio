import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';
import { sendTelegramMessage } from '@/lib/telegram-notify';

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

    // v4.5.0: canal real de contacto del usuario. Las cuentas con
    // identidad QvaPay/email tienen user.telegramId null — antes el
    // aviso de aprobación/rechazo fallaba en silencio para ellas. Se
    // usa el canal de contacto de la solicitud como respaldo.
    const notifyChannel =
      licenseRequest.user.telegramId || licenseRequest.contactTelegramId;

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

      // Notificar al usuario via Telegram (v4.5.0: canal real,
      // incluye identidades QvaPay/email vía contactTelegramId)
      if (BOT_TOKEN && notifyChannel) {
        await sendTelegramMessage(
          notifyChannel,
          `❌ *Solicitud de Licencia Rechazada*\n\nTu solicitud de activación ha sido rechazada. Si tienes preguntas, contacta al administrador.`
        );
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

      // v4.3.1 (hallazgo #4 del informe): la aprobación es ahora
      // TRANSACCIONAL y con gate atómico — antes: (a) licencia y
      // solicitud se actualizaban por separado (un crash entre ambas
      // dejaba la solicitud PENDING → re-aprobar otorgaba OTRO año);
      // (b) dos aprobaciones concurrentes pasaban ambas el check
      // status PENDING (check-then-act); (c) expiresAt se reseteaba
      // desde ahora en vez de HEREDAR la expiración pendiente.
      // Ahora: updateMany con gate status PENDING decide la carrera
      // (count=0 → ya procesada), la licencia hereda su expiración
      // futura, y todo va en una $transaction.
      const claim = await db.$transaction(async (tx) => {
        // Gate atómico: solo esta request pasa si sigue PENDING
        const claimed = await tx.licenseRequest.updateMany({
          where: { id: requestId, status: 'PENDING' },
          data: { status: 'APPROVED' },
        });
        if (claimed.count === 0) {
          throw new Error('REQUEST_ALREADY_PROCESSED');
        }

        // Activar la licencia: hereda la expiración futura si la clave
        // ya traía una (regalo/admin fijó fecha), si no +1 año desde hoy
        const now = new Date();
        const base = license.expiresAt && license.expiresAt > now ? license.expiresAt : now;
        const expiresAt = new Date(base.getTime());
        expiresAt.setFullYear(expiresAt.getFullYear() + 1);

        const updatedLicense = await tx.license.update({
          where: { id: license.id },
          data: {
            userId: licenseRequest.userId,
            activatedAt: now,
            expiresAt,
            isActive: true,
            type: 'MANUAL',
          },
        });

        return { updatedLicense, expiresAt };
      });

      invalidateLicenseGuardCache(licenseRequest.userId);

      // Notificar al usuario via Telegram (v4.5.0: canal real,
      // incluye identidades QvaPay/email vía contactTelegramId)
      if (BOT_TOKEN && notifyChannel) {
        await sendTelegramMessage(
          notifyChannel,
          `✅ *Solicitud de Licencia Aprobada*\n\n¡Felicidades! Tu licencia ha sido activada exitosamente.\n\n*Fecha de expiración:* ${claim.expiresAt.toLocaleDateString('es-ES')}\n\nDisfruta de todas las funciones premium de PalomaGest.`
        );
      }

      return NextResponse.json({
        success: true,
        message: 'Solicitud aprobada y licencia activada exitosamente.',
        license: claim.updatedLicense,
        request: { ...licenseRequest, status: 'APPROVED' },
      });
    }

    return NextResponse.json(
      { error: 'Acción no reconocida.' },
      { status: 400 }
    );
  } catch (error) {
    // Gate atómico: otra aprobación concurrente ganó la carrera
    if (error instanceof Error && error.message === 'REQUEST_ALREADY_PROCESSED') {
      return NextResponse.json(
        { error: 'Esta solicitud ya ha sido procesada.' },
        { status: 400 }
      );
    }
    console.error('Error al procesar solicitud de licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al procesar la solicitud' },
      { status: 500 }
    );
  }
}
