// ============================================
// RATE LIMITING - PalomaGest
// Dos niveles (v4.3.3 — P1-14 del informe de auditoría 2026-11-23):
//
// 1) checkRateLimit(): limitador en memoria, por instancia. Se mantiene
//    para los endpoints autenticados de bajo riesgo (upload, feedback,
//    broadcast, test-notification): el key ya lleva el userId, así que
//    el bypass multi-instancia solo relaja el tope de un usuario
//    identificado, no abre fuerza bruta anónima.
//
// 2) dbCheckRateLimit(): contador deslizante PERSISTIDO en la tabla
//    rate_limit_hits — el conteo es GLOBAL (todas las instancias de
//    Vercel ven los mismos hits). Se usa en los endpoints sensibles
//    por IP (auth/setup, google, qvapay, qvapay-link/*) y en
//    license/validate (fuerza bruta de claves). Si la BD no responde
//    (cold start, timeout), degrada al limitador en memoria: mejor un
//    límite relajado que bloquear el login de todos.
// ============================================

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const rateLimitMap = new Map<string, RateLimitEntry>();

// ============================================
// TOPE DURO DEL MAPA (B3, ítem 6, plan fase 4)
// ============================================
// La limpieza periódica cada 5 min NO acota el tamaño ENTRE limpiezas:
// una ráfaga de IPs únicas (los limitadores por IP degradados al operar
// sin BD) podía crecer el mapa sin límite dentro de la ventana — el
// limitador se convertía en el vector de agotamiento que protegía.
// Mismo contrato del sessionCache (src/lib/session.ts: tope + expulsión
// de la más antigua): al insertar una clave nueva con el mapa lleno se
// purgan las expiradas y, si sigue lleno, se expulsa la clave más
// antigua. Contrato documentado: expulsar RELAJA el tope de esa clave
// (su ventana se reinicia al volver a tocarla) pero acota la memoria
// del proceso — un limitador degradado jamás es peor que sin limitador.
export const RATE_LIMIT_MAX_KEYS = 10_000;

function enforceMapCap(now: number): void {
  if (rateLimitMap.size < RATE_LIMIT_MAX_KEYS) return;
  // 1) Purga de expiradas: la mayoría de las claves de una ráfaga
  //    corta caducan solas (barato: el mapa está acotado a 10k claves).
  for (const [k, entry] of rateLimitMap) {
    if (now > entry.resetAt) rateLimitMap.delete(k);
  }
  // 2) Sigue lleno → expulsar la MENOS recientemente usada (la primera
  //    del Map: los accesos refrescan recencia reinsertando al final —
  //    ver refreshRecency; mismo contrato LRU del sessionCache, hallazgo
  //    Codex P2 del PR #20: la expulsión por orden de inserción pura
  //    podía perder una clave ACTIVA bajo churn de claves nuevas).
  while (rateLimitMap.size >= RATE_LIMIT_MAX_KEYS) {
    const leastRecent = rateLimitMap.keys().next().value;
    if (leastRecent === undefined) break; // mapa vacío: no puede ocurrir con size >= tope
    rateLimitMap.delete(leastRecent);
  }
}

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
    // Primera request o ventana expirada — ANTES de insertar la clave
    // nueva se aplica el tope duro (B3, ítem 6): el mapa jamás crece
    // por encima de RATE_LIMIT_MAX_KEYS aunque entren millones de
    // claves únicas en ráfaga.
    enforceMapCap(now);
    rateLimitMap.set(key, {
      count: 1,
      resetAt: now + windowMs,
    });
    return { allowed: true, remaining: maxRequests - 1 };
  }

  if (existing.count >= maxRequests) {
    // Rate limited — el acceso cuenta como uso: refrescar recencia
    // (hallazgo Codex P2: una clave activamente martillada NO es
    // candidata a expulsión aunque sea antigua por inserción).
    refreshRecency(key, existing);
    return {
      allowed: false,
      retryAfter: Math.ceil((existing.resetAt - now) / 1000),
      remaining: 0,
    };
  }

  // Incrementar contador — el acceso cuenta como uso: refrescar
  // recencia (borrar + reinsertar manda la clave al final del Map,
  // exactamente el patrón LRU del sessionCache en session.ts).
  existing.count++;
  refreshRecency(key, existing);
  return {
    allowed: true,
    remaining: maxRequests - existing.count,
  };
}

/**
 * LRU: refresca la recencia de una clave reinsertándola al final del
 * orden del Map (los Map conservan el orden de INSERCIÓN, así que
 * borrar + reinsertar la mueve al final). Sin esto, la expulsión del
 * tope sería por orden de inserción pura y perdería claves ACTIVAS
 * bajo churn de claves nuevas (hallazgo Codex P2 del PR #20).
 */
function refreshRecency(key: string, entry: RateLimitEntry): void {
  rateLimitMap.delete(key);
  rateLimitMap.set(key, entry);
}

// ============================================
// Helpers para casos comunes
// ============================================

// Limpieza oportunista de la tabla rate_limit_hits: como máximo un
// DELETE por minuto por instancia (las filas viven ~1h, el DELETE es
// barato y se amortiza entre todas las requests del proceso).
const DB_CLEANUP_INTERVAL_MS = 60 * 1000;
const DB_ROW_TTL_MS = 60 * 60 * 1000; // 1h: ventana máxima usada es 1h
let lastDbCleanup = 0;

export interface RateLimitResult {
  allowed: boolean;
  retryAfter?: number;
  remaining: number;
}

/**
 * Contador deslizante persistido en BD (tabla rate_limit_hits).
 * Degrada a checkRateLimit (memoria) si la BD no está accesible.
 * Import dinámico: evita arrastrar Prisma/pg a los bundles cliente
 * (rate-limit.ts solo lo usan rutas API, pero el import estático
 * rompería los tests jsdom que no mockean '@/lib/db').
 */
/**
 * Circuit breaker: si la BD no responde (cold start de Neon, timeout),
 * las siguientes llamadas van directas a memoria durante 30 s — no
 * penalizamos CADA request con un intento de conexión condenado.
 */
const DB_DEGRADE_MS = 30 * 1000;
let dbDegradedUntil = 0;

export async function dbCheckRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitResult> {
  if (Date.now() < dbDegradedUntil) {
    return checkRateLimit(key, maxRequests, windowMs);
  }
  try {
    const { db } = await import('@/lib/db');
    const now = new Date();
    const windowStart = new Date(now.getTime() - windowMs);

    // v4.9.0 (PG-14, auditoría 2026-11-28): CONTEO + INSERCIÓN ATÓMICOS.
    // ANTES: count y create corrían sueltos — dos instancias (o dos
    // requests paralelas) leían el mismo conteo y AMBAS pasaban el
    // tope por ±1–2 (el propio comentario lo aceptaba).
    // AHORA: advisory lock POR CLAVE dentro de una transacción → la
    // ventana deslizante es exacta entre instancias de Vercel.
    //
    // Política de fallo (explícita, evaluada contra fail-closed): si
    // la BD no responde se degrada 30 s al limitador en memoria POR
    // INSTANCIA. Se descartó el fail-closed total: Neon free suspende
    // el compute con frecuencia y bloquear login/pagos de TODOS
    // durante un cold-start es peor que relajar el tope
    // temporalmente en las instancias nuevas.
    const verdict = await db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'rl:' + key}))`;

        const count = await tx.rateLimitHit.count({
          where: { key, createdAt: { gte: windowStart } },
        });

        if (count >= maxRequests) {
          // Ya está al tope: NO insertar otra fila (el contador no
          // crece sin necesidad y el bloqueo dura exactamente la ventana)
          return { allowed: false as const, count };
        }

        await tx.rateLimitHit.create({ data: { key } });
        return { allowed: true as const, count };
      },
      { timeout: 10_000, maxWait: 5_000 }
    );

    if (!verdict.allowed) {
      return {
        allowed: false,
        retryAfter: Math.ceil(windowMs / 1000),
        remaining: 0,
      };
    }

    // Limpieza oportunista (sin bloquear la respuesta: se lanza y se
    // olvida; un fallo aquí no afecta el flujo)
    if (Date.now() - lastDbCleanup > DB_CLEANUP_INTERVAL_MS) {
      lastDbCleanup = Date.now();
      const ttl = new Date(Date.now() - DB_ROW_TTL_MS);
      void db.rateLimitHit
        .deleteMany({ where: { createdAt: { lt: ttl } } })
        .catch(() => { /* limpieza best-effort */ });
    }

    return { allowed: true, remaining: Math.max(0, maxRequests - verdict.count - 1) };
  } catch {
    // BD no accesible (cold start, timeout): degradar al limitador en
    // memoria por instancia durante 30 s — mejor un límite relajado
    // que penalizar cada request con un intento de conexión fallido
    dbDegradedUntil = Date.now() + DB_DEGRADE_MS;
    return checkRateLimit(key, maxRequests, windowMs);
  }
}

// /auth/setup: máximo 5 setups por hora por IP
// (suficiente para desarrollo, evita abuso en producción)
// v4.3.3 (P1-14): persistido en BD — el bypass multi-instancia del
// limitador en memoria permitía crear cuentas basura a ritmo N×5/h.
export function checkAuthSetupRateLimit(ip: string) {
  return dbCheckRateLimit(`auth-setup:${ip}`, 5, 60 * 60 * 1000);
}

// /license/validate: máximo 10 intentos por 15 minutos por userId
// (evita fuerza bruta de claves de licencia de 16 caracteres)
// v4.3.3 (P1-14): persistido — el conteo cruza instancias.
export function checkLicenseValidateRateLimit(userId: string) {
  return dbCheckRateLimit(`license-validate:${userId}`, 10, 15 * 60 * 1000);
}

// /api/upload: máximo 30 subidas por 10 minutos por userId
// (evita abuso del almacenamiento de imágenes)
export function checkUploadRateLimit(userId: string) {
  return checkRateLimit(`upload:${userId}`, 30, 10 * 60 * 1000);
}

// ============================================
// CUOTAS A REPORTES COSTOSOS (Fase 3, ítem 8 de la auditoría §7)
// ============================================
// Los reportes agregados (estadísticas, dashboard, summary, admin) corren
// entre 5 y 15+ queries por petición en Neon: un usuario autenticado
// martillándolos convierte el dashboard en un vector de agotamiento de
// recursos (compute compartido del plan free). La cuota es por userId
// (todas las rutas ya exigieron sesión ANTES de llegar aquí) y usa el
// contador PERSISTIDO — el objetivo es proteger la BD y el tope debe ser
// EXACTO entre instancias de Vercel: el bypass multi-instancia del
// limitador en memoria relajaría justo lo que esta cuota endurece.
// Degradación: idéntica a la de PG-14 (BD no accesible → memoria 30 s).
//
// Presupuestos (10 min por usuario):
//   - statistics: 30 — pantalla bajo demanda, 15+ queries por carga; el
//     smoke diario toca /api/version, no esta ruta.
//   - dashboard/stats: 60 — portada de la app; el pull-to-refresh de una
//     sesión normal no se acerca.
//   - dashboard/activity: 120 — feed ligero (ya acotado a 50 filas).
//   - transactions/summary: 60 — 2 groupBy por carga de CompraVenta.
//   - admin/stats: 30 — ya gated a administrador.
export type ReportKind =
  | 'statistics'
  | 'dashboard-stats'
  | 'dashboard-activity'
  | 'transactions-summary'
  | 'admin-stats';

export const REPORT_RATE_LIMITS: Record<ReportKind, { max: number; windowMs: number }> = {
  statistics: { max: 30, windowMs: 10 * 60 * 1000 },
  'dashboard-stats': { max: 60, windowMs: 10 * 60 * 1000 },
  'dashboard-activity': { max: 120, windowMs: 10 * 60 * 1000 },
  'transactions-summary': { max: 60, windowMs: 10 * 60 * 1000 },
  'admin-stats': { max: 30, windowMs: 10 * 60 * 1000 },
};

export function checkReportRateLimit(userId: string, kind: ReportKind): Promise<RateLimitResult> {
  const { max, windowMs } = REPORT_RATE_LIMITS[kind];
  return dbCheckRateLimit(`report:${kind}:${userId}`, max, windowMs);
}

/** Respuesta 429 estándar de cuota de reporte (con Retry-After). */
export function reportQuotaResponse(retryAfter?: number): Response {
  const seconds = Math.max(1, Math.ceil(retryAfter ?? 60));
  return Response.json(
    {
      error: `Has alcanzado el límite de consultas de este reporte. Inténtalo de nuevo en ${seconds} s.`,
    },
    { status: 429, headers: { 'Retry-After': String(seconds) } }
  );
}

// /auth/google (+ /auth/google/callback): máximo 10 intentos por 15
// minutos por IP (el ID token lo firma Google, pero limitamos igual
// para no quemar la cuota de tokeninfo ni permitir probing de
// credentials robados a otras apps).
// v4.2.0: los límites de email login/register se retiraron junto con
// las rutas de email (login ahora solo Telegram/Google).
// v4.3.3 (P1-14): persistido en BD.
export function checkGoogleLoginRateLimit(ip: string) {
  return dbCheckRateLimit(`google-login:${ip}`, 10, 15 * 60 * 1000);
}

// /auth/qvapay (mini-app, F3): mismo presupuesto que Google — 10
// intentos por 15 minutos por IP. La firma la valida QvaPay (HMAC
// del init_data), pero limitamos igual el sondeo repetido: el
// verify es CPU-bound y no hay razón para ráfagas desde un cliente.
// El flujo normal son 1-2 llamadas por login (sondeo + definitiva).
// v4.3.3 (P1-14): persistido en BD.
export function checkQvaPayLoginRateLimit(ip: string) {
  return dbCheckRateLimit(`qvapay-login:${ip}`, 10, 15 * 60 * 1000);
}

// ============================================
// Login web/APK por código con Telegram (v4.6.0 — sustituye a
// qvapay-link: la web/APK autentican SOLO con Telegram o Google)
// ============================================

// /auth/telegram-link/start: 5 códigos por 10 minutos por IP. Generar
// un código no expone nada (solo quien CONFIRMA desde el bot con su
// telegramId firmado lo consume), pero frenamos el flood a la tabla
// telegram_link_codes. El "Reenviar código" de la UI cabe de sobra.
// v4.3.3 (P1-14): persistido en BD.
export function checkTelegramLinkStartRateLimit(ip: string) {
  return dbCheckRateLimit(`telegram-link-start:${ip}`, 5, 10 * 60 * 1000);
}

// /auth/telegram-link/status: polling ligero del navegador — 240 por
// 10 minutos por IP. Con el intervalo de 3.5 s de la UI son ~171
// llamadas en los 10 min de vida del código, MUY por debajo del
// rate limit global del proxy (300/60 s): el flujo completo no lo
// dispara. Sigue en memoria: es una lectura barata por IP, no un
// vector de abuso.
export function checkTelegramLinkStatusRateLimit(ip: string) {
  return checkRateLimit(`telegram-link-status:${ip}`, 240, 10 * 60 * 1000);
}

// Callback «✅ Conceder acceso» del bot (weblogin:<code>): 10
// intentos por 10 minutos por usuario de Telegram. El código tiene
// 31^6 ≈ 887 M combinaciones: con este tope la fuerza bruta por el
// canal del bot es inaccesible (un atacante tendría que adivinar un
// código vivo de 6 chars en 10 intentos por ventana).
export function checkWebLoginConfirmRateLimit(telegramId: string) {
  return checkRateLimit(`weblogin-cb:${telegramId}`, 10, 10 * 60 * 1000);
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
