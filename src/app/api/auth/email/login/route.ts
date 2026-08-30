// ============================================
// API: /api/auth/email/login - Login con Email
// ============================================
// POST - Autentica un usuario con email + password.
//        Retorna JWT de sesión.
//
// Body: { email, password }
// Retorna: { token, user }
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';
import bcrypt from 'bcryptjs';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { email, password } = body;

    if (!email?.trim() || !password) {
      return NextResponse.json({ error: 'Email y contraseña requeridos' }, { status: 400 });
    }

    // Buscar cuenta por email
    const account = await db.emailAccount.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: { user: true },
    });

    if (!account) {
      return NextResponse.json({ error: 'Email no registrado' }, { status: 404 });
    }

    // Verificar password
    const valid = await bcrypt.compare(password, account.passwordHash);
    if (!valid) {
      return NextResponse.json({ error: 'Contraseña incorrecta' }, { status: 401 });
    }

    // Marcar email como verificado en el primer login exitoso:
    // el usuario demostró control de la cuenta (email + contraseña).
    // (Un futuro envío de email de verificación puede sustituir esto.)
    if (!account.verified) {
      await db.emailAccount
        .update({ where: { id: account.id }, data: { verified: true } })
        .catch((e) => console.error('Error marcando email verificado:', e));
    }

    // Crear JWT
    const token = createJWT({ userId: account.user.id, email: account.email }, 30);

    return NextResponse.json({
      success: true,
      token,
      user: {
        id: account.user.id,
        username: account.user.username,
        loftName: account.user.loftName,
        location: account.user.location,
        tipsCompleted: account.user.tipsCompleted,
        telegramId: account.user.telegramId,
      },
    });
  } catch (error) {
    console.error('Error en login email:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
