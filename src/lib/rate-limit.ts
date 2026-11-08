// ============================================
// RATE LIMITING - PalomaGest
// Rate limiting simple en memoria para proteger
// endpoints sensibles (/auth/setup, /auth/desktop/request-code).
//
// En Vercel serverless Functions, este limitador es por
// instancia. Para producción a alta escala, considera usar
// Upstash Ratelimit (Redis-based) o Vercel KV.
//
// Para el volumen actual de PalomaGest (usuarios Telegram
// individuales, no tráfico masivo público), este limitador
// en memoria es suficiente y no requiere infraexterna.
// ============================================

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitMap = new Map<string, RateLimitEntry>();

// Limpieza periódica del mapa
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000; // 5 minutos
let lastCleanup = Date.now();

function cleanupIfNeeded(): void {
  const now = Date.now();
  if (now - lastCleanup < CLEANUP_INTERVAL_MS) return;
  for (const [key, entry] of rateLimitMap) {
    if (now > entry.resetAt) {
      rateLimitMap.delete(key);
    }
  }
  lastCleanup = now;
}

// ============================================
// Verifica si una acción puede ejecutarse o está rate-limited.
// Retorna { allowed: true } si puede ejecutarse, o
// { allowed: false, retryAfter } si está limitada.
// ============================================
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; retryAfter?: number; remaining: number } {
  cleanupIfNeeded();

  const now = Date.now();
  const existing = rateLimitMap.get(key);

  if (!existing || now > existing.resetAt) {
    // Primera request o ventana expirada
    rateLimitMap.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });
    return { allowed: true, remaining: maxRequests - 1 };
  }

  if (existing.count >= maxRequests) {
    // Rate limited
    return {
      allowed: false,
      retryAfter: Math.ceil((existing.resetAt - now) / 1000),
      remaining: 0,
    };
  }

  // Incrementar contador
  existing.count++;
  return {
    allowed: true,
    remaining: maxRequests - existing.count,
  };
}

// ============================================
// Helpers para casos comunes
// ============================================

// /auth/setup: máximo 5 setups por hora por IP
// (suficiente para desarrollo, evita abuso en producción)
export function checkAuthSetupRateLimit(ip: string) {
  return checkRateLimit(`auth-setup:${ip}`, 5, 60 * 60 * 1000);
}

// /auth/desktop/request-code: máximo 3 códigos por 10 minutos por telegramId
// (evita spam de códigos al mismo usuario)
export function checkRequestCodeRateLimit(telegramId: string) {
  return checkRateLimit(`request-code:${telegramId}`, 3, 10 * 60 * 1000);
}

// /auth/desktop/verify-code: máximo 8 intentos por 10 minutos por telegramId
// (evita fuerza bruta del código de 6 dígitos; el código expira en 5 min)
export function checkVerifyCodeRateLimit(telegramId: string) {
  return checkRateLimit(`verify-code:${telegramId}`, 8, 10 * 60 * 1000);
}

// /license/validate: máximo 10 intentos por 15 minutos por userId
// (evita fuerza bruta de claves de licencia de 16 caracteres)
export function checkLicenseValidateRateLimit(userId: string) {
  return checkRateLimit(`license-validate:${userId}`, 10, 15 * 60 * 1000);
}

// /api/upload: máximo 30 subidas por 10 minutos por userId
// (evita abuso del almacenamiento de imágenes)
export function checkUploadRateLimit(userId: string) {
  return checkRateLimit(`upload:${userId}`, 30, 10 * 60 * 1000);
}

// /auth/google (+ /auth/google/callback): máximo 10 intentos por 15
// minutos por IP (el ID token lo firma Google, pero limitamos igual
// para no quemar la cuota de tokeninfo ni permitir probing de
// credentials robados a otras apps).
// v4.2.0: los límites de email login/register se retiraron junto con
// las rutas de email (login ahora solo Telegram/Google).
export function checkGoogleLoginRateLimit(ip: string) {
  return checkRateLimit(`google-login:${ip}`, 10, 15 * 60 * 1000);
}

// /auth/qvapay (mini-app, F3): mismo presupuesto que Google — 10
// intentos por 15 minutos por IP. La firma la valida QvaPay (HMAC
// del init_data), pero limitamos igual el sondeo repetido: el
// verify es CPU-bound y no hay razón para ráfagas desde un cliente.
// El flujo normal son 1-2 llamadas por login (sondeo + definitiva).
export function checkQvaPayLoginRateLimit(ip: string) {
  return checkRateLimit(`qvapay-login:${ip}`, 10, 15 * 60 * 1000);
}

// ============================================
// Vinculación web/APK por código (F5, plan §7-F5)
// ============================================

// /auth/qvapay-link/start: 5 códigos por 10 minutos por IP. Generar
// un código no expone nada (solo quien CONFIRMA con sesión válida lo
// consume), pero frenamos el flood a la tabla qvapay_link_codes.
// El "Reenviar código" de la UI cabe de sobra en este presupuesto.
export function checkQvaPayLinkStartRateLimit(ip: string) {
  return checkRateLimit(`qvapay-link-start:${ip}`, 5, 10 * 60 * 1000);
}

// /auth/qvapay-link/status: polling ligero del navegador — 240 por
// 10 minutos por IP. Con el intervalo de 3.5 s de la UI son ~171
// llamadas en los 10 min de vida del código, MUY por debajo del
// rate limit global del proxy (300/60 s): el flujo completo no lo
// dispara (criterio de aceptación de F5).
export function checkQvaPayLinkStatusRateLimit(ip: string) {
  return checkRateLimit(`qvapay-link-status:${ip}`, 240, 10 * 60 * 1000);
}

// /auth/qvapay-link/confirm: 10 intentos por 10 minutos por usuario
// autenticado. El código tiene 31^6 ≈ 887 M combinaciones: con este
// tope la fuerza bruta es inaccesible incluso para una cuenta
// legítima que intente adivinar códigos ajenos.
export function checkQvaPayLinkConfirmRateLimit(userId: string) {
  return checkRateLimit(`qvapay-link-confirm:${userId}`, 10, 10 * 60 * 1000);
}

// ============================================
// Extrae la IP del cliente de una request de Next.js
// Considera el header X-Forwarded-For.
//
// SEGURIDAD: en Vercel, el cliente PUEDE falsificar las primeras
// entradas de X-Forwarded-For; Vercel AÑADE la IP real al final
// de la lista. Por eso se toma la ÚLTIMA entrada — la primera
// permitiría rotar IPs falsas y evadir los rate limits.
// ============================================
export function getClientIP(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const entries = forwarded
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (entries.length > 0) {
      return entries[entries.length - 1]; // la que añadió el proxy de confianza
    }
  }
  const realIP = request.headers.get('x-real-ip');
  if (realIP) return realIP;
  return 'unknown';
}
