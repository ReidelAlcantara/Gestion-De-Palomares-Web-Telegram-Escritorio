// ============================================
// UTILIDADES DE AUTENTICACIÓN - PalomaGest
// Cadena de autenticación de las API routes:
// SOLO la sesión propia opaca de la fase 1
// (cookie HttpOnly o Bearer nativo) — plan
// docs/plan-fase1-sesiones.md, teardown B6.
// Además firma/verifica los JWT legacy que la
// ventana de migración aún canjea en
// /api/auth/refresh (verifyJWT, PG-07).
// ============================================

import { createHmac, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import {
  getSessionTokenFromBearer,
  getSessionTokenFromCookie,
  isAllowedWebOrigin,
  validateSession,
} from '@/lib/session';

// ============================================
// Secreto JWT (v4.9.0, PG-08 — auditoría 2026-11-28)
// ============================================
// AHORA: AUTH_JWT_SECRET propio del dominio de sesión. Si no está
// definido se degrada a LICENSE_SECRET_SEED (migración suave: las
// sesiones emitidas con la semilla siguen válidas; al configurar
// AUTH_JWT_SECRET en Vercel con el MISMO valor inicial no se corta a
// nadie, y después puede rotarse de forma independiente de las
// licencias). Dominios criptográficos separados: licencias, cron y
// firmas de sesión ya no comparten semilla por diseño.
const JWT_SECRET = process.env.AUTH_JWT_SECRET || process.env.LICENSE_SECRET_SEED;
if (!JWT_SECRET) {
  throw new Error(
    'AUTH_JWT_SECRET (o LICENSE_SECRET_SEED como respaldo) es obligatorio para firmar JWT de sesión'
  );
}
// Aserción de tipo: después del throw arriba, JWT_SECRET es string (no undefined)
const JWT_SECRET_STRING: string = JWT_SECRET;

// v4.9.0 (PG-08): rechazo explícito de placeholders conocidos en
// RUNTIME de producción (NO en build: el CI compila con semillas
// dummy y el módulo se importa durante el prerender — un throw rompería
// el build; los placeholders del ejemplo nunca deben llegar a prod).
const KNOWN_WEAK_SECRETS = new Set([
  'tu-semilla-secreta-muy-segura-aqui-2025', // .env.example
  'ci-dummy-seed-for-build-only', // CI (solo build)
  'changeme',
  'secret',
  'test',
]);
if (
  process.env.NODE_ENV === 'production' &&
  process.env.VERCEL === '1' &&
  (KNOWN_WEAK_SECRETS.has(JWT_SECRET_STRING) || JWT_SECRET_STRING.length < 32)
) {
  console.error(
    '[AUTH] El secreto de firma JWT es débil (placeholder conocido o <32 chars). ' +
      'Configura AUTH_JWT_SECRET en Vercel con un valor aleatorio de 32+ caracteres. ' +
      'Las sesiones firmadas con este secreto NO son seguras.'
  );
}

// ============================================
// Crear token JWT simple (HMAC-SHA256)
// ============================================
// B6 (teardown, plan fase 1): NINGUNA ruta emite ya JWT — los emisores
// de sesión devuelven el TOKEN OPACO de la sesión propia. Esta función
// queda para los TESTS (fabricar tokens legacy que /api/auth/refresh
// canjea y que verifyJWT debe rechazar correctamente).
export function createJWT(payload: Record<string, unknown>, expiresInDays = 30): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (expiresInDays * 24 * 60 * 60);

  const fullPayload = { ...payload, iat: now, exp };

  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');

  const signature = createHmac('sha256', JWT_SECRET_STRING)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  return `${headerB64}.${payloadB64}.${signature}`;
}

// ============================================
// Comparación timing-safe de firmas/base64url
// (evita timing attacks en la verificación del JWT)
// ============================================
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ============================================
// Verificar y decodificar token JWT
// v4.9.0 (PG-07, auditoría 2026-11-28): contrato ESTRICTO de claims.
// ANTES solo se rechazaba si exp era truthy Y pasado — un token firmado
// SIN exp (o con exp string/Infinity/null) pasaba como válido para
// siempre. AHORA el verificador exige el contrato completo del token:
//   - exp: entero finito OBLIGATORIO y en el futuro
//   - iat: si viene, entero finito (y no en el futuro + margen)
//   - userId: cadena no vacía (el claim que consume el canje)
//   - tv: si viene, número finito (revocación)
//   - header: alg HS256 exacto (la firma se verifica igual, pero el
//     contrato del token se valida expresamente)
//
// B6 (teardown): el Bearer JWT legacy YA NO autentica NINGUNA ruta —
// su único uso vigente es el CANJE de migración de /api/auth/refresh
// (legacy → sesión opaca), durante toda la ventana en la que las APK
// viejas se actualicen. Ahí este contrato estricto es el que decide.
// ============================================
export function verifyJWT(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, signature] = parts;

    // Header: el verificador solo acepta el algoritmo que usa para
    // verificar (HS256). Un header con otro alg ya fallaría la firma,
    // pero el rechazo explícito documenta el contrato.
    let header: { alg?: unknown; typ?: unknown };
    try {
      header = JSON.parse(Buffer.from(headerB64, 'base64url').toString());
    } catch {
      return null;
    }
    if (header.alg !== 'HS256') return null;

    const expectedSignature = createHmac('sha256', JWT_SECRET_STRING)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    // Comparación timing-safe (antes era `!==`, vulnerable a timing attacks)
    if (!safeEqual(signature, expectedSignature)) return null;

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());
    } catch {
      return null;
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;

    // exp OBLIGATORIO: entero finito y en el futuro
    const exp = payload.exp;
    if (typeof exp !== 'number' || !Number.isInteger(exp) || !Number.isFinite(exp)) return null;
    const nowSec = Math.floor(Date.now() / 1000);
    if (exp <= nowSec) return null;

    // iat (si viene): entero finito, no absurdamente en el futuro
    // (margen de 60 s por relojes rezagados)
    const iat = payload.iat;
    if (iat !== undefined) {
      if (typeof iat !== 'number' || !Number.isInteger(iat) || !Number.isFinite(iat)) return null;
      if (iat > nowSec + 60) return null;
    }

    // userId: cadena no vacía (claim que consume el canje de migración)
    const userId = payload.userId;
    if (typeof userId !== 'string' || userId.length === 0 || userId.length > 128) return null;

    // tv (revocación): si viene, número finito
    const tv = payload.tv;
    if (tv !== undefined && (typeof tv !== 'number' || !Number.isFinite(tv))) return null;

    return payload;
  } catch {
    return null;
  }
}

// ============================================
// Extraer el contexto de autenticación de la request
// (plan fase 1 — teardown B6: SOLO sesión propia opaca)
//
// Cadena de métodos, EN ORDEN:
//   1. Cookie opaca '__Host-palomagest-session' (web/PWA/QvaPay) —
//      HttpOnly, el JS nunca la toca (PG-05)
//   2. Bearer opaco (APK/nativo — mismo token, otro transporte)
//
// B6 retiró del dual-mode:
//   - Bearer JWT legacy: YA NO autentica rutas — solo se CANJEA por
//     una sesión opaca en /api/auth/refresh (canje, no transporte)
//   - X-Telegram-Init-Data por request: la initData se canjea UNA
//     vez en /api/auth/telegram/exchange (PG-06)
//
// El token opaco (32 bytes base64url) NO lleva puntos; el JWT legacy
// lleva 2 — getSessionTokenFromBearer solo acepta el opaco.
// ============================================

/** Método con el que la request autenticó. */
export type AuthMethod = 'cookie' | 'bearer-opaque';

/** Resultado de la autenticación: userId + método que lo resolvió. */
export interface AuthContext {
  userId: string;
  method: AuthMethod;
}

// ============================================
// CSRF para sesiones por cookie (plan fase 1, bloque B2)
// ============================================
// La cookie '__Host-palomagest-session' es una credencial AMBIENTE: el
// navegador la adjunta solo, así que un sitio malicioso podría intentar
// que el usuario dispare un POST contra la API con su sesión. SameSite=Lax
// ya bloquea el caso general (los POST cross-site no llevan la cookie);
// esta verificación central añade la segunda barrera para TODAS las rutas
// de una sola vez: si la petición autentica POR COOKIE y es mutante
// (POST/PUT/PATCH/DELETE), el Origin/Referer — si el navegador lo envía —
// debe estar en la allowlist de orígenes web.
//
// Peticiones SIN Origin ni Referer (APK con Bearer, curl, server-to-server)
// pasan sin fricción: no son sujetos de CSRF. El canal Bearer no se toca
// (no es una credencial ambiente). Los métodos seguros (GET/HEAD/OPTIONS)
// tampoco: no mutan estado.
const CSRF_SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export async function extractAuthContext(request: Request): Promise<AuthContext | null> {
  try {
    // Método 1: cookie opaca (web/PWA/QvaPay — HttpOnly)
    const cookieToken = getSessionTokenFromCookie(request);
    if (cookieToken) {
      // B2 (CSRF): cookie + método mutante → exigir Origin permitido.
      // Se evalúa ANTES de validar la sesión: el rechazo es barato y no
      // gasta el presupuesto de la BD ni renueva el TTL deslizante.
      if (!CSRF_SAFE_METHODS.has(request.method.toUpperCase()) && !isAllowedWebOrigin(request)) {
        return null;
      }
      const userId = await validateSession(cookieToken);
      if (userId) return { userId, method: 'cookie' };
    }

    // Método 2: Bearer opaco (APK/nativo)
    const bearerToken = getSessionTokenFromBearer(request);
    if (bearerToken) {
      const userId = await validateSession(bearerToken);
      if (userId) return { userId, method: 'bearer-opaque' };
    }

    // B6: el Bearer JWT legacy y el header X-Telegram-Init-Data YA NO
    // autentican aquí. Sus vías únicas son los CANJES de migración:
    //   - JWT legacy → POST /api/auth/refresh (legacy → sesión opaca)
    //   - initData   → POST /api/auth/telegram/exchange (→ sesión propia)
    return null;
  } catch (error) {
    console.error('[AUTH] Error extracting userId:', error);
    return null;
  }
}

// ============================================
// Extraer userId de la request (SOLO sesión propia opaca — B6)
// ============================================
// Wrapper de compatibilidad: TODOS los endpoints existentes siguen
// llamando extractUserId; los endpoints de sesión usan
// extractAuthContext cuando necesitan saber el método (p. ej.
// /api/auth/session informa sessionMode, /api/auth/refresh decide
// rotar la sesión opaca o canjear el legacy fuera de esta cadena).
// ============================================
export async function extractUserId(request: Request): Promise<string | null> {
  return (await extractAuthContext(request))?.userId ?? null;
}

// ============================================
// Verificar si un usuario es administrador
// Helper compartido por todas las rutas admin
// (antes estaba duplicado en 5+ archivos)
//
// v4.0.0: DOS vías (basta una):
//   1. ADMIN_TELEGRAM_ID — el telegramId del dueño (histórica)
//   2. ADMIN_EMAIL — el email de la cuenta (correo/Google) del dueño
// ============================================
export async function isAdminUser(userId: string): Promise<boolean> {
  const adminTelegramId = process.env.ADMIN_TELEGRAM_ID;
  const adminEmail = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!adminTelegramId && !adminEmail) return false;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      telegramId: true,
      emailAccount: { select: { email: true } },
    },
  });
  if (!user) return false;

  return (
    (!!adminTelegramId && user.telegramId === adminTelegramId) ||
    (!!adminEmail && user.emailAccount?.email?.toLowerCase() === adminEmail)
  );
}
