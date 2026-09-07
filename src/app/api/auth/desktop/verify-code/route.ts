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
import { checkVerifyCodeRateLimit } from '@/lib/rate-limit';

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

    // ============================================
    // SEGURIDAD: rate limiting anti fuerza bruta
    // El código es de 6 dígitos (1M combinaciones) con 5 min
    // de validez; sin este límite se podía adivinar por
    // fuerza bruta. Máximo 8 intentos por 10 minutos.
    // ============================================
    const rateLimit = checkVerifyCodeRateLimit(telegramId.toString());
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos. Espera ${rateLimit.retryAfter} segundos y solicita un código nuevo.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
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

    // Marcar código como usado — v4.2.0 (auditoría B5): canje ATÓMICO
    // (updateMany condicional). Antes: findFirst + update permitía que
    // dos requests concurrentes con el mismo código canjearan dos veces.
    const claimed = await db.verificationCode.updateMany({
      where: { id: verificationCode.id, used: false },
      data: { used: true },
    });
    if (claimed.count !== 1) {
      return NextResponse.json(
        { error: 'Código inválido o expirado. Solicita uno nuevo.' },
        { status: 401 }
      );
    }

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
      tv: user.tokenVersion ?? 0, // revocación Fase 2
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
