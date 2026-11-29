// ============================================
// API: CERRAR SESIÓN PROPIA (plan fase 1, bloque B1)
// POST /api/auth/logout
//
// Revoca la sesión actual:
//   - cookie: expira la cookie (Set-Cookie Max-Age=0) + revoca la fila
//   - Bearer opaco (APK): revoca la fila (el cliente borra su copia)
//   - JWT legacy / initData: sin fila propia — se informa y se remite
//     a /api/auth/revoke-tokens (revocación global por tokenVersion)
//
// CSRF: cuando la autenticación llegó por COOKIE, se verifica Origin
// (defensa en profundidad sobre SameSite=Lax).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { dbCheckRateLimit } from '@/lib/rate-limit';
import { extractAuthContext } from '@/lib/auth';
import {
  buildExpiredSessionCookie,
  getSessionTokenFromBearer,
  getSessionTokenFromCookie,
  isAllowedWebOrigin,
  revokeSession,
} from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    const ctx = await extractAuthContext(request);
    if (!ctx) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const rl = await dbCheckRateLimit(`auth-logout:${ctx.userId}`, 30, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Espera antes de reintentar.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    // ============================================
    // Sesión opaca: revocar la fila + expirar la cookie
    // ============================================
    if (ctx.method === 'cookie' || ctx.method === 'bearer-opaque') {
      if (ctx.method === 'cookie' && !isAllowedWebOrigin(request)) {
        return NextResponse.json(
          { error: 'Origin no permitido para operaciones con cookie' },
          { status: 403 }
        );
      }

      const token =
        getSessionTokenFromCookie(request) ?? getSessionTokenFromBearer(request);
      const revoked = token ? await revokeSession(token) : false;

      const response: { success: boolean; revoked: boolean; note?: string } = {
        success: true,
        revoked,
      };
      if (!revoked) {
        // La fila ya no existía o ya estaba revocada: el efecto final
        // es el mismo (sin sesión activa), la cookie se expira igual.
        response.note = 'La sesión ya estaba cerrada o expirada';
      }

      if (ctx.method === 'cookie') {
        return NextResponse.json(response, {
          headers: { 'Set-Cookie': buildExpiredSessionCookie() },
        });
      }
      return NextResponse.json(response);
    }

    // ============================================
    // Legacy (JWT/initData): sin fila propia que revocar
    // ============================================
    return NextResponse.json({
      success: true,
      revoked: false,
      note:
        'Sesión legacy sin fila propia: usa /api/auth/revoke-tokens para revocar globalmente los JWT',
    });
  } catch (error) {
    console.error('[AUTH] Error al cerrar sesión:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
