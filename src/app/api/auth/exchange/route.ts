// ============================================
// API: CANJEAR CÓDIGO → TOKEN NATIVO (plan fase 1, bloques B1/B4 — PG-10)
// POST /api/auth/exchange
//
// Body: { code: string, nonce: string }
//
// Canje del código de un solo uso (emitido por /api/auth/link-code con
// la sesión web del usuario) por un token de sesión NATIVO para el
// shell de la APK. Un solo uso, 60 s de vida, eco de nonce verificado
// (timing-safe) y consumo atómico bajo advisory lock. El código se
// quema en CUALQUIER intento con código vivo — también con nonce
// erróneo (fail-closed: un código interceptado sin su nonce no sirve
// ni como oráculo para tantear).
//
// Response: { success: true, sessionMode: 'opaque', token, expiresAt }
//
// Rate limit: 10 canjes / 15 min por IP (dbCheckRateLimit).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { dbCheckRateLimit, getClientIP } from '@/lib/rate-limit';
import { consumeLinkCode, createSession, type LinkCodeConsumeStatus } from '@/lib/session';

/** Mensajes de error por causa (reason sanitizado, sin PII). */
const CONSUME_ERRORS: Record<Exclude<LinkCodeConsumeStatus, 'ok'>, string> = {
  'invalid-code': 'Código de enlace inválido',
  consumed: 'El código ya fue utilizado (es de un solo uso)',
  expired: 'El código expiró (vida de 60 s): pide uno nuevo desde la web',
  'nonce-mismatch': 'Nonce incorrecto: el código no corresponde a este shell',
};

export async function POST(request: NextRequest) {
  try {
    const clientIP = getClientIP(request);
    const rl = await dbCheckRateLimit(`link-exchange:${clientIP}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Espera antes de reintentar.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    let body: { code?: unknown; nonce?: unknown } | null = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Body JSON requerido' }, { status: 400 });
    }

    const { code, nonce } = body ?? {};
    if (typeof code !== 'string' || !code || typeof nonce !== 'string' || !nonce) {
      return NextResponse.json(
        { error: 'code y nonce son obligatorios' },
        { status: 400 }
      );
    }

    // ============================================
    // Canje atómico: código vivo + eco de nonce → userId
    // ============================================
    const outcome = await consumeLinkCode(code, nonce);

    if (outcome.status !== 'ok') {
      return NextResponse.json(
        { error: CONSUME_ERRORS[outcome.status], reason: outcome.status },
        { status: 401 }
      );
    }

    // ============================================
    // Emitir la sesión NATIVA para el shell del APK
    // (family nueva: el login por código abre familia propia)
    // ============================================
    const session = await createSession({
      userId: outcome.userId,
      kind: 'native',
      platform: 'android',
    });

    return NextResponse.json({
      success: true,
      sessionMode: 'opaque',
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('[AUTH] Error canjeando código de enlace:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
