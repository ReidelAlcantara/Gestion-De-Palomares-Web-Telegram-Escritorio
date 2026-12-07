// ============================================
// CONTEXTO DE CUIDADOR — STORE DEL CLIENTE (V5 Fase A, P8-1)
// ============================================
// Estado local del "modo cuidador": cuando un usuario con membresía
// activa decide operar sobre el palomar de un dueño, este store fija
// el userId del dueño y el nombre con que la UI lo identifica.
//
// Decisiones:
//  - Persistencia localStorage (`palomagest-loft-context`): el modo
//    sobrevive a recargas de la PWA/APK. `skipHydration` + rehidratación
//    manual en el AppShell (mismo patrón del store de idioma: el HTML
//    del servidor no conoce el contexto y React 19 no puede hidratar
//    texto distinto).
//  - El header de contexto NO es global: lo inyecta EXCLUSIVAMENTE
//    loftFetch() (las llamadas de capturas en modo cuidador). El resto
//    de apiFetch sigue viajando sin header → el servidor resuelve modo
//    OWNER para todas las demás rutas (diseño de seguridad del
//    loft-team.ts server-side: el cuidador jamás hereda la identidad
//    del dueño en rutas no adaptadas).
//  - Solo se puede fijar un contexto cuyos datos devolvió el SERVIDOR
//    (GET /api/loft/context): el cliente refleja membresías reales.
// ============================================
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { apiFetch } from './api';
// Constante compartida con el servidor: mismo header a ambos lados
// del contrato, definida UNA vez en un módulo sin dependencias de servidor.
import { LOFT_CONTEXT_HEADER } from './loft-constants';

export interface ActiveLoftContext {
  /** userId del DUEÑO del palomar (viaja en el header al servidor). */
  loftId: string;
  /** Nombre del dueño (username) para el banner «colaboras con X». */
  ownerUsername: string;
  /** Nombre del palomar del dueño, si lo configuró. */
  loftName: string | null;
}

interface LoftContextState {
  activeLoft: ActiveLoftContext | null;
  /** Entra en modo cuidador sobre el palomar del dueño indicado. */
  enterLoft: (ctx: ActiveLoftContext) => void;
  /** Sale del modo cuidador: la app vuelve a operar sobre el propio palomar. */
  exitLoft: () => void;
}

export const useLoftContextStore = create<LoftContextState>()(
  persist(
    (set) => ({
      activeLoft: null,
      enterLoft: (ctx) => set({ activeLoft: ctx }),
      exitLoft: () => set({ activeLoft: null }),
    }),
    {
      name: 'palomagest-loft-context',
      // Igual que el store de idioma: rehidratar tras el montaje para
      // no romper la hidratación de React con HTML servidor es-palomar-propio.
      skipHydration: true,
      partialize: (state) => ({ activeLoft: state.activeLoft }),
    }
  )
);

/**
 * Rehidrata el contexto de cuidador desde localStorage (llamado por el
 * AppShell al montarse, junto con rehydrateLocale()).
 */
export function rehydrateLoftContext(): void {
  useLoftContextStore.persist.rehydrate();
}

/**
 * apiFetch con el header de contexto del cuidador: SOLO las llamadas
 * que pasan por aquí operan sobre el palomar del dueño (capturas en
 * modo cuidador). El header lo valida el servidor contra la membresía
 * ACTIVA en cada petición — una revocación corta el acceso al instante.
 *
 * Sin contexto activo se comporta como apiFetch puro (header omitido).
 */
export async function loftFetch(url: string, options: Parameters<typeof apiFetch>[1] = {}) {
  const activeLoft = useLoftContextStore.getState().activeLoft;
  if (!activeLoft) {
    return apiFetch(url, options);
  }
  const headers = new Headers(options.headers || {});
  headers.set(LOFT_CONTEXT_HEADER, activeLoft.loftId);
  return apiFetch(url, { ...options, headers });
}
