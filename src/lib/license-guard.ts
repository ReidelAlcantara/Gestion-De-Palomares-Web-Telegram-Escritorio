// ============================================
// GUARD DE LICENCIA SERVER-SIDE (P0-C3 → v4.7.0 freemium) - PalomaGest
// ============================================
// HISTORIA: el paywall vivió primero SOLO en el cliente (localStorage),
// luego (P0-C3) pasó al servidor como trial de 30 días → Pro. Con el
// modelo freemium REAL (v4.7.0, directriz del dueño) el trial
// DESAPARECE: la app es gratuita para siempre con registros y
// funciones limitados (ver src/lib/freemium.ts) y la licencia Pro
// abre TODO sin límites.
//
// Este módulo responde UNA pregunta: ¿el usuario tiene licencia Pro
// vigente? (activa y no vencida). Los guards de cuota/funciones del
// plan Free viven en src/lib/freemium.ts.
//
// Caché en memoria por instancia (patrón ya usado por extractUserId
// en auth.ts y el throttle de qvapay.ts):
//  - resultado "con licencia" → TTL 5 min (una licencia que vence o
//    se revoca permite como mucho 5 min extra de perks Pro)
//  - resultado "sin licencia" → TTL 60 s (quien acaba de pagar no
//    espera: además las vías de activación invalidan la entrada)
// ============================================
import { db } from '@/lib/db';

const ALLOWED_TTL_MS = 5 * 60 * 1000; // con licencia: 5 min
const DENIED_TTL_MS = 60 * 1000; // sin licencia: 60 s

interface LicenseGuardEntry {
  allowed: boolean;
  at: number;
}

const guardCache = new Map<string, LicenseGuardEntry>();

/**
 * ¿Tiene el usuario licencia Pro vigente (activa y no vencida)?
 * (Usuario inexistente → false.)
 *
 * v4.7.0: SIN trial — el plan Free no caduca nunca; solo la licencia
 * activa da acceso Pro (ver freemium.ts para los límites del Free).
 */
export async function userHasActivePremium(userId: string): Promise<boolean> {
  const cached = guardCache.get(userId);
  if (cached && Date.now() - cached.at <= (cached.allowed ? ALLOWED_TTL_MS : DENIED_TTL_MS)) {
    return cached.allowed;
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      licenses: {
        where: { isActive: true, expiresAt: { gt: new Date() } },
        select: { id: true },
      },
    },
  });

  if (!user) return false;

  const allowed = user.licenses.length > 0;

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
