// ============================================
// API: ROTAR SESIÓN PROPIA (plan fase 1, bloque B1)
// POST /api/auth/refresh
//
// Rota la credencial de sesión:
//   - Sesión opaca (cookie o Bearer): valida la actual → emite un
//     token nuevo (misma familia, mismo transporte) → marca la fila
//     antigua como retirada (replacedById). Un replay del token
//     retirado revoca la familia completa (detección de robo).
//   - JWT legacy (migración dual-mode): emite una sesión opaca NUEVA
//     para el usuario del JWT (la usa el APK en B5 para migrar
//     transparentemente localStorage → almacenamiento seguro).
//   - initData: no hay sesión que rotar → 401 (el canal Telegram
//     canjea por /api/auth/telegram/exchange).
//
// Transporte de la respuesta:
//   - kind 'cookie' (web/PWA/QvaPay): Set-Cookie '__Host-' HttpOnly
//   - kind 'native' (APK): { token, expiresAt } en el body
//
// CSRF: cuando la autenticación llegó por COOKIE, se verifica Origin
// (SameSite=Lax ya cubre el caso general; esto es defensa en
// profundidad — bloque B2 del plan).
//
// Rate limit: 30 rotaciones / 10 min por usuario, persistido en BD
// (dbCheckRateLimit — atómico entre instancias; el checkRateLimit en
// memoria es best-effort por instancia y NO sirve para auth en
// serverless).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { dbCheckRateLimit } from '@/lib/rate-limit';
import { extractAuthContext } from '@/lib/auth';
import {
  buildSessionCookie,
  createSession,
  getSessionTokenFromBearer,
  getSessionTokenFromCookie,
  isAllowedWebOrigin,
  rotateSession,
  type SessionKind,
  type SessionPlatform,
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

    // Rate limit atómico por usuario (BD, no memoria)
    const rl = await dbCheckRateLimit(`auth-refresh:${ctx.userId}`, 30, 10 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiadas rotaciones. Espera antes de reintentar.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    // ============================================
    // Caso 1: sesión opaca (cookie o Bearer nativo) → ROTAR
    // ============================================
    if (ctx.method === 'cookie' || ctx.method === 'bearer-opaque') {
      // CSRF: solo aplica cuando la credencial viajó por cookie (el
      // Bearer nativo no es afectado por CSRF).
      if (ctx.method === 'cookie' && !isAllowedWebOrigin(request)) {
        return NextResponse.json(
          { error: 'Origin no permitido para operaciones con cookie' },
          { status: 403 }
        );
      }

      const token =
        getSessionTokenFromCookie(request) ?? getSessionTokenFromBearer(request);
      if (!token) {
        return NextResponse.json(
          { error: 'No autorizado: se requiere autenticación válida' },
          { status: 401 }
        );
      }

      const rotated = await rotateSession(token);
      if (!rotated) {
        // Inválida, expirada, revocada o REPLAY (familia revocada)
        return NextResponse.json(
          { error: 'Sesión inválida, expirada o ya rotada' },
          { status: 401 }
        );
      }

      if (rotated.kind === 'cookie') {
        return NextResponse.json(
          {
            success: true,
            sessionMode: 'opaque',
            expiresAt: rotated.expiresAt.toISOString(),
          },
          { headers: { 'Set-Cookie': buildSessionCookie(rotated.token, rotated.expiresAt) } }
        );
      }
      return NextResponse.json({
        success: true,
        sessionMode: 'opaque',
        token: rotated.token,
        expiresAt: rotated.expiresAt.toISOString(),
      });
    }

    // ============================================
    // Caso 2: JWT legacy → MIGRAR a sesión opaca (dual-mode, B5)
    // ============================================
    if (ctx.method === 'bearer-jwt') {
      // kind/platform opcionales en el body: el APK pide 'native',
      // la web (localStorage) migra a 'cookie'. Defaults sensatos.
      let kind: SessionKind = 'cookie';
      let platform: SessionPlatform = 'web';
      try {
        const body = (await request.json()) as {
          kind?: unknown;
          platform?: unknown;
        } | null;
        if (body?.kind === 'native') kind = 'native';
        if (body?.platform === 'android') platform = 'android';
      } catch {
        // Sin body / JSON inválido: defaults (cookie/web)
      }

      const created = await createSession({
        userId: ctx.userId,
        kind,
        platform,
      });

      if (kind === 'cookie') {
        return NextResponse.json(
          {
            success: true,
            sessionMode: 'opaque',
            expiresAt: created.expiresAt.toISOString(),
          },
          { headers: { 'Set-Cookie': buildSessionCookie(created.token, created.expiresAt) } }
        );
      }
      return NextResponse.json({
        success: true,
        sessionMode: 'opaque',
        token: created.token,
        expiresAt: created.expiresAt.toISOString(),
      });
    }

    // ============================================
    // Caso 3: initData → no hay sesión propia que rotar
    // ============================================
    return NextResponse.json(
      {
        error:
          'La initData no es una sesión rotatoria: canjéala por sesión propia en /api/auth/telegram/exchange',
      },
      { status: 401 }
    );
  } catch (error) {
    console.error('[AUTH] Error al rotar sesión:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
