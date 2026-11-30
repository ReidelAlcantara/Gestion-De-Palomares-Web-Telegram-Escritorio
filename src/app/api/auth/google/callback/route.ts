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
// ID token + resolución de cuenta) y redirección 303 a la app.
//
// B6 (teardown, plan fase 1 — PG-05/PG-10): el JWT YA NO viaja por
// la URL (ni fragment ni query). La sesión vuelve SOLO como cookie
// HttpOnly (Set-Cookie sobre la propia 303 — el navegador la guarda
// antes de seguir la redirección, el JS jamás la toca). El redirect
// lleva:
//   - #auth-return=google: marcador NO sensible (fragment) que
//     fuerza la plataforma 'web' del arranque (la cookie es ilegible
//     para detectPlatform) y se limpia de la barra.
//   - ?shell-nonce=… (eco): SOLO si el login_uri lo traía (lo anexa el
//     shell de la APK al botón — Google conserva el query al volver).
//     El webview de la APK (que corre en este origen público sin
//     compartir localStorage con el shell) lo necesita para pedir el
//     link-code y devolver la sesión al shell por App Link verificado.
//     Se hace eco solo con formato válido (8-256 chars).
//
// REQUISITO (Google Cloud Console, una sola vez):
//   esta URL debe figurar como "Authorized redirect URI" del
//   OAuth Client: https://gestiondepalomares.cu/api/auth/google/callback
//   (ver docs/google-auth-setup.md).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkGoogleLoginRateLimit, getClientIP } from '@/lib/rate-limit';
import { resolveGoogleAccount, verifyGoogleIdToken } from '@/lib/google-auth-server';
import { buildSessionCookie, createSession, isValidLinkCodeNonce } from '@/lib/session';

/** Marcador del retorno de Google (fragment, no sensible — B6). */
const AUTH_RETURN_MARK = 'auth-return=google';

/**
 * Nombre del parámetro de entrada con el nonce del shell (B4).
 * Igual a SHELL_NONCE_PARAM de src/lib/api.ts (el botón de Google del
 * shell lo anexa al login_uri; se repite literal aquí para no importar
 * el módulo cliente en una ruta de servidor).
 */
const SHELL_NONCE_PARAM = 'shell-nonce';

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

    // B2/B6 (plan fase 1, PG-05/PG-10): la sesión viaja SOLO como cookie
    // HttpOnly de la sesión opaca (Set-Cookie sobre la propia 303) — ni
    // el JWT ni el token opaco vuelven a viajar por URL, fragment o
    // deep link. El webview de la APK devuelve la sesión al shell por
    // link-code + App Link verificado (B4); el navegador web simplemente
    // aterriza con sesión.
    const session = await createSession({
      userId: account.userId,
      kind: 'cookie',
      platform: 'web',
    });

    // 303 = POST→GET: aterrizar en la app SIN credenciales en la URL —
    // solo el marcador del retorno (fragment) y, si venía, el eco del
    // nonce del shell (query) para el flujo del link-code.
    const url = new URL('/', request.nextUrl.origin);
    const shellNonce = request.nextUrl.searchParams.get(SHELL_NONCE_PARAM);
    if (shellNonce && isValidLinkCodeNonce(shellNonce)) {
      url.searchParams.set(SHELL_NONCE_PARAM, shellNonce);
    }
    url.hash = AUTH_RETURN_MARK;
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
// pega la URL a mano): aterrizar en la app sin marcador (login normal).
export async function GET(request: NextRequest) {
  return NextResponse.redirect(new URL('/', request.nextUrl.origin), 303);
}
