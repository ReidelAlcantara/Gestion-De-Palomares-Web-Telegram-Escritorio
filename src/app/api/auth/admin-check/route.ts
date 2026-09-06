// ============================================
// API: /api/auth/admin-check - Verificar si el usuario es administrador
// ============================================
// GET - Retorna { isAdmin: boolean } sin exponer las credenciales.
//
// v4.0.0: DOS vías de administración (basta una):
//   1. ADMIN_TELEGRAM_ID: el telegramId del dueño (histórica).
//   2. ADMIN_EMAIL: el email de la cuenta (correo o Google) del
//      dueño — ej: reidelalcantarac@gmail.com.
//
// Si ninguna de las dos está configurada, nadie es admin.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // Credenciales de admin (ninguna es obligatoria por separado)
    const adminTelegramId = process.env.ADMIN_TELEGRAM_ID;
    const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();

    if (!adminTelegramId && !adminEmail) {
      return NextResponse.json({ isAdmin: false });
    }

    // Buscar el telegramId y el email vinculado del usuario autenticado
    const user = await db.user.findUnique({
      where: { id: userId },
      select: {
        telegramId: true,
        emailAccount: { select: { email: true } },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    // Comparar sin exponer las credenciales del admin al cliente.
    // v4.0.0: DOS vías de administración (basta una):
    //   1. ADMIN_TELEGRAM_ID (la histórica, por Telegram ID)
    //   2. ADMIN_EMAIL (nueva): el dueño también es admin con su
    //      cuenta de correo/Google (ej: reidelalcantarac@gmail.com)
    const isAdmin =
      user.telegramId?.toString() === adminTelegramId ||
      (!!adminEmail && user.emailAccount?.email?.toLowerCase() === adminEmail);

    return NextResponse.json({ isAdmin });
  } catch (error) {
    console.error('Error en admin-check:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
