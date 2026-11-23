// ============================================
// API: /api/auth/qvapay-link/status - Polling de vinculación (F5)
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
// El JWT entregado es IDÉNTICO al de Google/Telegram (30 días,
// {userId, tv}, revocable): las 67 rutas API no distinguen origen.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';
import { checkQvaPayLinkStatusRateLimit, getClientIP } from '@/lib/rate-limit';
import { normalizeLinkCode } from '@/lib/qvapay-link-server';

export async function GET(request: NextRequest) {
  try {
    // Rate limit por IP: 240/10 min — el polling legítimo (~171
    // llamadas en los 10 min de vida del código) cabe holgado y no
    // roba presupuesto del límite global (criterio F5).
    const clientIP = getClientIP(request);
    const rateLimit = checkQvaPayLinkStatusRateLimit(clientIP);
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

    const row = await db.qvaPayLinkCode.findUnique({ where: { code } });
    if (!row) {
      // Desconocido, ya entregado (borrado) o limpiado: mismo estado
      // genérico — el polling no distingue ni enumera.
      return NextResponse.json({ status: 'invalid' });
    }

    // Caducado sin confirmar
    if (row.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ status: 'expired' });
    }

    // Todavía esperando confirmación desde la mini-app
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
      await db.qvaPayLinkCode.deleteMany({ where: { code } }).catch(() => {});
      return NextResponse.json({ status: 'invalid' });
    }

    const token = createJWT({ userId: user.id, tv: user.tokenVersion ?? 0 }, 30);

    // v4.3.1 (hallazgo del informe — dos JWT): la entrega de la sesión
    // usa un GATE atómico — deleteMany decide la carrera entre polls
    // concurrentes: SOLO el que borra la fila (count=1) emite el JWT;
    // los demás reciben 'pending' (y el siguiente ciclo ya no ve la
    // fila). Antes: find→JWT→delete permitía que DOS polls leyeran la
    // fila confirmada y cada uno emitiera un JWT válido distinto.
    const claimed = await db.qvaPayLinkCode.deleteMany({ where: { code } });
    if (claimed.count === 0) {
      // Otro poll concurrente ganó la entrega: sin segundo JWT
      return NextResponse.json({ status: 'pending' });
    }

    return NextResponse.json({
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
    });
  } catch (error) {
    console.error('[QVAPAY-LINK] Error consultando estado:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
