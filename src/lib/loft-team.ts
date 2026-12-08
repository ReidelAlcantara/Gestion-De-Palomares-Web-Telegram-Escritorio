// ============================================
// EQUIPO DEL PALOMAR — RESOLUCIÓN DE ACCESO (V5 Fase A, plan V5 §6.8 P8-1)
// ============================================
// Rol de cada petición dentro de un palomar:
//   - OWNER: el usuario autenticado actúa sobre SU propio palomar (el
//     caso de TODAS las rutas existentes de la v4 — cero cambios de
//     comportamiento para las ~30 cuentas registradas de producción).
//   - CAREGIVER: el usuario autenticado actúa sobre el palomar de un
//     DUEÑO que lo invitó (membresía LoftMember ACTIVA), con permisos
//     acotados por P8-1: LEE el palomar del dueño y REGISTRA capturas
//     (consumiendo el cupo del plan del DUEÑO); NUNCA ve finanzas ni
//     borra nada (permiso denegado por diseño, no por validación de
//     entrada).
//
// DISEÑO DE SEGURIDAD (la app está en producción con usuarios reales):
//   1. El header de contexto NO es global: solo las rutas que han
//      adoptado explícitamente esta librería leen el header; el resto
//      de la API ignora el contexto y sigue operando sobre el usuario
//      autenticado. Un cuidador jamás "hereda" accidentalmente la
//      identidad del dueño en rutas no adaptadas.
//   2. La membresía se valida en BD en cada petición (sin caché): una
//      revocación del dueño corta el acceso del cuidador en la
//      siguiente petición, sin ventana de gracia.
//   3. El header viaja con el userId del dueño: es PÚBLICO en cuanto a
//      alcance (no es un secreto), pero SOLO combina con la sesión del
//      cuidador que tiene la membresía activa — el dueño de datos
//      sigue siendo quien manda (privacy by default, plan V5 §5.3).
// ============================================
import { createHash, randomInt } from 'crypto';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
// Constante compartida con el cliente (mismo nombre de header a ambos
// lados del contrato, definido UNA vez en un módulo sin dependencias)
import { LOFT_CONTEXT_HEADER } from '@/lib/loft-constants';

// Reexport para comodidad de las rutas que ya importan desde aquí.
export { LOFT_CONTEXT_HEADER };

/**
 * Header que el cliente envía cuando el usuario autenticado está
 * actuando como cuidador dentro del palomar de un dueño. Lleva el
 * userId del DUEÑO. Sin header (o header vacío/propio) → modo OWNER.
 * (Definido en loft-constants.ts — compartido cliente/servidor.)
 */

/** Rol efectivo de la petición sobre el palomar objetivo. */
export type LoftAccessRole = 'OWNER' | 'CAREGIVER';

/**
 * Resultado de la resolución de acceso:
 *   - ok: userId del DUEÑO DE LOS DATOS (contra quién filtra la BD),
 *     el actor autenticado y su rol. En modo OWNER ambos coinciden.
 *   - rechazos con el HTTP status correspondiente (401 sin sesión,
 *     403 sesión válida pero membresía inválida/revocada).
 */
export type LoftAccess =
  | { ok: true; userId: string; actorUserId: string; role: LoftAccessRole }
  | { ok: false; status: 401 | 403 };

/**
 * Resuelve el acceso de una petición al palomar objetivo.
 *
 * FLUJO:
 *   1. Sin sesión válida → 401 (idéntico al guard de cada ruta).
 *   2. Sin header de contexto (o header = propio userId) → OWNER
 *      sobre su propio palomar: TODAS las llamadas v4 existentes
 *      pasan por aquí sin cambiar su comportamiento.
 *   3. Header de otro palomar → se exige membresía ACTIVA del actor
 *      en ese palomar; sin ella → 403 (fail-closed).
 */
export async function resolveLoftAccess(request: Request): Promise<LoftAccess> {
  const actorUserId = await extractUserId(request);
  if (!actorUserId) {
    return { ok: false, status: 401 };
  }

  // Header ausente o con valor vacío → modo OWNER clásico
  const headerValue = request.headers.get(LOFT_CONTEXT_HEADER)?.trim();
  if (!headerValue || headerValue === actorUserId) {
    return { ok: true, userId: actorUserId, actorUserId, role: 'OWNER' };
  }

  // El cuidador no puede señalarse a sí mismo como dueño con basura:
  // el header debe referenciar un palomar existente donde sea miembro
  const membership = await db.loftMember.findFirst({
    where: {
      loftId: headerValue,
      memberId: actorUserId,
      status: 'ACTIVE',
    },
    select: { id: true, loftId: true },
  });
  if (!membership) {
    // Membresía inexistente o revocada: el token de contexto no vale.
    // 403 (no 404) para no revelar si el palomar existe o no.
    return { ok: false, status: 403 };
  }

  return {
    ok: true,
    userId: headerValue, // el DUEÑO de los datos filtra todas las queries
    actorUserId,
    role: 'CAREGIVER',
  };
}

// ============================================
// PERMISOS DEL CUIDADOR (matriz única, plan V5 tabla 11 P8-1)
// ============================================
// Matriz central: las rutas preguntan a estas funciones en LUGAR de
// duplicar condiciones. «lectura, registro con límites, sin bajas ni
// finanzas» — exactamente la letra del plan V5 para P8-1.
// ============================================

/** ¿Puede este rol LISTAR datos (GET) del palomar? Dueño y cuidador: sí. */
export function canReadLoftData(role: LoftAccessRole): boolean {
  return role === 'OWNER' || role === 'CAREGIVER';
}

/** ¿Puede este rol REGISTRAR capturas en el palomar? Dueño y cuidador: sí. */
export function canCreateCapture(role: LoftAccessRole): boolean {
  return role === 'OWNER' || role === 'CAREGIVER';
}

/** ¿Puede este rol EDITAR/ELIMINAR registros del palomar? SOLO el dueño. */
export function canMutateLoftData(role: LoftAccessRole): boolean {
  return role === 'OWNER';
}

/** ¿Puede este rol ver finanzas/mercado del palomar? SOLO el dueño. */
export function canReadFinances(role: LoftAccessRole): boolean {
  return role === 'OWNER';
}

// ============================================
// CÓDIGOS DE INVITACIÓN (P8-1)
// ============================================
/** Alfabeto sin caracteres ambiguos (0/O, 1/I/L) — se comparte por voz. */
const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
/** Longitud del código: 8 caracteres (51·10^10 combinaciones — suficiente). */
const INVITE_CODE_LENGTH = 8;
/** Validez del código en días (directriz del plan: ventana de 7 días). */
export const INVITE_TTL_DAYS = 7;
/** Máximo de invitaciones activas (no consumidas ni vencidas) por palomar. */
export const MAX_ACTIVE_INVITES_PER_LOFT = 5;
/** Máximo de palomares donde un usuario puede ser cuidador activo. */
export const MAX_ACTIVE_MEMBERSHIPS_PER_USER = 5;

/** Genera un código de invitación legible (solo se devuelve UNA vez).
 *
 * randomInt (NO randomBytes + módulo): el SAST del CI (CodeQL) marcó
 * el `%` sobre el buffer aleatorio como sesgo estadístico real —
 * 256 % 27 ≠ 0 hace algunos símbolos más probables. randomInt genera
 * enteros uniformes por muestreo de rechazo interno: mismo alfabeto,
 * distribución exacta y alerta resuelta de raíz. */
export function generateInviteCode(): string {
  let code = '';
  for (let i = 0; i < INVITE_CODE_LENGTH; i++) {
    code += INVITE_ALPHABET[randomInt(0, INVITE_ALPHABET.length)];
  }
  return code;
}

/** Normaliza el código recibido (mayúsculas, sin espacios ni guiones). */
export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]/g, '');
}

/** Hash SHA-256 hex del código — lo único que se persiste. */
export function hashInviteCode(code: string): string {
  return createHash('sha256').update(code, 'utf8').digest('hex');
}
