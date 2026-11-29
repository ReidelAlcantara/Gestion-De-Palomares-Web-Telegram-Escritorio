// ============================================
// UTILIDADES DE AUTENTICACIÓN - PalomaGest
// Funciones compartidas para manejar JWT tokens
// de sesión web y validación de autenticación
// en API routes (soporta initData + JWT).
// ============================================

import { createHmac, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { validateInitData, initdataRejectionHint } from '@/lib/telegram-initdata';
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
// Cache en memoria para extractUserId (v4.9.0, PG-28: LRU con tope duro)
// ============================================
// Reduce queries a la BD cuando múltiples endpoints validan al mismo
// usuario en la misma invocation. TTL: 60 segundos (balance entre
// frescura y rendimiento).
//
// Nota: en Vercel serverless Functions este cache es por instancia.
// ANTES la limpieza solo eliminaba entradas expiradas al superar 1.000:
// con >1.000 entradas activas el mapa crecía sin límite absoluto.
// AHORA es un LRU con tope duro: al superar MAX_CACHE_ENTRIES se
// desaloja la entrada menos recientemente usada (los Map conservan el
// orden de inserción; cada get re-inserta para refrescar la recencia).
// ============================================
const userIdCache = new Map<string, { userId: string; expiresAt: number }>();
const CACHE_TTL_MS = 60 * 1000; // 60 segundos
const MAX_CACHE_ENTRIES = 2000; // tope duro (LRU)

function getCachedUserId(key: string): string | null {
  const entry = userIdCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    userIdCache.delete(key);
    return null;
  }
  // LRU: refrescar recencia (borrar + reinsertar manda la clave al final)
  userIdCache.delete(key);
  userIdCache.set(key, entry);
  return entry.userId;
}

function setCachedUserId(key: string, userId: string): void {
  // LRU: si ya existía, refrescar; si no, insertar
  userIdCache.delete(key);
  userIdCache.set(key, {
    userId,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  // Tope duro: desalojar la entrada menos recientemente usada (la
  // primera del Map) y de paso barrer las expiradas si aún sobra tamaño.
  if (userIdCache.size > MAX_CACHE_ENTRIES) {
    const oldest = userIdCache.keys().next().value;
    if (oldest !== undefined) userIdCache.delete(oldest);
    if (userIdCache.size > MAX_CACHE_ENTRIES) {
      const now = Date.now();
      for (const [k, v] of userIdCache) {
        if (userIdCache.size <= MAX_CACHE_ENTRIES) break;
        if (now > v.expiresAt) userIdCache.delete(k);
      }
    }
  }
}

// ============================================
// Crear token JWT simple (HMAC-SHA256)
// ============================================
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
//   - userId: cadena no vacía (el claim que consume extractUserId)
//   - tv: si viene, número finito (revocación)
//   - header: alg HS256 exacto (la firma se verifica igual, pero el
//     contrato del token se valida expresamente)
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

    // userId: cadena no vacía (claim que consume extractUserId)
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
// (plan fase 1, bloque B1 — docs/plan-fase1-sesiones.md)
//
// Cadena de métodos, EN ORDEN:
//   1. Cookie opaca '__Host-palomagest-session' (web/PWA/QvaPay) —
//      HttpOnly, el JS nunca la toca (PG-05)
//   2. Bearer opaco (APK/nativo — mismo token, otro transporte)
//   3. Bearer JWT legacy (SOLO durante la migración dual-mode; B6 lo retira)
//   4. X-Telegram-Init-Data (legacy, se retira en B6; mientras tanto
//      cada request lo revalida con la ventana vigente)
//
// Cada método que no resuelve cae al siguiente (compatibilidad total:
// los tres canales + Google OAuth siguen funcionando igual).
//
// El token opaco (32 bytes base64url) NO lleva puntos; el JWT legacy
// lleva 2 — la distinción es trivial y sin ambigüedad.
//
// REVOCACIÓN (dual): los JWT legacy llevan tv (tokenVersion) validado
// contra users.tokenVersion (latencia ≤60 s por el cache); las sesiones
// opacas se validan contra su fila en Session (revocación por fila,
// TTL deslizante/absoluto, detección de replay — misma latencia ≤60 s
// por el cache de session.ts).
// ============================================

/** Método con el que la request autenticó. */
export type AuthMethod = 'cookie' | 'bearer-opaque' | 'bearer-jwt' | 'initdata';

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

    // Método 3: Bearer JWT legacy (solo durante la migración dual-mode)
    const authHeader = request.headers.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const payload = verifyJWT(token);
      if (payload?.userId) {
        const userId = payload.userId as string;
        const tokenVersion = (payload.tv as number | undefined) ?? 0;

        // Cache del tokenVersion vigente del usuario
        const cacheKey = `tv:${userId}`;
        const cachedVersion = getCachedUserId(cacheKey);
        if (cachedVersion !== null) {
          // cachedVersion almacena el tokenVersion como string
          if (Number(cachedVersion) === tokenVersion) {
            return { userId, method: 'bearer-jwt' };
          }
          return null;
        }

        const user = await db.user.findUnique({
          where: { id: userId },
          select: { tokenVersion: true },
        });

        if (user) {
          setCachedUserId(cacheKey, String(user.tokenVersion));
          if (user.tokenVersion === tokenVersion) {
            return { userId, method: 'bearer-jwt' };
          }
        }
        // JWT válido pero tv antiguo (revocado): no cae a initData —
        // un header Authorization explícito que falla NO debe
        // autenticar por otro método.
        return null;
      }
    }

    // Método 4: initData de Telegram (legacy)
    const initDataHeader = request.headers.get('X-Telegram-Init-Data');
    if (initDataHeader) {
      // v4.8.1: validación centralizada (lib/telegram-initdata) —
      // ventana de 7 días + multi-token (TELEGRAM_BOT_TOKEN/_ALT).
      // Antes: 24 h aquí, y la initData con auth_date de un webview
      // mantenido vivo por Telegram dejaba TODAS las APIs del canal
      // en 401 aunque la firma fuese perfecta. Sin cache — la
      // validación es CPU-bound, rápida.
      const validated = validateInitData(initDataHeader);
      if (!validated.ok) {
        console.error('[AUTH] Firma de Telegram Init Data inválida:',
          `${validated.reason} — ${initdataRejectionHint(validated.reason)}`);
        return null;
      }

      const params = new URLSearchParams(initDataHeader);
      const userStr = params.get('user');
      if (userStr) {
        const userData = JSON.parse(userStr);
        if (userData?.id) {
          const telegramId = userData.id.toString();
          // Cache lookup: evitar query a BD si ya resolvimos este telegramId hace <60s
          const cacheKey = `tg:${telegramId}`;
          const cached = getCachedUserId(cacheKey);
          if (cached) {
            return { userId: cached, method: 'initdata' };
          }

          const user = await db.user.findUnique({
            where: { telegramId },
            select: { id: true },
          });

          if (user?.id) {
            setCachedUserId(cacheKey, user.id);
            return { userId: user.id, method: 'initdata' };
          }
          return null;
        }
      }
    }

    return null;
  } catch (error) {
    console.error('[AUTH] Error extracting userId:', error);
    return null;
  }
}

// ============================================
// Extraer userId de la request (soporta los 4 métodos)
// ============================================
// Wrapper de compatibilidad: TODOS los endpoints existentes siguen
// llamando extractUserId; los endpoints nuevos de sesión usan
// extractAuthContext cuando necesitan saber el método (p. ej.
// /api/auth/session informa sessionMode, /api/auth/refresh decide
// rotar vs. migrar según venga por cookie/Bearer opaco o JWT legacy).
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
