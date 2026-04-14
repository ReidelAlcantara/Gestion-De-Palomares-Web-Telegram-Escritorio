// ============================================
// API: VERIFICAR CÓDIGO Y CREAR SESIÓN DESKTOP
// POST /api/auth/desktop/verify-code
//
// Valida el código de 6 dígitos, crea una sesión JWT
// y retorna el token junto con los datos del usuario.
//
// Body: { telegramId: string, code: string }
// Response: { success: true, token: string, user: object }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { telegramId, code } = body;

    if (!telegramId || !code) {
      return NextResponse.json(
        { error: 'Se requiere el ID de Telegram y el código de verificación' },
        { status: 400 }
      );
    }

    // Buscar código válido (no usado, no expirado)
    const verificationCode = await db.verificationCode.findFirst({
      where: {
        telegramId: telegramId.toString(),
        code: code.toString(),
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!verificationCode) {
      return NextResponse.json(
        { error: 'Código inválido o expirado. Solicita uno nuevo.' },
        { status: 401 }
      );
    }

    // Marcar código como usado
    await db.verificationCode.update({
      where: { id: verificationCode.id },
      data: { used: true },
    });

    // Buscar usuario
    const user = await db.user.findUnique({
      where: { telegramId: telegramId.toString() },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    // Crear token JWT (válido por 30 días)
    const token = createJWT({
      userId: user.id,
      telegramId: user.telegramId,
      platform: 'desktop',
    }, 30);

    console.log(`[DESKTOP AUTH] Sesión creada para usuario: ${user.username} (${user.telegramId})`);

    return NextResponse.json({
      success: true,
      token,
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
    console.error('[DESKTOP AUTH] Error al verificar código:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
