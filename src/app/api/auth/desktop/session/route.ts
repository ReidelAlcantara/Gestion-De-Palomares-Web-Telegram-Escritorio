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
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // v4.2.0 (auditoría M3): usar extractUserId — valida firma,
    // expiración Y tokenVersion (revocación). Antes: verifyJWT crudo
    // → un token revocado (cambio de contraseña / revoke-tokens)
    // seguía restaurando sesión y devolviendo datos del perfil.
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'Token inválido, expirado o revocado' },
        { status: 401 }
      );
    }

    // Buscar usuario actualizado
    const user = await db.user.findUnique({
      where: { id: userId },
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
