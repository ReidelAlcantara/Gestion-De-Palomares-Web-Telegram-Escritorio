// ============================================
// CLUBES DIGITALES (V5 Fase E, P4-1, plan V5 §6.4)
// ============================================
// Utilidades de clubes del lado servidor: generación/canje de códigos
// de invitación (MISMO diseño anti-replay de LoftInviteCode: solo el
// hash SHA-256 se persiste, canje por updateMany condicionado),
// resolución del rol del usuario en un club y saneo del slug público.
// El motor de torneos (puntuación/tabla) vive en tournaments.ts (puro);
// este archivo toca `db` y `node:crypto` — solo rutas del servidor.
// ============================================
import { createHash, randomInt } from 'crypto';
import { db } from '@/lib/db';
import type { ClubRole } from '@/generated/prisma/client';

/** Alfabeto sin caracteres ambiguos (0/O, 1/I/L) — mismo de loft-team. */
const CLUB_INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CLUB_INVITE_CODE_LENGTH = 8;

/** Caducidad de los códigos de invitación de club: 7 días. */
export const CLUB_INVITE_TTL_DAYS = 7;

/** Tope de códigos activos (no consumidos ni vencidos) por club. */
export const MAX_ACTIVE_INVITES_PER_CLUB = 10;

/** Tope de membresías activas por club (higiene del roster). */
export const MAX_MEMBERS_PER_CLUB = 200;

/**
 * Genera un código de invitación de 8 caracteres con randomInt (NO
 * randomBytes + módulo — la misma corrección SAST/CodeQL de loft-team:
 * 256 % 27 ≠ 0 haría algunos símbolos más probables).
 */
export function generateClubInviteCode(): string {
  let code = '';
  for (let i = 0; i < CLUB_INVITE_CODE_LENGTH; i++) {
    code += CLUB_INVITE_ALPHABET[randomInt(0, CLUB_INVITE_ALPHABET.length)];
  }
  return code;
}

/** Normaliza el código recibido (mayúsculas, sin espacios ni guiones). */
export function normalizeClubInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]/g, '');
}

/** Hash SHA-256 hex del código — lo único que se persiste. */
export function hashClubInviteCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}

/**
 * Saneo del slug público del club: minúsculas, sin acentos, palabras
 * unidas por guiones, máx 40 caracteres. El slug ES la URL de la
 * página pública del club (P4-4) — collision → la ruta responde 409.
 */
export function sanitizeClubSlug(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // diacríticos → base ASCII
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

/** Resultado de la resolución del rol del usuario en un club. */
export interface ClubAccess {
  /** El club existe y está vivo (deletedAt null). */
  ok: boolean;
  /** Membresía activa del usuario (null si no es miembro). */
  membership: { id: string; role: ClubRole } | null;
}

/**
 * Resuelve el acceso del usuario autenticado a un club: el club vivo +
 * su membresía ACTIVA (el organizador también tiene membresía — se crea
 * al fundar; revocar su propia membresía lo degrada a miembro de facto
 * si había sido invitado, el dueño de datos siempre manda). Sin caché:
 * una revocación corta el acceso en la siguiente petición (mismo
 * contrato de resolveLoftAccess de la Fase A).
 */
export async function resolveClubAccess(
  userId: string,
  clubId: string,
): Promise<ClubAccess> {
  const club = await db.club.findFirst({
    where: { id: clubId, deletedAt: null },
    select: { id: true },
  });
  if (!club) return { ok: false, membership: null };
  const membership = await db.clubMembership.findFirst({
    where: { clubId, userId, status: 'ACTIVE' },
    select: { id: true, role: true },
  });
  return { ok: true, membership: membership ? { id: membership.id, role: membership.role } : null };
}

/**
 * ¿El usuario es organizador del club? El fundador es ORGANIZER por
 * definición (su membresía se crea con ese rol al fundar) — la carga
 * de resultados (P4-3) exige este rol exacto.
 */
export async function isClubOrganizer(userId: string, clubId: string): Promise<boolean> {
  const access = await resolveClubAccess(userId, clubId);
  return access.ok && access.membership?.role === 'ORGANIZER';
}
