// ============================================
// GUARD DE LICENCIA SERVER-SIDE (P0-C3) - PalomaGest
// ============================================
// El paywall trial→Pro vivía SOLO en el cliente: app-store.ts persistía
// isPremium/trialInfo en localStorage y AppShell.tsx redirigía la
// navegación, pero NINGUNA API de datos validaba licencia. Un usuario
// con trial vencido podía (a) editar localStorage o (b) llamar a las
// APIs directamente con su JWT válido y usar el producto gratis.
//
// Este módulo pone la puerta en el SERVIDOR:
//  - Toda ESCRITURA de datos exige licencia activa (Pro vigente o
//    trial de 30 días desde el registro).
//  - Las LECTURAS quedan libres (exportación/migración de datos y
//    pantallas informativas siguen funcionando al expirar).
//  - Misma lógica de trial que /api/license/status (fuente única:
//    TRIAL_DAYS + TRIAL_FEATURE_DEPLOY_DATE viven aquí).
//
// Caché en memoria por instancia (patrón ya usado por extractUserId
// en auth.ts y el throttle de qvapay.ts):
//  - resultado "con acceso" → TTL 5 min (una licencia que vence o se
//    revoca permite como mucho 5 min extra de escrituras)
//  - resultado "sin acceso" → TTL 60 s (quien acaba de pagar no
//    espera: además las vías de activación invalidan la entrada)
// ============================================
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

/** Días de prueba desde el registro (paridad con /api/license/status). */
export const TRIAL_DAYS = 30;

/** Despliegue del sistema de trial: los usuarios creados antes
 *  empiezan a contar desde esta fecha (paridad con /status). */
export const TRIAL_FEATURE_DEPLOY_DATE = new Date('2026-04-14T00:00:00.000Z');

const ALLOWED_TTL_MS = 5 * 60 * 1000; // con licencia/trial: 5 min
const DENIED_TTL_MS = 60 * 1000; // sin licencia: 60 s

interface LicenseGuardEntry {
  allowed: boolean;
  at: number;
}

const guardCache = new Map<string, LicenseGuardEntry>();

export interface TrialInfo {
  trialExpiresAt: Date;
  isTrialActive: boolean;
}

/**
 * Cálculo puro del período de prueba (30 días desde el registro,
 * con el fallback de la fecha de despliegue). Fuente única: la usa
 * el guard y /api/license/status para que nunca diverjan.
 */
export function computeTrialInfo(userCreatedAt: Date): TrialInfo {
  const registrationDate =
    userCreatedAt < TRIAL_FEATURE_DEPLOY_DATE ? TRIAL_FEATURE_DEPLOY_DATE : userCreatedAt;
  let trialExpiresAt = new Date(registrationDate);
  trialExpiresAt = new Date(trialExpiresAt.getTime() + TRIAL_DAYS * 86400000); // v4.3.1: ms (fix DST)
  return { trialExpiresAt, isTrialActive: new Date() < trialExpiresAt };
}

/**
 * ¿Tiene el usuario licencia Pro vigente o trial activo?
 * Una sola query: createdAt + licencias activas no vencidas.
 * (Usuario inexistente → false: sin acceso a escrituras.)
 */
export async function userHasActivePremium(userId: string): Promise<boolean> {
  const cached = guardCache.get(userId);
  if (cached && Date.now() - cached.at <= (cached.allowed ? ALLOWED_TTL_MS : DENIED_TTL_MS)) {
    return cached.allowed;
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      createdAt: true,
      licenses: {
        where: { isActive: true, expiresAt: { gt: new Date() } },
        select: { id: true },
      },
    },
  });

  if (!user) return false;

  const allowed =
    user.licenses.length > 0 || computeTrialInfo(user.createdAt).isTrialActive;

  // Poda perezosa del mapa (mismo patrón que userIdCache en auth.ts)
  if (guardCache.size >= 1000) {
    const now = Date.now();
    for (const [k, v] of guardCache) {
      if (now - v.at > ALLOWED_TTL_MS) guardCache.delete(k);
    }
  }
  guardCache.set(userId, { allowed, at: Date.now() });
  return allowed;
}

/**
 * Invalida la caché de un usuario tras activar/renovar su licencia.
 * La llaman TODAS las vías de entrega del producto (webhook QvaPay,
 * consulta de estado, webhook Telegram Stars, validación manual de
 * clave y aprobación admin) → quien acaba de pagar escribe al instante.
 */
export function invalidateLicenseGuardCache(userId: string): void {
  guardCache.delete(userId);
}

/**
 * Guard para rutas de ESCRITURA de datos. Devuelve la respuesta 402
 * si el usuario no tiene licencia activa, o null si puede continuar.
 *
 * Uso, inmediatamente después del chequeo de autenticación:
 *
 *   const deny = await requireActiveLicense(userId);
 *   if (deny) return deny;
 *
 * El 402 (Payment Required) no colisiona con el manejo global del 401
 * (sesión muerta) y es distinguible por el cliente vía code
 * LICENSE_REQUIRED.
 */
export async function requireActiveLicense(userId: string): Promise<NextResponse | null> {
  const allowed = await userHasActivePremium(userId);
  if (allowed) return null;
  return NextResponse.json(
    {
      error:
        'Tu período de prueba ha finalizado. Activa tu licencia Pro para seguir guardando cambios.',
      code: 'LICENSE_REQUIRED',
    },
    { status: 402 }
  );
}
