// ============================================
// UTILIDADES DE AUTENTICACIÓN - PalomaGest
// Funciones compartidas para manejar JWT tokens
// de sesión web y validación de autenticación
// en API routes (soporta initData + JWT).
// ============================================

import { createHmac, timingSafeEqual, randomInt } from 'crypto';
import { validate } from '@telegram-apps/init-data-node';
import { db } from '@/lib/db';

// ============================================
// Secreto JWT (usar LICENSE_SECRET_SEED existente)
// ============================================
const JWT_SECRET = process.env.LICENSE_SECRET_SEED;
if (!JWT_SECRET) {
  throw new Error('LICENSE_SECRET_SEED environment variable is required for JWT signing');
}
// Aserción de tipo: después del throw arriba, JWT_SECRET es string (no undefined)
const JWT_SECRET_STRING: string = JWT_SECRET;

// ============================================
// Cache en memoria para extractUserId
// Reduce queries a la BD cuando múltiples endpoints
// validan al mismo usuario en la misma invocation.
// TTL: 60 segundos (balance entre frescura y rendimiento).
//
// Nota: en Vercel serverless Functions, este cache es por
// instancia (cada instancia tiene su propio mapa). Aun así
// reduce drásticamente las queries en requests concurrentes.
// ============================================
const userIdCache = new Map<string, { userId: string; expiresAt: number }>();
const CACHE_TTL_MS = 60 * 1000; // 60 segundos

function getCachedUserId(key: string): string | null {
  const entry = userIdCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    userIdCache.delete(key);
    return null;
  }
  return entry.userId;
}

function setCachedUserId(key: string, userId: string): void {
  userIdCache.set(key, {
    userId,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  // Limpieza periódica del mapa para evitar memory leaks
  if (userIdCache.size > 1000) {
    const now = Date.now();
    for (const [k, v] of userIdCache) {
      if (now > v.expiresAt) userIdCache.delete(k);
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
// ============================================
export function verifyJWT(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, signature] = parts;

    const expectedSignature = createHmac('sha256', JWT_SECRET_STRING)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    // Comparación timing-safe (antes era `!==`, vulnerable a timing attacks)
    if (!safeEqual(signature, expectedSignature)) return null;

    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());

    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;

    return payload;
  } catch {
    return null;
  }
}

// ============================================
// Extraer userId de la request (soporta ambos métodos)
// 1. initData de Telegram (header X-Telegram-Init-Data)
// 2. JWT token (header Authorization: Bearer <token>)
//
// Usa cache en memoria para reducir queries a la BD.
//
// REVOCACIÓN (Fase 2): los JWT llevan tv (tokenVersion) en el
// payload; se valida contra users.tokenVersion en BD. Un bump
// del valor (endpoint /api/auth/revoke-tokens) invalida todas
// las sesiones JWT emitidas con versiones anteriores, con una
// latencia máxima de CACHE_TTL_MS (60s) por el cache.
// Los JWT antiguos sin tv se tratan como 0 (migración suave:
// las sesiones existentes siguen válidas).
// ============================================
export async function extractUserId(request: Request): Promise<string | null> {
  try {
    // Método 1: JWT token (web/PWA)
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
          return Number(cachedVersion) === tokenVersion ? userId : null;
        }

        const user = await db.user.findUnique({
          where: { id: userId },
          select: { tokenVersion: true },
        });

        if (user) {
          setCachedUserId(cacheKey, String(user.tokenVersion));
          return user.tokenVersion === tokenVersion ? userId : null;
        }
        return null;
      }
    }

    // Método 2: initData de Telegram
    const initDataHeader = request.headers.get('X-Telegram-Init-Data');
    if (initDataHeader) {
      // Validar firma criptográfica (sin cache — la validación es CPU-bound, rápida)
      try {
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        if (!botToken) {
          console.warn('[AUTH] TELEGRAM_BOT_TOKEN no configurado, no se puede validar la firma.');
          return null;
        }
        validate(initDataHeader, botToken, { expiresIn: 86400 });
      } catch (validationError) {
        console.error('[AUTH] Firma de Telegram Init Data inválida:', validationError);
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
            return cached;
          }

          const user = await db.user.findUnique({
            where: { telegramId },
            select: { id: true },
          });

          if (user?.id) {
            setCachedUserId(cacheKey, user.id);
            return user.id;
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
// Generar código de verificación de 6 dígitos
// (crypto.randomInt: criptográficamente seguro,
//  antes se usaba Math.random que es predecible)
// ============================================
export function generateVerificationCode(): string {
  return randomInt(100000, 1000000).toString();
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
