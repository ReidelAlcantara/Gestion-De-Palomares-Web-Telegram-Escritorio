// ============================================
// API: /api/auth/email/register - Registro con Email
// ============================================
// POST - Crea un usuario + EmailAccount con email + password.
//        No requiere Telegram.
//
// Body: { email, password, username, loftName?, location? }
// Retorna: { token, user } (JWT sesión)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';
import bcrypt from 'bcryptjs';
import { checkEmailRegisterRateLimit, getClientIP } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password, username, loftName, location } = body;

    // Validaciones
    if (!email?.trim() || !email.includes('@')) {
      return NextResponse.json({ error: 'Email válido requerido' }, { status: 400 });
    }
    if (!password || password.length < 6) {
      return NextResponse.json({ error: 'La contraseña debe tener al menos 6 caracteres' }, { status: 400 });
    }
    if (!username?.trim()) {
      return NextResponse.json({ error: 'Nombre de usuario requerido' }, { status: 400 });
    }

    // ============================================
    // SEGURIDAD (Fase 0): rate limiting del registro
    // 5 registros / hora por IP (evita cuentas basura)
    // ============================================
    const clientIP = getClientIP(request);
    const rateLimit = checkEmailRegisterRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados registros desde esta IP. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    // Verificar si el email ya está registrado
    const existing = await db.emailAccount.findUnique({
      where: { email: email.trim().toLowerCase() },
    });
    if (existing) {
      return NextResponse.json({ error: 'Este email ya está registrado' }, { status: 409 });
    }

    // Hashear password
    const passwordHash = await bcrypt.hash(password, 10);

    // Crear usuario + emailAccount en transacción
    const user = await db.$transaction(async (tx) => {
      const newUser = await tx.user.create({
        data: {
          telegramId: `email-${email.trim().toLowerCase()}`, // Identificador único
          username: username.trim(),
          loftName: loftName?.trim() || null,
          location: location?.trim() || null,
          tipsCompleted: true,
        },
      });

      await tx.emailAccount.create({
        data: {
          userId: newUser.id,
          email: email.trim().toLowerCase(),
          passwordHash,
          provider: 'email',
          verified: false, // Se verifica en el primer login exitoso (email/password demostrados)
        },
      });

      return newUser;
    });

    // Crear JWT
    const token = createJWT(
      { userId: user.id, email: email.trim().toLowerCase(), tv: user.tokenVersion ?? 0 },
      30
    );

    return NextResponse.json({
      success: true,
      token,
      user: {
        id: user.id,
        username: user.username,
        loftName: user.loftName,
        location: user.location,
        tipsCompleted: user.tipsCompleted,
        telegramId: user.telegramId,
      },
    }, { status: 201 });
  } catch (error) {
    console.error('Error en registro email:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
