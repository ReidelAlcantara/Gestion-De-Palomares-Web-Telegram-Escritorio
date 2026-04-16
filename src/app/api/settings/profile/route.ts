// ============================================
// API: /api/settings/profile - Perfil del Usuario
// ============================================
// GET  - Retorna los datos del perfil del usuario (palomar).
// PUT  - Actualiza los datos del perfil (loftName, username, location, loftPhoto).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      id: user.id,
      username: user.username,
      loftName: user.loftName,
      loftPhoto: user.loftPhoto,
      location: user.location,
      isDarkMode: user.isDarkMode,
      reducedMotion: user.reducedMotion,
      tipsCompleted: user.tipsCompleted,
    });
  } catch (error) {
    console.error('Error al obtener perfil del usuario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener el perfil' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest) {
  try {
    const body = await request.json();
    const { loftName, username, location, loftPhoto } = body;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Construir objeto de actualización solo con campos proporcionados
    const updateData: Record<string, string | null> = {};
    if (loftName !== undefined) updateData.loftName = loftName?.trim() || null;
    if (username !== undefined) {
      if (!username.trim()) {
        return NextResponse.json(
          { error: 'El nombre de usuario no puede estar vacío.' },
          { status: 400 }
        );
      }
      updateData.username = username.trim();
    }
    if (location !== undefined) updateData.location = location?.trim() || null;
    if (loftPhoto !== undefined) updateData.loftPhoto = loftPhoto || null;

    // Actualizar el perfil
    const updatedUser = await db.user.update({
      where: { id: user.id },
      data: updateData,
    });

    return NextResponse.json({
      id: updatedUser.id,
      username: updatedUser.username,
      loftName: updatedUser.loftName,
      loftPhoto: updatedUser.loftPhoto,
      location: updatedUser.location,
      message: 'Perfil actualizado exitosamente',
    });
  } catch (error) {
    console.error('Error al actualizar perfil del usuario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al actualizar el perfil' },
      { status: 500 }
    );
  }
}
