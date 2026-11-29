// ============================================
// API: VALIDAR SESIÓN PROPIA (plan fase 1, bloque B1)
// GET /api/auth/session
//
// Valida la sesión (cookie opaca, Bearer opaco, JWT legacy o initData)
// y retorna los datos actualizados del usuario + el modo de sesión.
// Reemplazo gradual de /api/auth/desktop/session (que se mantiene
// durante toda la migración dual-mode).
//
// Autenticación (en orden): cookie '__Host-palomagest-session' →
// Bearer opaco → Bearer JWT legacy → X-Telegram-Init-Data.
//
// Response: { success: true, user: object, sessionMode:
//   'opaque' | 'legacy-jwt' | 'legacy-initdata' }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractAuthContext, type AuthMethod } from '@/lib/auth';

/** Mapa método → sessionMode informado al cliente (B2 decide con esto). */
const SESSION_MODE_BY_METHOD: Record<AuthMethod, 'opaque' | 'legacy-jwt' | 'legacy-initdata'> = {
  cookie: 'opaque',
  'bearer-opaque': 'opaque',
  'bearer-jwt': 'legacy-jwt',
  initdata: 'legacy-initdata',
};

export async function GET(request: NextRequest) {
  try {
    // Cadena completa de métodos (extractAuthContext, bloque B1)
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
      // Feature flag de respuesta (plan B1): el cliente aún NO cambia
      // su comportamiento, pero ya puede SONDEAR el modo para la
      // migración gradual de B2/B3.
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
