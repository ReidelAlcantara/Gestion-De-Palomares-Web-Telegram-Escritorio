// ============================================
// API: /api/auth/admin-check - Verificar si el usuario es administrador
// ============================================
// GET - Retorna { isAdmin: boolean } sin exponer el ADMIN_TELEGRAM_ID.
//
// Verifica que el usuario autenticado (via JWT o initData) tenga
// el telegramId configurado en la variable de entorno ADMIN_TELEGRAM_ID
// de Vercel. Solo el dueño de la app tiene acceso a funciones de admin.
//
// Si ADMIN_TELEGRAM_ID no está configurado, nadie es admin.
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

    // Si ADMIN_TELEGRAM_ID no está configurado en el servidor, nadie es admin
    const adminTelegramId = process.env.ADMIN_TELEGRAM_ID;
    if (!adminTelegramId) {
      return NextResponse.json({ isAdmin: false });
    }

    // Buscar el telegramId del usuario autenticado
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    // Comparar sin exponer el ID del admin al cliente
    const isAdmin = user.telegramId?.toString() === adminTelegramId;

    return NextResponse.json({ isAdmin });
  } catch (error) {
    console.error('Error en admin-check:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
