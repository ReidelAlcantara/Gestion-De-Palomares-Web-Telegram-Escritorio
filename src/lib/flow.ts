// ============================================
// FLUJO POST-REGISTRO - PalomaGest (v4.0.0)
// Helpers del flujo: Cuenta → Configurar Palomar → Wizard → Dashboard.
//
// El orden correcto de onboarding es:
//   1. Crear cuenta (email / Google / Telegram)
//   2. Configurar el palomar (logo elegido por el usuario, nombre, ubicación)
//   3. Wizard de listas + datos semilla
//   4. Dashboard
//
// needsLoftSetup(user) decide, tras cada login/registro, si falta el paso 2:
//   - flag local "palomagest-loft-setup-done" (el usuario ya lo completó
//     en este dispositivo) → false
//   - user.loftName presente (cuenta creada antes con palomar) → false
//   - resto → true (cuenta recién creada o nunca configurada)
// ============================================

const LOFT_SETUP_KEY = 'palomagest-loft-setup-done';

interface LoftSetupUser {
  loftName: string | null | undefined;
}

/** ¿Falta configurar el palomar para este usuario? */
export function needsLoftSetup(user: LoftSetupUser | null | undefined): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (localStorage.getItem(LOFT_SETUP_KEY)) return false;
  } catch {
    return false;
  }
  return !user?.loftName;
}

/** Marca el paso "Configurar Palomar" como completado en este dispositivo. */
export function markLoftSetupDone(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LOFT_SETUP_KEY, 'true');
  } catch {
    // localStorage bloqueado: no crítico
  }
}

/** Pantalla destino tras autenticar: configurar palomar o dashboard. */
export function postAuthScreen(user: LoftSetupUser | null | undefined): 'loft-setup' | 'dashboard' {
  return needsLoftSetup(user) ? 'loft-setup' : 'dashboard';
}
