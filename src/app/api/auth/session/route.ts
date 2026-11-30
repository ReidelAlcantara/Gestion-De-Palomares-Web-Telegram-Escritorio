// ============================================
// API: VALIDAR SESIÓN PROPIA (plan fase 1, bloque B1)
// GET /api/auth/session
//
// Valida la sesión y retorna los datos actualizados del usuario +
// el modo de sesión. Reemplazo gradual de /api/auth/desktop/session
// (que se mantiene durante toda la migración dual-mode).
//
// Autenticación (en orden): cookie '__Host-palomagest-session' →
// Bearer opaco (B6: el Bearer JWT legacy y la initData por header
// ya no autentican — el legacy se canjea en /api/auth/refresh y la
// initData en /api/auth/telegram/exchange).
//
// Response: { success: true, user: object, sessionMode: 'opaque' }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractAuthContext, type AuthMethod } from '@/lib/auth';

/** Mapa método → sessionMode informado al cliente (B6: siempre opaco). */
const SESSION_MODE_BY_METHOD: Record<AuthMethod, 'opaque'> = {
  cookie: 'opaque',
  'bearer-opaque': 'opaque',
};

export async function GET(request: NextRequest) {
  try {
    // Cadena de sesión propia (extractAuthContext, bloque B1/B6)
    const ctx = await extractAuthContext(request);

    if (!ctx) {
      return NextResponse.json(
        { error: 'Token inválido, expirado o revocado' },
        { status: 401 }
      );
    }

    // Buscar usuario actualizado
    const user = await db.user.findUnique({
      where: { id: ctx.userId },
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
      // Modo de sesión (B6: la cadena ya solo resuelve opaco; el campo
      // se conserva para los clientes que sondean el transporte).
      sessionMode: SESSION_MODE_BY_METHOD[ctx.method],
    });
  } catch (error) {
    console.error('[AUTH] Error al validar sesión propia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
