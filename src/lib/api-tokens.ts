// ============================================
// API TOKENS — V5 Fase H «Telemetría e integraciones» (P7-1)
// ============================================
// Tokens de acceso personal para la API v1 (docs/API-V1.md).
//
// Diseño de seguridad (mismo patrón de session.ts / loft-team.ts —
// el hash SHA-256 estándar del repo, sin exponer nunca el token):
//   - generateApiToken(): «pgk_» + 40 hex aleatorios (crypto).
//     Se devuelve UNA sola vez al crear; la BD guarda su SHA-256.
//   - authenticateApiToken(): extrae el Bearer, hace el lookup por
//     hash unique (O(1)) y exige revokedAt NULL — fail-closed por
//     fila. Mide el uso (usageCount/lastUsedAt) en la MISMA petición
//     para que la vitrina del panel sea verdad, con best-effort:
//     si el update de medición falla la petición NO se castiga (el
//     conteo es telemetría de vitrina, no control de acceso).
//   - Sin PII: el token no registra a qué endpoints entró (misma
//     política del copiloto — ver docs/COPILOTO-PRIVACIDAD.md).
// ============================================

import { createHash, randomBytes } from 'node:crypto';
import type { NextRequest } from 'next/server';
import { db } from '@/lib/db';

/** Prefijo del token: identifica la casa emisora en un vistazo. */
export const API_TOKEN_PREFIX = 'pgk_';

/** Longitud de la parte aleatoria del token (hex, 40 = 160 bits). */
export const API_TOKEN_RANDOM_HEX = 40;

/** Tope visible del prefijo (para reconocer el token en la lista). */
export const API_TOKEN_VISIBLE_CHARS = 10;

// ============================================
// Primitivas puras (testeables sin BD)
// ============================================

/**
 * Hash SHA-256 en hex — misma primitiva de session.ts (hashToken).
 *
 * Justificación del hash RÁPIDO (hallazgo js/insufficient-password-hash
 * de CodeQL, suprimido con anotación): los KDF lentos (scrypt/pbkdf2)
 * existen para secretos de BAJA entropía elegidos por humanos; este
 * token son 160 bits de CSPRNG (randomBytes) — la fuerza bruta contra
 * su hash es criptográficamente imposible y el costo del KDF solo
 * añadiría latencia a cada petición de la API v1. Hash rápido por
 * lookup único es el estándar de la industria para tokens de alta
 * entropía (GitHub PAT, Stripe) y el MISMO patrón del repo en
 * session.ts/hashToken.
 */
export function hashApiToken(token: string): string {
  return createHash('sha256').update(token).digest('hex'); // codeql[js/insufficient-password-hash]
}

/** Genera un token nuevo: «pgk_» + 40 hex aleatorios (crypto). */
export function generateApiToken(): string {
  return API_TOKEN_PREFIX + randomBytes(API_TOKEN_RANDOM_HEX / 2).toString('hex');
}

/** Prefijo visible del token (nunca suficiente para reconstruirlo). */
export function apiTokenPrefix(token: string): string {
  return token.slice(0, API_TOKEN_VISIBLE_CHARS) + '…';
}

/**
 * Extrae el token del header Authorization: Bearer <token>.
 * Estricto: esquema exacto «Bearer» (case-insensitive per RFC 6750),
 * UN solo espacio (el estándar es 1*SP pero dobles espacios esconden
 * errores de concatenación del cliente — se rechazan), sin comillas.
 */
export function extractBearerToken(request: NextRequest): string | null {
  const header = request.headers.get('authorization');
  if (!header) return null;
  // Sin comillas ni barras: un token citado es un cliente roto, y la
  // cita viaja entera al hash (que jamás cuadrará) — mejor rechazarla
  // aquí con un 401 claro.
  const m = /^Bearer ([^\s"'\\]+)$/i.exec(header.trim());
  return m ? m[1] : null;
}

// ============================================
// Operaciones de BD
// ============================================

export interface CreatedApiToken {
  id: string;
  name: string;
  prefix: string;
  token: string; // EL token completo: viaja UNA vez, aquí y solo aquí
  createdAt: string;
}

/**
 * Crea un token para el usuario. Devuelve el token completo UNA sola
 * vez (el llamador lo muestra en el diálogo de creación y jamás se
 * vuelve a servir — la BD se queda con el hash).
 */
export async function createApiToken(userId: string, name: string): Promise<CreatedApiToken> {
  const token = generateApiToken();
  const created = await db.apiToken.create({
    data: {
      userId,
      name,
      tokenHash: hashApiToken(token),
      prefix: apiTokenPrefix(token),
    },
  });
  return {
    id: created.id,
    name: created.name,
    prefix: created.prefix,
    token,
    createdAt: created.createdAt.toISOString(),
  };
}

export interface ApiTokenRow {
  id: string;
  name: string;
  prefix: string;
  usageCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

/** Lista los tokens del usuario (activos y revocados — historial vivo). */
export async function listApiTokens(userId: string): Promise<ApiTokenRow[]> {
  const rows = await db.apiToken.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
  });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    prefix: r.prefix,
    usageCount: r.usageCount,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Revoca (fail-closed inmediato: la autenticación exige revokedAt null). */
export async function revokeApiToken(userId: string, tokenId: string): Promise<boolean> {
  const updated = await db.apiToken.updateMany({
    where: { id: tokenId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return updated.count > 0;
}

// ============================================
// Autenticación de la API v1
// ============================================

export interface AuthenticatedApiToken {
  userId: string;
  tokenId: string;
}

/**
 * Autentica un request de la API v1 por Bearer token.
 * Fail-closed total: token ausente/malformado/desconocido/revocado →
 * null (el llamador responde 401). Mide uso best-effort en la misma
 * petición; la medición JAMÁS bloquea el acceso (es vitrina).
 */
export async function authenticateApiToken(request: NextRequest): Promise<AuthenticatedApiToken | null> {
  const token = extractBearerToken(request);
  if (!token) return null;

  const row = await db.apiToken.findUnique({ where: { tokenHash: hashApiToken(token) } });
  // Fila inexistente o revocada: MISMA respuesta null (no filtrar
  // por qué falló — un atacante no aprende qué tokens existen).
  if (!row || row.revokedAt !== null) return null;

  // Telemetría de vitrina best-effort: cuenta el uso SIN registrar
  // qué endpoint ni qué parámetros (no-PII, política del copiloto).
  try {
    await db.apiToken.update({
      where: { id: row.id },
      data: { usageCount: { increment: 1 }, lastUsedAt: new Date() },
    });
  } catch {
    // La medición es best-effort por diseño: si falla, la petición
    // sigue (registrar el uso no es condición del acceso).
  }
  return { userId: row.userId, tokenId: row.id };
}
