// ============================================
// API: VALIDAR SESIÓN DESKTOP
// GET /api/auth/desktop/session
//
// Valida el token JWT del header Authorization
// y retorna los datos actualizados del usuario.
// Usado para revalidar la sesión al abrir la app.
//
// Headers: Authorization: Bearer <token>
// Response: { success: true, user: object }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyJWT } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Extraer token del header
    const authHeader = request.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { error: 'Token de autorización requerido' },
        { status: 401 }
      );
    }

    const token = authHeader.slice(7);
    const payload = verifyJWT(token);

    if (!payload || !payload.userId) {
      return NextResponse.json(
        { error: 'Token inválido o expirado' },
        { status: 401 }
      );
    }

    // Buscar usuario actualizado
    const user = await db.user.findUnique({
      where: { id: payload.userId as string },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        telegramId: user.telegramId,
        username: user.username,
        loftName: user.loftName,
        location: user.location,
        loftPhoto: user.loftPhoto,
        tipsCompleted: user.tipsCompleted,
      },
    });
  } catch (error) {
    console.error('[DESKTOP AUTH] Error al validar sesión:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
