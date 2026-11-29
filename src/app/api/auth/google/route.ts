// ============================================
// API: /api/auth/google - Login / Registro con Google
// ============================================
// POST { credential } donde credential es el ID token (JWT) que
// emite Google Identity Services. La verificación y resolución de
// cuenta viven en src/lib/google-auth-server.ts (compartidas con
// /api/auth/google/callback, el login_uri del modo redirect).
//
// Flujo de la app:
//   - Botón GIS con ux_mode 'redirect': el POST del credential llega
//     a /api/auth/google/callback (Google redirige el navegador ahí
//     con un POST form-urlencoded + cookie g_csrf_token). Esta ruta
//     queda como endpoint clásico para el callback JS (popup/fedcm)
//     y para integraciones programáticas.
//
// SEGURIDAD:
// - Rate limit 10/15min por IP (checkGoogleLoginRateLimit)
// - El token NO se confía jamás solo por venir del cliente: la firma
//   la valida Google y aud/iss/email_verified los validamos nosotros.
// - Account linking solo con email VERIFICADO por Google (email_verified).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { createJWT } from '@/lib/auth';
import { checkGoogleLoginRateLimit, getClientIP } from '@/lib/rate-limit';
import { resolveGoogleAccount, verifyGoogleIdToken } from '@/lib/google-auth-server';
import { buildSessionCookie, createSession } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;

    // Modo dormante: sin credenciales configuradas no se autentica a
    // nadie (el botón ni siquiera se muestra en el frontend).
    if (!clientId) {
      return NextResponse.json(
        { error: 'Autenticación con Google no configurada', configured: false },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { credential } = body;

    if (!credential || typeof credential !== 'string') {
      return NextResponse.json({ error: 'Credencial de Google requerida' }, { status: 400 });
    }

    // Rate limiting por IP (mismo presupuesto que el resto de auth)
    const clientIP = getClientIP(request);
    const rateLimit = await checkGoogleLoginRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos de login. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    // Verificación completa del ID token (firma por Google + claims por nosotros)
    let info;
    try {
      info = await verifyGoogleIdToken(credential);
    } catch (verificationError) {
      const message =
        verificationError instanceof Error ? verificationError.message : 'Token inválido';
      console.warn('[AUTH-GOOGLE] Token rechazado:', message);
      return NextResponse.json({ error: message }, { status: 401 });
    }

    // Resolver cuenta (login / linking / creación)
    const account = await resolveGoogleAccount(info);

    // B2 (plan fase 1, PG-05): además del JWT legacy en el body —
    // compatibilidad con APK y clientes ya desplegados — se emite la
    // sesión propia opaca y viaja como cookie '__Host-' HttpOnly: el
    // navegador la guarda, el JS NUNCA la toca y un XSS ya no puede
    // leer ni exfiltrar la credencial. El cliente que soporte cookie
    // deja de persistir el token (dual-mode hasta B6).
    const session = await createSession({
      userId: account.userId,
      kind: 'cookie',
      platform: 'web',
    });

    // Sesión JWT idéntica a la de telegram: 30 días, revocable
    // con tokenVersion (bump en /api/auth/revoke-tokens)
    const token = createJWT(
      { userId: account.userId, email: account.email, tv: account.tokenVersion },
      30
    );

    return NextResponse.json(
      {
        success: true,
        token,
        user: {
          id: account.userId,
          username: account.username,
          loftName: account.loftName,
          location: account.location,
          tipsCompleted: account.tipsCompleted,
          telegramId: account.telegramId,
        },
      },
      {
        // La cookie HttpOnly de la sesión opaca (B2) — Max-Age = TTL
        // deslizante de 7 días; el servidor la renueva en cada uso.
        headers: { 'Set-Cookie': buildSessionCookie(session.token, session.expiresAt) },
      }
    );
  } catch (error) {
    console.error('Error en login Google:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
