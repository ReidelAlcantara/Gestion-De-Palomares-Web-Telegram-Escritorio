// ============================================
// API: /api/auth/google/callback - login_uri del modo redirect de GIS
// ============================================
// v4.2.0: el botón "Continuar con Google" usa ux_mode 'redirect'
// (antes popup + postMessage, que se quedaba colgado tras el
// consentimiento en WebViews y navegadores con ventanas emergentes
// bloqueadas). Con redirect, tras elegir cuenta y aceptar, Google
// REDIRIGE el navegador a esta ruta con un POST form-urlencoded:
//
//   credential    → el ID token (JWT firmado por Google)
//   g_csrf_token  → token anti-CSRF (doble submit: cookie + body)
//
// Verificación obligatoria (docs de Google Identity Services):
//   cookie g_csrf_token === campo g_csrf_token del body.
// Después: mismo pipeline que /api/auth/google (verificación del
// ID token + resolución de cuenta) y redirección 303 a la app con
// el token de sesión en el fragment de la URL (#palomagest-token=…)
// — el fragment NUNCA viaja al servidor (ni queda en logs/access
// history del servidor), solo en el navegador.
//
// La app lo consume en AuthProvider (bootstrap por hash) y, si el
// WebView es la APK (sin puente Capacitor en este origen), lo
// reenvía al shell local por deep link palomagest://auth.
//
// REQUISITO (Google Cloud Console, una sola vez):
//   esta URL debe figurar como "Authorized redirect URI" del
//   OAuth Client: https://gestiondepalomares.cu/api/auth/google/callback
//   (ver docs/google-auth-setup.md).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { createJWT } from '@/lib/auth';
import { checkGoogleLoginRateLimit, getClientIP } from '@/lib/rate-limit';
import { resolveGoogleAccount, verifyGoogleIdToken } from '@/lib/google-auth-server';
import { buildSessionCookie, createSession } from '@/lib/session';

/** Redirige a la app con un error legible (el login lo muestra). */
function redirectError(request: NextRequest, message: string): NextResponse {
  const url = new URL('/', request.nextUrl.origin);
  url.hash = `palomagest-auth-error=${encodeURIComponent(message)}`;
  return NextResponse.redirect(url, 303);
}

export async function POST(request: NextRequest) {
  const clientId = process.env.GOOGLE_CLIENT_ID;

  // Modo dormante: sin credenciales no hay flujo posible
  if (!clientId) {
    return redirectError(request, 'Autenticación con Google no configurada');
  }

  try {
    // Rate limiting por IP antes de tocar el form
    const clientIP = getClientIP(request);
    const rateLimit = await checkGoogleLoginRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return redirectError(
        request,
        `Demasiados intentos. Reintenta en ${rateLimit.retryAfter ?? 60} segundos`
      );
    }

    // Google envía application/x-www-form-urlencoded
    const form = await request.formData().catch(() => null);
    if (!form) {
      return redirectError(request, 'Respuesta de Google inválida');
    }

    const credential = String(form.get('credential') ?? '');
    const bodyCsrf = String(form.get('g_csrf_token') ?? '');
    const cookieCsrf = request.cookies.get('g_csrf_token')?.value ?? '';

    // Doble submit CSRF (obligatorio según la spec de GIS)
    if (!credential || !bodyCsrf || !cookieCsrf || bodyCsrf !== cookieCsrf) {
      return redirectError(request, 'Verificación anti-CSRF fallida');
    }

    // Pipeline idéntico al POST /api/auth/google
    let info;
    try {
      info = await verifyGoogleIdToken(credential);
    } catch (verificationError) {
      const message =
        verificationError instanceof Error ? verificationError.message : 'Token inválido';
      console.warn('[AUTH-GOOGLE-CB] Token rechazado:', message);
      return redirectError(request, message);
    }

    const account = await resolveGoogleAccount(info);

    // B2 (plan fase 1, PG-05): el redirect entrega DOS transportes a la
    // vez: la cookie HttpOnly de la sesión opaca (Set-Cookie sobre la
    // propia respuesta 303 — el navegador la guarda antes de seguir la
    // redirección, el JS jamás la toca) y el JWT legacy en el fragment
    // (compatibilidad con la APK, que aún recibe la sesión por deep
    // link — se retira en B6). El cliente web que soporte cookie deja
    // de persistir el token del fragment.
    const session = await createSession({
      userId: account.userId,
      kind: 'cookie',
      platform: 'web',
    });

    const token = createJWT(
      { userId: account.userId, email: account.email, tv: account.tokenVersion },
      30
    );

    // 303 = POST→GET: el navegador aterriza en la app con el token
    // en el fragment (nunca en query string)
    const url = new URL('/', request.nextUrl.origin);
    url.hash = `palomagest-token=${encodeURIComponent(token)}`;
    return NextResponse.redirect(url, {
      status: 303,
      headers: { 'Set-Cookie': buildSessionCookie(session.token, session.expiresAt) },
    });
  } catch (error) {
    console.error('Error en callback de Google:', error);
    return redirectError(request, 'Error interno del servidor');
  }
}

// Por si algún intermediario convierte el POST en GET (o el usuario
// pega la URL a mano): aterrizar en la app sin token (login normal).
export async function GET(request: NextRequest) {
  return NextResponse.redirect(new URL('/', request.nextUrl.origin), 303);
}
