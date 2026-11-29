// ============================================
// API: /api/auth/qvapay - Login mini-app QvaPay (F3)
// ============================================
// POST { initData, create? }
//
//   initData : query string firmada que devuelve el puente
//              QvaPay.auth.requestLogin({ scopes: ['profile'] })
//              (docs /docs/miniapps/identity).
//   create   : sondeo (ausente/false) → solo resuelve si la identidad
//              ya tiene cuenta; la respuesta 'unlinked' permite a la
//              UI preguntar "¿crear cuenta nueva o ya tienes una?"
//              antes de materializar nada. create:true → creación
//              definitiva de la cuenta si no existe.
//
// Respuestas:
//   200 { success:true, token, user, isNewAccount }  → sesión JWT 30 d
//   200 { success:false, status:'unlinked' }         → identidad nueva
//   400/401/429/503/500 según el fallo (ver abajo).
//
// SEGURIDAD (espejo de /api/auth/google):
// - Rate limit 10/15 min por IP (checkQvaPayLoginRateLimit).
// - El init_data NUNCA se confía por venir del cliente: la firma
//   HMAC, el app_uuid (anti-spoofing), la frescura del auth_date y
//   el nonce (anti-replay) se validan en verifyQvaPayInitData.
// - El nonce se quema SOLO en la llamada definitiva (create:true);
//   el sondeo usa registerNonce:false para que el MISMO init_data
//   sirva en la confirmación (ver comentario en src/lib/qvapay.ts).
// - Sesión JWT idéntica a Google/Telegram: 30 días, revocable con
//   tokenVersion (/api/auth/revoke-tokens).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { createJWT } from '@/lib/auth';
import { checkQvaPayLoginRateLimit, getClientIP } from '@/lib/rate-limit';
import { verifyQvaPayInitData } from '@/lib/qvapay';
import { resolveQvaPayAccount } from '@/lib/qvapay-auth-server';
import { buildSessionCookie, createSession } from '@/lib/session';

export async function POST(request: NextRequest) {
  try {
    // Modo dormante: sin secretos de App configurados no se autentica
    // a nadie (la mini-app no está desplegada como producto todavía).
    const appSecret = process.env.QVAPAY_APP_SECRET;
    const appUuid = process.env.QVAPAY_APP_UUID || process.env.QVAPAY_APP_ID;
    if (!appSecret || !appUuid) {
      return NextResponse.json(
        { error: 'Autenticación con QvaPay no configurada', configured: false },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { initData, create } = body;

    if (!initData || typeof initData !== 'string') {
      return NextResponse.json({ error: 'initData de QvaPay requerido' }, { status: 400 });
    }
    if (create !== undefined && typeof create !== 'boolean') {
      return NextResponse.json({ error: 'Parámetro create inválido' }, { status: 400 });
    }

    // Rate limiting por IP (mismo presupuesto que el resto de auth)
    const clientIP = getClientIP(request);
    const rateLimit = await checkQvaPayLoginRateLimit(clientIP);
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

    // Verificación completa del init_data. El sondeo (create falsy)
    // no quema el nonce: la llamada definitiva reutiliza el mismo
    // init_data que el usuario ya autorizó con requestLogin.
    const isFinalCall = create === true;
    const identity = verifyQvaPayInitData(initData, { registerNonce: isFinalCall });
    if (!identity) {
      console.warn('[AUTH-QVAPAY] init_data rechazado (firma/app_uuid/auth_date/nonce)');
      return NextResponse.json(
        { error: 'Datos de autenticación de QvaPay inválidos o expirados' },
        { status: 401 }
      );
    }

    // Resolver cuenta (login / sondeo / creación)
    const account = await resolveQvaPayAccount(identity, { create: isFinalCall });

    if (!account) {
      // Sondeo: identidad válida pero sin cuenta en PalomaGest. La UI
      // muestra la elección (crear nueva vs ya tengo cuenta) y repite
      // la llamada con create:true. No se revela nada sensible: solo
      // que ese qvaPayUuid no está registrado.
      return NextResponse.json({
        success: false,
        status: 'unlinked',
        qvaPayUsername: identity.user.username || null,
      });
    }

    // B2 (plan fase 1, PG-05): además del JWT legacy en el body —
    // compatibilidad con clientes desplegados y fallback documentado
    // del webview de QvaPay si no persistiera cookies — se emite la
    // sesión propia opaca como cookie '__Host-' HttpOnly sobre ESTE
    // mismo origen (la mini-app sirve la app desde aquí). El token del
    // body queda como transporte alternativo (mismo backend, dos
    // transportes: plan §5, riesgo «webview sin cookies»).
    const session = await createSession({
      userId: account.userId,
      kind: 'cookie',
      platform: 'qvapay',
    });

    // Sesión JWT idéntica a la de Google: 30 días, revocable con
    // tokenVersion (bump en /api/auth/revoke-tokens). Sin email: la
    // identidad de QvaPay es el uuid (dentro del usuario en BD).
    const token = createJWT(
      { userId: account.userId, tv: account.tokenVersion },
      30
    );

    return NextResponse.json(
      {
        success: true,
        token,
        isNewAccount: account.isNewAccount,
        user: {
          id: account.userId,
          username: account.username,
          loftName: account.loftName,
          location: account.location,
          tipsCompleted: account.tipsCompleted,
          telegramId: account.telegramId,
          qvaPayUsername: account.qvaPayUsername,
        },
      },
      {
        headers: { 'Set-Cookie': buildSessionCookie(session.token, session.expiresAt) },
      }
    );
  } catch (error) {
    console.error('Error en login QvaPay:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
