// ============================================
// API: CANJE INITDATA → SESIÓN PROPIA (plan fase 1, bloques B1/B3 — PG-06)
// POST /api/auth/telegram/exchange
//
// Body: { initData: string, intent: 'web' | 'native', deviceLabel?: string }
//
// Canje de UNA vía: la initData firmada de Telegram (ventana vigente)
// se valida UNA sola vez aquí y se sustituye por una sesión propia
// (cookie HttpOnly para el webview / token nativo para el APK). A
// partir de ahí la initData deja de viajar en cada request — su
// ventana de 7 días pasa a importar SOLO en el momento del canje.
//
// Lógica de usuario idéntica a /api/auth/telegram (fuente única de
// validación: lib/telegram-initdata).
//
// Response (web):    { success, user, sessionMode:'opaque' } + Set-Cookie
// Response (native): { success, user, sessionMode:'opaque', token, expiresAt }
//
// Rate limit: 10 canjes / 15 min por IP (dbCheckRateLimit atómico —
// mismo presupuesto que google/qvapay login).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { dbCheckRateLimit, getClientIP } from '@/lib/rate-limit';
import {
  validateInitData,
  initdataRejectionHint,
  type InitDataRejectionReason,
} from '@/lib/telegram-initdata';
import { buildSessionCookie, createSession } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    // Rate limit por IP con el limitador ATÓMICO de BD (los endpoints
    // nuevos de auth no usan el best-effort por instancia).
    const clientIP = getClientIP(request);
    const rl = await dbCheckRateLimit(`tg-exchange:${clientIP}`, 10, 15 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Espera antes de reintentar.' },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    let body: { initData?: unknown; intent?: unknown; deviceLabel?: unknown } | null = null;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Body JSON requerido' }, { status: 400 });
    }

    const { initData, intent = 'web', deviceLabel } = body ?? {};
    if (!initData || typeof initData !== 'string') {
      return NextResponse.json(
        { error: 'Faltan datos de autenticación (initData)' },
        { status: 400 }
      );
    }
    if (intent !== 'web' && intent !== 'native') {
      return NextResponse.json(
        { error: "intent debe ser 'web' o 'native'" },
        { status: 400 }
      );
    }

    // ============================================
    // Validar la initData (fuente única: lib/telegram-initdata)
    // ============================================
    const validated = validateInitData(initData);
    if (!validated.ok) {
      console.error(
        `[AUTH] initData de Telegram rechazada en exchange (${validated.reason}) — ` +
          initdataRejectionHint(validated.reason)
      );
      return NextResponse.json(
        {
          error:
            'Tu sesión de Telegram no es válida o expiró. Cierra y vuelve a abrir la mini-app ' +
            'desde el bot e inténtalo de nuevo.',
          reason: validated.reason satisfies InitDataRejectionReason,
        },
        { status: 401 }
      );
    }
    if (!validated.user?.id) {
      return NextResponse.json(
        { error: 'No se encontraron datos de usuario válidos en initData' },
        { status: 401 }
      );
    }

    // ============================================
    // Upsert del usuario (misma lógica que /api/auth/telegram:
    // el canje NO toca datos de perfil — solo garantiza la fila)
    // ============================================
    const telegramId = validated.user.id.toString();
    const defaultUsername =
      validated.user.username ||
      validated.user.firstName ||
      `Usuario_${telegramId.slice(-4)}`;

    const user = await db.user.upsert({
      where: { telegramId },
      update: {},
      create: {
        telegramId,
        username: defaultUsername.trim(),
        loftName: null,
        location: null,
        // v4.0.0: SIN foto automática de Telegram
        loftPhoto: null,
        isDarkMode: false,
        reducedMotion: false,
        tipsCompleted: false,
      },
    });

    // ============================================
    // Crear la sesión propia (canje de una vía)
    // ============================================
    const session = await createSession({
      userId: user.id,
      kind: intent === 'native' ? 'native' : 'cookie',
      platform: 'telegram',
      deviceLabel: typeof deviceLabel === 'string' ? deviceLabel : null,
    });

    const userPayload = {
      id: user.id,
      telegramId: user.telegramId,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      loftPhoto: user.loftPhoto,
      tipsCompleted: user.tipsCompleted,
    };

    if (intent === 'web') {
      return NextResponse.json(
        {
          success: true,
          user: userPayload,
          sessionMode: 'opaque',
        },
        { headers: { 'Set-Cookie': buildSessionCookie(session.token, session.expiresAt) } }
      );
    }
    return NextResponse.json({
      success: true,
      user: userPayload,
      sessionMode: 'opaque',
      token: session.token,
      expiresAt: session.expiresAt.toISOString(),
    });
  } catch (error) {
    console.error('[AUTH] Error en canje initData → sesión:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
