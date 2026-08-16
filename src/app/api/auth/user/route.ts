// ============================================
// API: /api/auth/user - Datos del Usuario Actual
// ============================================
// GET - Retorna los datos del primer/único usuario
//       registrado en la app (aplicación de un solo usuario).
//
// Si no hay usuario registrado, devuelve null con código 404.
// ============================================
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET() {
  try {
    // Buscar el primer (y único) usuario de la app
    const user = await db.user.findFirst();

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
