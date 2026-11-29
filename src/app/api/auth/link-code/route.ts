// ============================================
// API: EMITIR CÓDIGO DE ENLACE WEB → APK (plan fase 1, bloques B1/B4 — PG-10)
// POST /api/auth/link-code
//
// Con sesión web válida (cookie opaca preferentemente; también acepta
// Bearer opaco o JWT legacy durante la migración) emite un código de
// un solo uso (60 s) ligado a esa sesión + el nonce generado por el
// shell de la APK. El retorno al shell navega a
// https://gestiondepalomares.cu/auth/complete?code=…&nonce=… (App Link
// verificado, bloque B4) y el APK canjea en /api/auth/exchange.
//
// Ni el JWT ni el token opaco viajan por URL: viaja el código.
//
// Body: { nonce: string }  (lo genera el shell: ≥8 chars)
// Response: { success: true, code: string, expiresIn: 60 }
//
// Rate limit: 10 códigos / 10 min por usuario (dbCheckRateLimit).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { dbCheckRateLimit } from '@/lib/rate-limit';
import { extractAuthContext } from '@/lib/auth';
import {
  createLinkCode,
  getSessionTokenFromBearer,
  getSessionTokenFromCookie,
  isAllowedWebOrigin,
  isValidLinkCodeNonce,
  LINK_CODE_TTL_S,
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

    // CSRF: la sesión viajó por cookie → verificar Origin
    if (ctx.method === 'cookie' && !isAllowedWebOrigin(request)) {
      return NextResponse.json(
        { error: 'Origin no permitido para operaciones con cookie' },
        { status: 403 }
      );
    }

    const rl = await dbCheckRateLimit(`link-code:${ctx.userId}`, 10, 10 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiados códigos. Espera antes de pedir otro.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    let body: { nonce?: unknown } | null = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Body JSON requerido' }, { status: 400 });
    }

    const nonce = typeof body?.nonce === 'string' ? body.nonce.trim() : '';
    if (!isValidLinkCodeNonce(nonce)) {
      return NextResponse.json(
        { error: 'nonce requerido (8-256 caracteres, lo genera el shell de la APK)' },
        { status: 400 }
      );
    }

    // Fila de sesión emisora (auditoría): solo si autenticó por sesión
    // opaca; con JWT legacy se registra null.
    const sessionToken =
      ctx.method === 'cookie'
        ? getSessionTokenFromCookie(request)
        : ctx.method === 'bearer-opaque'
          ? getSessionTokenFromBearer(request)
          : null;

    const { code } = await createLinkCode({
      userId: ctx.userId,
      sessionToken,
      nonce,
    });

    return NextResponse.json({
      success: true,
      code,
      expiresIn: LINK_CODE_TTL_S,
    });
  } catch (error) {
    console.error('[AUTH] Error emitiendo código de enlace:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
