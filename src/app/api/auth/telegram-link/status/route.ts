// ============================================
// API: /api/auth/telegram-link/status - Polling del login web (v4.6.0)
// ============================================
// GET ?code=AB3D7K  (sin auth — es el canal del dispositivo que
// aún no tiene sesión; no expone nada más allá del estado del código)
//
// El navegador/APK hace polling ligero (3.5 s en la UI). Respuestas:
//   200 { status:'pending', expiresAt }        → seguir esperando
//   200 { status:'expired' }                   → caducó: pedir otro
//   200 { status:'invalid' }                   → no existe / malformado
//                                                / ya fue entregado
//   200 { status:'linked', token, user }       → ¡sesión lista! La
//        respuesta completa se entrega UNA sola vez: la fila se
//        borra al entregarla (un reintento de red tras recibir el
//        token obligaría a generar otro código — aceptable y raro).
//   400 / 429 / 500
//
// El JWT entregado es IDÉNTICO al de Google/QvaPay (30 días,
// {userId, tv}, revocable): las rutas API no distinguen origen.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';
import { checkTelegramLinkStatusRateLimit, getClientIP } from '@/lib/rate-limit';
import { normalizeLinkCode } from '@/lib/telegram-link-server';
import { buildSessionCookie, createSession } from '@/lib/session';

export async function GET(request: NextRequest) {
  try {
    // Rate limit por IP: 240/10 min — el polling legítimo (~171
    // llamadas en los 10 min de vida del código) cabe holgado y no
    // roba presupuesto del límite global.
    const clientIP = getClientIP(request);
    const rateLimit = checkTelegramLinkStatusRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { status: 'invalid', error: 'Demasiadas consultas' },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    const raw = request.nextUrl.searchParams.get('code');
    const code = normalizeLinkCode(raw);
    if (!code) {
      return NextResponse.json({ status: 'invalid' }, { status: 400 });
    }

    const row = await db.telegramLinkCode.findUnique({ where: { code } });
    if (!row) {
      // Desconocido, ya entregado (borrado) o limpiado: mismo estado
      // genérico — el polling no distingue ni enumera.
      return NextResponse.json({ status: 'invalid' });
    }

    // Caducado sin confirmar
    if (row.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ status: 'expired' });
    }

    // Todavía esperando confirmación desde el bot
    if (!row.consumedAt || !row.userId) {
      return NextResponse.json({ status: 'pending', expiresAt: row.expiresAt.toISOString() });
    }

    // Confirmado: resolver la cuenta y emitir la sesión
    const user = await db.user.findUnique({
      where: { id: row.userId },
      select: {
        id: true,
        username: true,
        loftName: true,
        loftPhoto: true,
        location: true,
        tipsCompleted: true,
        telegramId: true,
        qvaPayUsername: true,
        tokenVersion: true,
      },
    });
    if (!user) {
      // Cuenta borrada tras confirmar (caso extremo): el código muere
      await db.telegramLinkCode.deleteMany({ where: { code } }).catch(() => {});
      return NextResponse.json({ status: 'invalid' });
    }

    const token = createJWT({ userId: user.id, tv: user.tokenVersion ?? 0 }, 30);

    // GATE atómico — deleteMany decide la carrera entre polls
    // concurrentes: SOLO el que borra la fila (count=1) emite el JWT;
    // los demás reciben 'pending' (y el siguiente ciclo ya no ve la
    // fila). Sin doble entrega de sesión (mismo patrón que F5).
    const claimed = await db.telegramLinkCode.deleteMany({ where: { code } });
    if (claimed.count === 0) {
      // Otro poll concurrente ganó la entrega: sin segundo JWT
      return NextResponse.json({ status: 'pending' });
    }

    // B2 (plan fase 1, PG-05): el login web «Continuar con Telegram»
    // también emite la sesión propia opaca como cookie HttpOnly (este
    // endpoint es el 4º emisor de sesión web). El JWT legacy sigue en
    // el body por compatibilidad con la APK durante la migración.
    const session = await createSession({
      userId: user.id,
      kind: 'cookie',
      platform: 'web',
    });

    return NextResponse.json(
      {
        status: 'linked',
        token,
        user: {
          id: user.id,
          username: user.username,
          loftName: user.loftName,
          loftPhoto: user.loftPhoto,
          location: user.location,
          tipsCompleted: user.tipsCompleted,
          telegramId: user.telegramId,
          qvaPayUsername: user.qvaPayUsername,
        },
      },
      {
        headers: { 'Set-Cookie': buildSessionCookie(session.token, session.expiresAt) },
      }
    );
  } catch (error) {
    console.error('[TELEGRAM-LINK] Error consultando estado:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
