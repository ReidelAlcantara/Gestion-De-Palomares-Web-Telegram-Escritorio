// ============================================
// FLUJO POST-REGISTRO - PalomaGest (v4.0.0 → v4.26.0)
// Helpers del flujo: Cuenta → Configurar Palomar → Tour+Wizard → Dashboard.
//
// El orden correcto de onboarding es (v4.26.0, directriz del dueño:
// el tutorial va LUEGO DE LA PRESENTACIÓN, no dentro de Configuración):
//   1. Crear cuenta (Google / Telegram)
//   2. Configurar el palomar (logo elegido por el usuario, nombre, ubicación)
//   3. Tour de bienvenida tras la pantalla de presentación: láminas de
//      TODOS los módulos + configuración de listas + datos semilla
//   4. Dashboard — y ya no se presenta más salvo replay desde
//      Configuración («Ver tutorial»)
//
// needsLoftSetup(user) decide, tras cada login/registro, si falta el paso 2:
//   - flag local por USUARIO "palomagest-loft-setup-done:<userId>"
//     (v4.2.0: por cuenta, no por dispositivo — un equipo compartido
//     no salta el paso 2 de la segunda cuenta) → false
//   - user.loftName presente (cuenta creada antes con palomar) → false
//   - resto → true (cuenta recién creada o nunca configurada)
//
// clearOnboardingFlags() borra todos los flags de todas las cuentas:
// se invoca en logout (v4.2.0) para que no sobrevivan al cerrar sesión.
// El flag del TOUR (v4.26.0) se EXCLUYE a propósito: se muestra UNA
// vez por usuario — cerrar sesión y volver a entrar no lo repite
// (solo el replay explícito de Configuración).
// ============================================

const LOFT_SETUP_KEY = 'palomagest-loft-setup-done';
export const ONBOARDING_KEY = 'palomagest-onboarding-completed';
// v4.26.0: flag NUEVO (clave nueva) para que también lo vean una vez
// los usuarios registrados ANTES de esta versión — el encargo fue
// explícito: «aplica a la primera vez de todos, incluso los que se
// encuentran registrados hoy».
export const TOUR_KEY = 'palomagest-tour-completed';

interface LoftSetupUser {
  id?: string | null;
  loftName: string | null | undefined;
}

/** Clave por usuario: los flags de onboarding son por cuenta. */
function scopedKey(base: string, userId?: string | null): string {
  return userId ? `${base}:${userId}` : base;
}

/** ¿Falta configurar el palomar para este usuario? */
export function needsLoftSetup(user: LoftSetupUser | null | undefined): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(scopedKey(LOFT_SETUP_KEY, user?.id))) return false;
  } catch {
    return false;
  }
  return !user?.loftName;
}

/** Marca el paso "Configurar Palomar" como completado para este usuario. */
export function markLoftSetupDone(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(scopedKey(LOFT_SETUP_KEY, userId), 'true');
  } catch {
    // localStorage bloqueado: no crítico
  }
}

/** ¿El wizard de onboarding ya se completó para este usuario? */
export function isOnboardingCompleted(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!localStorage.getItem(scopedKey(ONBOARDING_KEY, userId));
  } catch {
    return false;
  }
}

/** Marca el wizard de onboarding como completado para este usuario. */
export function markOnboardingCompleted(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(scopedKey(ONBOARDING_KEY, userId), 'true');
  } catch {
    // localStorage bloqueado: no crítico
  }
}

/** ¿El tour de bienvenida ya se mostró a este usuario? (v4.26.0) */
export function isTourCompleted(userId?: string | null): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return !!localStorage.getItem(scopedKey(TOUR_KEY, userId));
  } catch {
    return false;
  }
}

/**
 * Marca el tour de bienvenida como visto (v4.26.0). Se llama al
 * terminarlo O al omitirlo — el encargo es «no se presenta más a no
 * ser que el usuario lo reproduzca desde Configuración».
 */
export function markTourCompleted(userId?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(scopedKey(TOUR_KEY, userId), 'true');
  } catch {
    // localStorage bloqueado: no crítico
  }
}

/**
 * Limpia TODOS los flags de onboarding (todas las cuentas: loft-setup
 * y wizard). Se invoca al cerrar sesión — los flags son de la sesión,
 * no del dispositivo (v4.2.0, fix de cuenta compartida).
 */
export function clearOnboardingFlags(): void {
  if (typeof window === 'undefined') return;
  try {
    const toRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (
        key &&
        (key === LOFT_SETUP_KEY || key.startsWith(`${LOFT_SETUP_KEY}:`) ||
          key === ONBOARDING_KEY || key.startsWith(`${ONBOARDING_KEY}:`))
      ) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // localStorage bloqueado: no crítico
  }
}

/** Pantalla destino tras autenticar: configurar palomar o dashboard. */
export function postAuthScreen(user: LoftSetupUser | null | undefined): 'loft-setup' | 'dashboard' {
  return needsLoftSetup(user) ? 'loft-setup' : 'dashboard';
}
