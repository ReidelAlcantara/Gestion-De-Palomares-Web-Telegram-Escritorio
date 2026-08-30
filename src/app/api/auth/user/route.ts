// ============================================
// API: /api/auth/user - Datos del Usuario Actual
// ============================================
// GET - Retorna los datos del usuario AUTENTICADO
//       (vía JWT web o initData de Telegram).
//
// SEGURIDAD: antes este endpoint devolvía los datos del
// PRIMER usuario de la BD sin requerir autenticación
// (legado de la fase mono-usuario). Ahora exige sesión
// válida y solo devuelve los datos del propio usuario.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Exigir autenticación (JWT o initData de Telegram)
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    // Buscar únicamente al usuario autenticado
    const user = await db.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      return NextResponse.json(
        { user: null, isRegistered: false },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: user.id,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      loftPhoto: user.loftPhoto,
      isDarkMode: user.isDarkMode,
      reducedMotion: user.reducedMotion,
      tipsCompleted: user.tipsCompleted,
      isRegistered: true,
      createdAt: user.createdAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al obtener usuario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener el usuario' },
      { status: 500 }
    );
  }
}
