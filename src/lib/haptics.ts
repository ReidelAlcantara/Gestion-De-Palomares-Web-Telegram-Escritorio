// ============================================
// HAPTIC FEEDBACK - PalomaGest
// ============================================
// Utilidad para feedback táctil (vibración) en APK.
// Usa @capacitor/haptics si está en Capacitor (nativo),
// o navigator.vibrate como fallback web.
//
// Uso:
//   import { haptic } from '@/lib/haptics';
//   haptic.success();  // vibración corta de éxito
//   haptic.error();    // doble vibración de error
//   haptic.tick();     // tick sutil
//   haptic.medium();   // vibración media
// ============================================

type HapticStyle = 'light' | 'medium' | 'heavy' | 'success' | 'error' | 'tick';

// Patrones de vibración (ms) para fallback web
const VIBRATION_PATTERNS: Record<HapticStyle, number | number[]> = {
  light: 10,
  medium: 20,
  heavy: 40,
  success: [10, 30, 10],
  error: [40, 40, 40],
  tick: 5,
};

// Duraciones para Capacitor Haptics
const CAPACITOR_DURATIONS: Record<HapticStyle, number> = {
  light: 10,
  medium: 20,
  heavy: 40,
  success: 30,
  error: 50,
  tick: 5,
};

let capacitorHaptics: any = null;

// Cargar Capacitor Haptics dinámicamente si está disponible
async function loadCapacitorHaptics() {
  if (capacitorHaptics !== null) return capacitorHaptics;
  try {
    // @ts-ignore - dynamic import
    const mod = await import('@capacitor/haptics');
    capacitorHaptics = mod;
  } catch {
    capacitorHaptics = false; // No disponible (web)
  }
  return capacitorHaptics;
}

// Verificar si estamos en Capacitor (APK nativa)
function isCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

async function triggerHaptic(style: HapticStyle) {
  // 0. Mini-app de QvaPay: hápticos NATIVOS del puente
  //    (fire-and-forget: el puente devuelve promesa, no bloquea la UI)
  if (typeof window !== 'undefined' && window.QvaPay?.ui?.haptic) {
    try {
      const { toQvaPayHapticStyle } = await import('./qvapay-client');
      await window.QvaPay.ui.haptic(toQvaPayHapticStyle(style));
      return;
    } catch {
      // Puente sin hápticos ahora (hoja abierta, etc.): fallback web
    }
  }

  // 1. Intentar Capacitor Haptics (APK nativa)
  if (isCapacitor()) {
    const haptics = await loadCapacitorHaptics();
    if (haptics) {
      try {
        if (style === 'success' || style === 'error') {
          await haptics.Haptics.notification({
            type: style === 'success' ? haptics.NotificationType.Success : haptics.NotificationType.Error,
          });
        } else {
          await haptics.Haptics.impact({
            style: style === 'light' ? haptics.ImpactStyle.Light
                 : style === 'heavy' ? haptics.ImpactStyle.Heavy
                 : haptics.ImpactStyle.Medium,
            duration: CAPACITOR_DURATIONS[style],
          });
        }
        return;
      } catch (err) {
        console.warn('Capacitor Haptics error:', err);
      }
    }
  }

  // 2. Fallback: navigator.vibrate (web/PWA)
  if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate(VIBRATION_PATTERNS[style]);
    } catch {
      // Silencioso: algunos navegadores no soportan vibración
    }
  }
}

// API pública
export const haptic = {
  light: () => triggerHaptic('light'),
  medium: () => triggerHaptic('medium'),
  heavy: () => triggerHaptic('heavy'),
  success: () => triggerHaptic('success'),
  error: () => triggerHaptic('error'),
  tick: () => triggerHaptic('tick'),
};

// Hook de conveniencia para usar en componentes
export function useHaptic() {
  return haptic;
}
