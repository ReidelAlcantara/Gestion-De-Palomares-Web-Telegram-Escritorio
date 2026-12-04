// ============================================
// SESIONES PROPIAS OPACAS - PalomaGest (plan fase 1)
// ============================================
// Núcleo del rediseño de autenticación (hallazgos PG-05/PG-06/PG-10
// de la auditoría 2026-11-28, docs/plan-fase1-sesiones.md).
//
// Una sola credencial, dos transportes:
//   - web (navegador, PWA, mini-app QvaPay, webview Telegram):
//     cookie '__Host-palomagest-session' HttpOnly — el JS nunca la toca
//   - nativo (APK, shell en https://localhost sin cookies compartibles):
//     el mismo token opaco viaja como 'Authorization: Bearer'
//
// El token opaco es de 32 bytes en base64url (43 chars, SIN puntos —
// distinguible del JWT legacy que lleva 2). La BD guarda SOLO su hash
// SHA-256 como PK. TTL deslizante de 7 días (se renueva al usarse) con
// vencimiento absoluto de 30 días.
//
// Rotación y detección de robo: cada login abre una FAMILIA nueva
// (familyId) y cada /api/auth/refresh rota el token — la fila ANTIGUA
// queda marcada con replacedById + retiredAt (el estado de rotación
// vive en la fila RETIRADA, nunca en la nueva: la nueva siempre nace
// limpia). Si un token ya retirado se vuelve a presentar (replay), se
// revoca la familia COMPLETA: el legítimo rotó y alguien conserva la
// copia vieja.
//
// La rotación corre dentro de UNA transacción con pg_advisory_xact_lock
// por familia (mismo patrón atómico de sync-push PG-01 y rate-limit
// PG-14): dos refresh concurrentes no pueden rotar dos veces.
//
// Latencia de revocación: el cache en memoria (60 s, igual que el de
// tokenVersion de auth.ts) hace que una revocación/rotación se aplique
// en menos de 60 s por instancia — el mismo contrato que ya tiene el
// sistema actual.
// ============================================

import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';

// ============================================
// Constantes públicas
// ============================================

/** Nombre de la cookie de sesión (prefijo __Host-: exige HTTPS, Secure, Path=/ y sin Domain). */
export const SESSION_COOKIE_NAME = '__Host-palomagest-session';

/** TTL deslizante: se renueva a now+7d en cada uso (validación). */
export const SESSION_TTL_SLIDING_MS = 7 * 24 * 60 * 60 * 1000;

/** Tope absoluto de vida de la sesión desde su creación (login). */
export const SESSION_TTL_ABSOLUTE_MS = 30 * 24 * 60 * 60 * 1000;

/** Tipos de transporte de la sesión. */
export type SessionKind = 'cookie' | 'native';

/** Canal/plataforma que originó la sesión (telemetría por Session.platform). */
export type SessionPlatform = 'web' | 'qvapay' | 'android' | 'telegram';

// ============================================
// Token opaco: generación y hash
// ============================================

/** Hash SHA-256 (hex) del token — la ÚNICA representación que toca la BD. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Genera un token opaco de sesión: 32 bytes aleatorios en base64url
 * (43 caracteres, sin puntos). Sin puntos = distinguible a simple vista
 * del JWT legacy (header.payload.signature, 2 puntos).
 */
export function generateSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

/** ¿Parece un token opaco (sin puntos) y no un JWT legacy? */
export function isOpaqueToken(token: string): boolean {
  return !token.includes('.');
}

/**
 * Comparación timing-safe de dos hashes hex (SHA-256, misma longitud
 * garantizada por el hash): evita filtrar información por tiempos de
 * comparación al verificar el eco del nonce de un link-code.
 */
export function timingSafeHashEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

// ============================================
// Cache en memoria tokenHash → userId (mismo patrón PG-28 de auth.ts:
// LRU con tope duro, TTL 60 s)
// ============================================
// Reduce queries a la BD cuando múltiples endpoints validan la misma
// sesión en la misma invocation. El coste por request queda igual que
// el del JWT de hoy (lookup PK + cache).
//
// Nota: en Vercel serverless este cache es por instancia; la revocación
// y la expiración se aplican en ≤60 s por instancia (mismo contrato que
// el cache de tokenVersion).
const sessionCache = new Map<string, { userId: string; expiresAt: number }>();
const SESSION_CACHE_TTL_MS = 60 * 1000;
const SESSION_CACHE_MAX_ENTRIES = 2000;

function getCachedUserId(hash: string): string | null {
  const entry = sessionCache.get(hash);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessionCache.delete(hash);
    return null;
  }
  // LRU: refrescar recencia (borrar + reinsertar manda la clave al final)
  sessionCache.delete(hash);
  sessionCache.set(hash, entry);
  return entry.userId;
}

function setCachedUserId(hash: string, userId: string): void {
  sessionCache.delete(hash);
  sessionCache.set(hash, { userId, expiresAt: Date.now() + SESSION_CACHE_TTL_MS });
  if (sessionCache.size > SESSION_CACHE_MAX_ENTRIES) {
    const oldest = sessionCache.keys().next().value;
    if (oldest !== undefined) sessionCache.delete(oldest);
  }
}

/** Invalida la entrada de cache de un token (rotación/revocación: el token deja de validar YA en esta instancia). */
function invalidateCachedToken(hash: string): void {
  sessionCache.delete(hash);
}

// ============================================
// Creación de sesión
// ============================================

export interface CreateSessionInput {
  userId: string;
  kind: SessionKind;
  platform: SessionPlatform;
  /** Etiqueta visible para "sesiones activas" (futuro). Opcional. */
  deviceLabel?: string | null;
  /**
   * Familia de rotación. Cada LOGIN abre familia nueva (no se pasa);
   * solo la rotación interna reutiliza la familia de la fila actual.
   */
  familyId?: string;
}

export interface CreatedSession {
  /** El token opaco en claro: se devuelve UNA sola vez aquí. */
  token: string;
  /** Hash SHA-256 del token (PK de la fila). */
  id: string;
  familyId: string;
  kind: SessionKind;
  expiresAt: Date;
  absoluteExpiresAt: Date;
}

/**
 * Crea una sesión opaca para el usuario. Genera el token, persiste SOLO
 * su hash y devuelve el token una única vez.
 *
 * v4.25.0 (N-11, auditoría 4.24.0): `client` opcional — el canje de
 * JWT legacy registra el anti-replay (legacy_jwt_redeems) y crea la
 * sesión en la MISMA transacción: o ambas filas confirman, o ninguna
 * (un crash a mitad ya no consume el canje sin entregar sesión).
 */
export async function createSession(
  input: CreateSessionInput,
  client: { session: { create: typeof db.session.create } } = db
): Promise<CreatedSession> {
  const now = new Date();
  const token = generateSessionToken();
  const id = hashToken(token);
  const familyId = input.familyId ?? randomUUID();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_SLIDING_MS);
  const absoluteExpiresAt = new Date(now.getTime() + SESSION_TTL_ABSOLUTE_MS);

  await client.session.create({
    data: {
      id,
      userId: input.userId,
      familyId,
      kind: input.kind,
      platform: input.platform,
      deviceLabel: input.deviceLabel?.slice(0, 128) || null,
      lastUsedAt: now,
      expiresAt,
      absoluteExpiresAt,
    },
  });

  return { token, id, familyId, kind: input.kind, expiresAt, absoluteExpiresAt };
}

// ============================================
// Validación de sesión (TTL deslizante + absoluto + revocación + replay)
// ============================================

/** Renovar la fila en BD como muy tarde cada 60 s (alineado con el TTL del cache). */
const SESSION_RENEWAL_THRESHOLD_MS = 60 * 1000;

/**
 * Valida un token opaco y devuelve el userId, o null si es inválido,
 * está revocado, expirado (deslizante o absoluto) o es un replay.
 *
 * Efectos:
 *   - renueva el TTL deslizante (lastUsedAt/expiresAt) si hace falta,
 *     acotado por el vencimiento absoluto
 *   - replay (fila retirada): revoca la familia completa y devuelve null
 */
export async function validateSession(token: string): Promise<string | null> {
  try {
    if (!isOpaqueToken(token)) return null;

    const hash = hashToken(token);
    const cached = getCachedUserId(hash);
    if (cached) return cached;

    const row = await db.session.findUnique({ where: { id: hash } });
    if (!row) return null;

    const now = new Date();

    // Revocada (logout / revoke-tokens / replay de familia): muerta.
    if (row.revokedAt) return null;

    // REPLAY: esta fila ya fue rotada (replacedById). Quien presenta el
    // token viejo tras una rotación legítima es un atacante con la copia
    // robada (el dueño real ya usa el token nuevo) — revocar la familia
    // COMPLETA y rechazar.
    if (row.replacedById) {
      await revokeFamily(row.familyId);
      return null;
    }

    // Expiración deslizante o tope absoluto.
    if (now >= row.expiresAt || now >= row.absoluteExpiresAt) return null;

    setCachedUserId(hash, row.userId);

    // Renovación del TTL deslizante: como muy tarde una escritura por
    // minuto por sesión activa (alineada con la caducidad del cache).
    // Best-effort: si falla, la sesión sigue válida hasta el expiresAt
    // anterior (dirección segura).
    if (now.getTime() - row.lastUsedAt.getTime() >= SESSION_RENEWAL_THRESHOLD_MS) {
      const renewedExpiresAt = new Date(
        Math.min(now.getTime() + SESSION_TTL_SLIDING_MS, row.absoluteExpiresAt.getTime())
      );
      try {
        await db.session.update({
          where: { id: hash },
          data: { lastUsedAt: now, expiresAt: renewedExpiresAt },
        });
      } catch (error) {
        console.warn('[SESSION] No se pudo renovar el TTL deslizante (best-effort):', error);
      }
    }

    return row.userId;
  } catch (error) {
    console.error('[SESSION] Error validando sesión:', error);
    return null;
  }
}

// ============================================
// Rotación de sesión (transacción + advisory lock por familia)
// ============================================

export interface RotatedSession {
  token: string;
  familyId: string;
  kind: SessionKind;
  expiresAt: Date;
}

/**
 * Rota la sesión: valida el token actual, emite uno nuevo (misma familia,
 * mismo kind/platform) y marca la fila ANTIGUA como retirada
 * (replacedById + retiredAt).
 *
 * Devuelve null si el token es inválido, está revocado/expirado o ya fue
 * rotado (en ese caso el replay ya revocó la familia).
 *
 * Atómica: TODO dentro de una transacción con pg_advisory_xact_lock por
 * familia — dos refresh concurrentes no pueden rotar dos veces (el
 * segundo ve la fila ya retirada bajo el lock y sale por replay). Mismo
 * patrón atómico de sync-push (PG-01) y rate-limit (PG-14).
 */
export async function rotateSession(token: string): Promise<RotatedSession | null> {
  if (!isOpaqueToken(token)) return null;
  const hash = hashToken(token);

  // Familia ANTES de abrir la transacción: solo decide QUÉ lock tomar.
  // El familyId de una fila es inmutable (la rotación crea una fila
  // NUEVA en la misma familia), así que esta lectura no compite; el
  // estado autoritativo (revocada/retirada/expirada) se relee BAJO el
  // lock dentro de la transacción.
  const pre = await db.session.findUnique({
    where: { id: hash },
    select: { familyId: true },
  });
  if (!pre) return null;
  const lockKey = 'sess:' + pre.familyId;

  try {
    const result = await db.$transaction(
      async (tx) => {
        // Lock por familia: serializa las rotaciones concurrentes de la
        // misma familia. Se libera solo al commit/rollback.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))`;

        // Releer la fila BAJO el lock (el estado puede haber cambiado
        // mientras esperábamos el lock).
        const row = await tx.session.findUnique({ where: { id: hash } });
        if (!row || row.revokedAt || row.replacedById) return null;
        const now = new Date();
        if (now >= row.expiresAt || now >= row.absoluteExpiresAt) return null;

        // Kind leído de la fila, validado contra el dominio conocido
        // (defensivo: la columna es TEXT en BD).
        const kind: SessionKind = row.kind === 'native' ? 'native' : 'cookie';

        // Emitir el token nuevo (misma familia, mismo transporte).
        const newToken = generateSessionToken();
        const newId = hashToken(newToken);
        const absoluteExpiresAt = row.absoluteExpiresAt;
        const expiresAt = new Date(
          Math.min(now.getTime() + SESSION_TTL_SLIDING_MS, absoluteExpiresAt.getTime())
        );

        await tx.session.create({
          data: {
            id: newId,
            userId: row.userId,
            familyId: row.familyId,
            kind,
            platform: row.platform,
            deviceLabel: row.deviceLabel,
            lastUsedAt: now,
            expiresAt,
            absoluteExpiresAt,
          },
        });

        // Marcar la fila ANTIGUA como retirada: el estado de rotación
        // vive aquí, nunca en la nueva (la nueva nace limpia — un
        // rotatedFromId en la fila nueva daría falsos positivos al
        // primer uso tras el refresh).
        await tx.session.update({
          where: { id: hash },
          data: { replacedById: newId, retiredAt: now },
        });

        return { token: newToken, familyId: row.familyId, kind, expiresAt } satisfies RotatedSession;
      },
      { timeout: 10_000, maxWait: 5_000 }
    );

    // La rotación mata al token viejo YA en esta instancia (el cache no
    // debe seguir validándolo durante los 60 s del TTL).
    invalidateCachedToken(hash);
    return result;
  } catch (error) {
    console.error('[SESSION] Error rotando sesión:', error);
    return null;
  }
}

// ============================================
// Revocación
// ============================================

/**
 * Revoca la sesión de un token concreto (logout). Devuelve true si había
 * una fila viva que revocar.
 */
export async function revokeSession(token: string): Promise<boolean> {
  if (!isOpaqueToken(token)) return false;
  const hash = hashToken(token);
  const result = await db.session.updateMany({
    where: { id: hash, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  invalidateCachedToken(hash);
  return result.count > 0;
}

/**
 * Revoca TODAS las sesiones del usuario (logout global / cambio de
 * dispositivo perdido). La usa /api/auth/revoke-tokens junto al bump de
 * tokenVersion (doble defensa).
 */
export async function revokeAllForUser(userId: string): Promise<number> {
  const result = await db.session.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

/**
 * Revoca todas las sesiones vivas de una familia (detección de robo:
 * replay de un token retirado).
 */
export async function revokeFamily(familyId: string): Promise<number> {
  const result = await db.session.updateMany({
    where: { familyId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

// ============================================
// Cookie de sesión (transporte web)
// ============================================

/**
 * Cookie de sesión con el contrato completo '__Host-':
 * HttpOnly (el JS nunca la toca) + Secure + SameSite=Lax + Path=/ y SIN
 * Domain (exigido por el prefijo __Host-; solo funciona en HTTPS —
 * cumplido en producción, gestiondepalomares.cu con TLS de Vercel).
 * SameSite=Lax cubre CSRF en navegadores modernos (los POST cross-site
 * no llevan cookie); las rutas mutantes con cookie añaden verificación
 * de Origin como defensa en profundidad.
 */
export function buildSessionCookie(token: string, expiresAt: Date): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return (
    `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`
  );
}

/** Cookie expirada (logout): mismo contrato, Max-Age=0. */
export function buildExpiredSessionCookie(): string {
  return `${SESSION_COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;
}

/** Extrae el token opaco de la cookie de la request (si viene). */
export function getSessionTokenFromCookie(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === SESSION_COOKIE_NAME) {
      const value = part.slice(eq + 1).trim();
      return value || null;
    }
  }
  return null;
}

/** Extrae el token opaco del header Authorization (si viene y no es JWT legacy). */
export function getSessionTokenFromBearer(request: Request): string | null {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7);
  return isOpaqueToken(token) ? token : null;
}

// ============================================
// Verificación de Origin para rutas mutantes autenticadas por cookie
// (CSRF, defensa en profundidad sobre SameSite=Lax — bloque B2)
// ============================================
//
// SameSite=Lax ya impide que un POST cross-site lleve la cookie; esta
// verificación añade una segunda barrera: si el navegador SÍ envía
// Origin/Referer y no coincide con la allowlist, se rechaza. Peticiones
// SIN Origin ni Referer (clientes no navegador: APK con Bearer, curl)
// pasan — no son sujetos de CSRF.
const ALLOWED_WEB_ORIGINS = new Set([
  'gestiondepalomares.cu',
  'www.gestiondepalomares.cu',
  'localhost',
  '127.0.0.1',
]);

function isAllowedWebHostname(hostname: string): boolean {
  if (ALLOWED_WEB_ORIGINS.has(hostname)) return true;
  // Deployments de preview de Vercel (*.vercel.app)
  return hostname.endsWith('.vercel.app');
}

/** ¿La request viene de un origen web permitido (o de un cliente sin Origin)? */
export function isAllowedWebOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return isAllowedWebHostname(new URL(origin).hostname);
    } catch {
      return false;
    }
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return isAllowedWebHostname(new URL(referer).hostname);
    } catch {
      return false;
    }
  }
  // Sin Origin ni Referer: cliente no navegador (APK/curl con Bearer) —
  // fuera del modelo de amenaza CSRF.
  return true;
}

// ============================================
// Códigos de enlace web → APK (plan fase 1, PG-10)
// ============================================
// Código de un solo uso (60 s) que canjea la sesión web del navegador
// por un token NATIVO para el shell de la APK: ni el JWT legacy ni el
// token opaco vuelven a viajar por URL/fragment/deep link (B4 sustituye
// tryNativeReturn por este canje). El nonce lo genera el shell y su eco
// se verifica aquí (timing-safe sobre hashes): quien intercepte solo el
// código no puede canjearlo.

/** Vida del código de enlace (segundos/milisegundos). */
export const LINK_CODE_TTL_S = 60;
export const LINK_CODE_TTL_MS = LINK_CODE_TTL_S * 1000;

/** Longitud aceptada del nonce generado por el shell (base64url de 16 bytes = 22 chars). */
const LINK_CODE_NONCE_MIN_LENGTH = 8;
const LINK_CODE_NONCE_MAX_LENGTH = 256;

/** ¿Nonce con formato válido? (la ruta valida antes de tocar la BD). */
export function isValidLinkCodeNonce(nonce: unknown): nonce is string {
  return typeof nonce === 'string' && nonce.length >= LINK_CODE_NONCE_MIN_LENGTH && nonce.length <= LINK_CODE_NONCE_MAX_LENGTH;
}

export interface CreateLinkCodeInput {
  userId: string;
  /** Token de sesión opaco presentado (auditoría) — null si venía de JWT legacy. */
  sessionToken: string | null;
  /** Nonce generado por el shell de la APK (eco verificado en el canje). */
  nonce: string;
}

/**
 * Emite un código de enlace ligado a la sesión web del usuario.
 * En BD solo van los hashes (código y nonce), nunca en claro.
 */
export async function createLinkCode(
  input: CreateLinkCodeInput
): Promise<{ code: string; expiresAt: Date }> {
  const code = randomBytes(32).toString('base64url');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + LINK_CODE_TTL_MS);

  await db.sessionLinkCode.create({
    data: {
      userId: input.userId,
      creatingSessionId: input.sessionToken ? hashToken(input.sessionToken) : null,
      codeHash: hashToken(code),
      nonceHash: hashToken(input.nonce),
      expiresAt,
    },
  });

  // Limpieza oportunista (best-effort: se lanza y se olvida)
  void cleanupExpiredLinkCodes().catch(() => {
    /* no bloquea el flujo */
  });

  // El código en claro viaja UNA sola vez aquí (la web lo redirige al
  // App Link y el shell lo canjea inmediatamente).
  return { code, expiresAt };
}

export type LinkCodeConsumeStatus =
  | 'ok'
  | 'invalid-code'
  | 'consumed'
  | 'expired'
  | 'nonce-mismatch';

/** Unión discriminada: solo el 'ok' lleva userId (y es obligatorio). */
export type LinkCodeConsumeResult =
  | { status: 'ok'; userId: string }
  | { status: Exclude<LinkCodeConsumeStatus, 'ok'> };

/**
 * Canje código+nonce → userId (la sesión nativa la crea la ruta tras el
 * 'ok'). Atómico bajo advisory lock por codeHash (consumo único entre
 * instancias de Vercel).
 *
 * FAIL-CLOSED: el código se consume en CUALQUIER intento con código
 * vivo — también con nonce erróneo. Un código interceptado sin su nonce
 * no sirve ni como oráculo para tantear nonces: queda quemado al primer
 * intento y el legítimo puede pedir otro (link-code es barato).
 */
export async function consumeLinkCode(
  code: string,
  nonce: string
): Promise<LinkCodeConsumeResult> {
  const codeHash = hashToken(code);
  const nonceHash = hashToken(nonce);

  const result = await db.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'slc:' + codeHash}))`;
      const row = await tx.sessionLinkCode.findUnique({ where: { codeHash } });
      if (!row) return { status: 'invalid-code' as const };
      if (row.consumedAt) return { status: 'consumed' as const };
      const now = new Date();
      if (now >= row.expiresAt) return { status: 'expired' as const };

      // Consumir BAJO el lock: un solo uso garantizado (dos canjes
      // concurrentes del mismo código se serializan; el segundo ve
      // consumedAt).
      await tx.sessionLinkCode.update({
        where: { codeHash },
        data: { consumedAt: now },
      });

      // Eco del nonce: timing-safe sobre los hashes.
      if (!timingSafeHashEqual(row.nonceHash, nonceHash)) {
        return { status: 'nonce-mismatch' as const };
      }
      return { status: 'ok' as const, userId: row.userId };
    },
    { timeout: 10_000, maxWait: 5_000 }
  );

  // Limpieza oportunista (best-effort)
  void cleanupExpiredLinkCodes().catch(() => {
    /* no bloquea el flujo */
  });

  return result;
}

/**
 * Limpieza oportunista de link-codes caducados (mismo patrón que la de
 * rate_limit_hits): como máximo un DELETE por minuto por instancia. Se
 * conservan 1 h los expirados para diagnóstico inmediato.
 */
const LINK_CODE_CLEANUP_INTERVAL_MS = 60 * 1000;
let lastLinkCodeCleanup = 0;
async function cleanupExpiredLinkCodes(): Promise<void> {
  if (Date.now() - lastLinkCodeCleanup < LINK_CODE_CLEANUP_INTERVAL_MS) return;
  lastLinkCodeCleanup = Date.now();
  await db.sessionLinkCode.deleteMany({
    where: { expiresAt: { lt: new Date(Date.now() - 60 * 60 * 1000) } },
  });
}
