// ============================================
// I18N STORE (V5 Fase A, plan V5 §6.8 P8-2) - PalomaGest
// ============================================
// Estado global del idioma de la interfaz. Decisiones:
//
// 1. SELECCIÓN MANUAL PERSISTIDA (localStorage `palomagest-locale`):
//    el idioma lo elige el usuario en Configuración → Sistema; no se
//    adivina por navigator.language (deuda de backlog F9 que este
//    bloque cierra). Sobrevive offline y a reinicios de la APK.
//
// 2. `skipHydration: true` + rehydrate manual en el montaje del
//    AppShell: el HTML del servidor SIEMPRE se genera en español y el
//    primer render del cliente debe coincidir con él (React 19 lanza
//    errores de hidratación si el texto difiere). Tras el montaje se
//    rehidrata y — si el usuario había elegido EN — la UI cambia de
//    idioma en caliente SIN recargar la sesión (criterio de aceptación
//    P8-2 del plan V5). El mismo patrón que el tema claro/oscuro.
//
// 3. Persistencia DOBLE: localStorage (instantánea, offline) + BD
//    (`User.locale` vía PUT /api/settings/profile, fire-and-forget):
//    el servidor conoce el idioma para futuros avisos del bot y para
//    restaurarlo en un dispositivo nuevo cuando el usuario inicie
//    sesión (la cookie de sesión ya lo autentica).
// ============================================
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import {
  interpolate,
  isLocale,
  LOCALE_STORAGE_KEY,
  resolveInitialLocale,
  t as translate,
  type Locale,
} from './i18n';
import { apiFetch } from './api';

interface LocaleState {
  /** Idioma activo de la UI. 'es' hasta la rehidratación post-mount. */
  locale: Locale;
  /**
   * Cambia el idioma de la interfaz.
   * Persiste en localStorage (instantáneo) y repite el cambio al
   * servidor (User.locale) sin bloquear la UI: la primera fuente manda
   * siempre (offline-first), la segunda es best-effort con reintentos
   * de apiFetch — si la red cae, el idioma ya cambió igualmente.
   */
  setLocale: (locale: Locale) => void;
}

export const useLocaleStore = create<LocaleState>()(
  persist(
    (set) => ({
      locale: 'es',
      setLocale: (locale) => {
        if (!isLocale(locale)) return; // guard: nunca persistir basura
        set({ locale });
        // Efecto DOM: el atributo lang del <html> mantiene la semántica
        // de accesibilidad (lectores de pantalla) al día con la UI.
        if (typeof document !== 'undefined') {
          document.documentElement.lang = locale;
        }
        // Sincronización best-effort con el perfil en servidor.
        // NUNCA con await: el cambio de idioma es local e inmediato
        // (directriz del plan: aplicado «sin recargar la sesión»); la
        // red puede estar caída y el offline seguir mandando aquí.
        apiFetch('/api/settings/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ locale }),
        }).catch((error) => {
          // Silencioso por diseño: la persistencia local ya fijó el
          // idioma; el reintento natural es el próximo cambio o la
          // próxima sesión (el servidor se actualiza con retraso).
          console.warn('[I18N] No se pudo sincronizar el idioma con el servidor:', error);
        });
      },
    }),
    {
      name: LOCALE_STORAGE_KEY,
      // El HTML del servidor se genera en español: rehidratar DESPUÉS
      // del montaje (ver cabecera del archivo) para no romper React 19.
      skipHydration: true,
      partialize: (state) => ({ locale: state.locale }),
    }
  )
);

// ============================================
// API PÚBLICA DEL STORE
// ============================================

/**
 * Rehidrata el idioma desde localStorage. Lo llama AppShell una única
 * vez al montarse (post-primer-paint). Idempotente y segura sin DOM.
 */
export function rehydrateLocale(): void {
  // El storage JSON de zustand envuelve el valor en comillas; la
  // validación y el parseo tolerante viven en resolveInitialLocale.
  // Si persist no había rehidratado (skipHydration), lo disparamos.
  useLocaleStore.persist.rehydrate();
  if (typeof document !== 'undefined') {
    const stored = resolveInitialLocale(window.localStorage);
    document.documentElement.lang = stored;
  }
}

/**
 * Hook de consumo para componentes: devuelve el idioma activo y una
 * función t(locale-actual, clave, params) que se reevalúa cuando el
 * idioma cambia (React re-renderiza porque la selección `locale` del
 * store cambia). Mantener t como valor derivado del estado — y no una
 * importación estática — es lo que hace que el selector de idioma
 * actualice la UI en caliente sin recargar nada.
 */
export function useI18n() {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return { locale, setLocale, t };
}

/**
 * Traductor ESTABLE de identidad: una única función module-level que
 * resuelve el locale desde el store DE ZUSTAND EN CADA INVOCACIÓN (no
 * capturado en el closure del render). El bug (v4.29.0, reporte del
 * dueño): la t original se recreaba como closure nuevo en cada render,
 * y los componentes con useCallback/useEffect dependientes de [t]
 * (ProtocolsSection, StockSection) re-disparaban su efecto de carga en
 * CADA render → bucle infinito de fetch → loading eterno y botón
 * «Nuevo plan / Nuevo lote» deshabilitado para siempre (las pestañas
 * «Prevención» y «Stock» quedaban cargando indefinidamente).
 *
 * La traducción sigue siendo reactiva: el componente re-renderiza
 * cuando `locale` cambia (selector del store) y la siguiente
 * invocación de t() resuelve el diccionario del idioma nuevo. La
 * identidad constante es lo que rompe el bucle de efectos.
 *
 * Se exporta para pruebas puras sin montar el hook (mismo espíritu que
 * resolveMedicalDisclaimer).
 */
export const t = (key: string, params?: Record<string, string>): string =>
  interpolate(translate(useLocaleStore.getState().locale, key), params);
