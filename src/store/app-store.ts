// ============================================
// STORE PRINCIPAL - PalomaGest (Zustand)
// Almacén de estado global del cliente que gestiona:
// - Navegación entre pantallas (SPA)
// - Estado del drawer (menú lateral)
// - Datos del usuario y preferencias
// - Elementos seleccionados (paloma, reproducción)
//
// Se persiste en localStorage: userData, isRegistered, tipsCompleted
// ============================================
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

// ============================================
// Tipos de pantallas disponibles en la app
// Cada pantalla es una "route" virtual del SPA
// ============================================
export type Screen =
  | 'splash'
  | 'landing'
  | 'tour'
  | 'register'
  | 'loft-setup'
  | 'desktop-login'
  | 'dashboard'
  | 'mi-palomar'
  | 'mi-palomar-add'
  | 'mi-palomar-profile'
  | 'reproduccion'
  | 'reproduccion-add'
  | 'reproduccion-detail'
  | 'reproduccion-plan'
  | 'tratamientos'
  | 'tratamientos-add'
  | 'tratamientos-detail'
  | 'capturas'
  | 'capturas-add'
  | 'capturas-detail'
  | 'capturas-edit'
  | 'competiciones'
  | 'compra-venta'
  | 'compra-venta-add'
  | 'estadisticas'
  | 'copiloto'
  | 'configuracion'
  | 'licencia'
  | 'admin';

// ============================================
// P0-W1 (auditoría 2026-11-10): lista blanca de pantallas.
// El deep-link ?screen= (shortcuts de la PWA en manifest.json,
// enlaces externos) se valida contra esta lista: antes el valor
// cruzaba un cast `as never` hacia navigate() y una pantalla
// inexistente dejaba la app en blanco (screenComponents[valor]
// === undefined). Ahora: valor no reconocido → flujo normal.
// ============================================
export const VALID_SCREENS: readonly Screen[] = [
  'splash',
  'landing',
  'tour',
  'register',
  'loft-setup',
  'desktop-login',
  'dashboard',
  'mi-palomar',
  'mi-palomar-add',
  'mi-palomar-profile',
  'reproduccion',
  'reproduccion-add',
  'reproduccion-plan',
  'reproduccion-detail',
  'tratamientos',
  'tratamientos-add',
  'tratamientos-detail',
  'capturas',
  'capturas-add',
  'capturas-detail',
  'capturas-edit',
  'competiciones',
  'compra-venta',
  'compra-venta-add',
  'estadisticas',
  'copiloto',
  'configuracion',
  'licencia',
  'admin',
];

/** ¿Es `value` una pantalla real? (type guard, ver P0-W1) */
export function isValidScreen(value: string): value is Screen {
  return (VALID_SCREENS as readonly string[]).includes(value);
}

// ============================================
// Datos del usuario almacenados localmente
// Estos datos se muestran en el drawer y en el dashboard
// ============================================
interface UserData {
  loftName: string | null;
  username: string;
  loftPhoto: string | null;
  location: string | null;
}

// ============================================
// Plan de la app (v4.7.0 — freemium real, sin trial)
// ============================================
export type PlanId = 'free' | 'pro';

export interface PlanInfo {
  plan: PlanId;
  /** Límites del plan Free por entidad (fuente: src/lib/freemium.ts) */
  limits: Record<string, number> | null;
  /** Uso actual por entidad (barras de progreso de la licencia) */
  usage: Record<string, number> | null;
}

// ============================================
// Interfaz completa del estado de la aplicación
// Define toda la estructura del store
// ============================================
interface AppState {
  // --- Navegación ---
  // Pantalla actual que se está mostrando
  currentScreen: Screen;
  // Pantalla anterior (para animación de retroceso)
  previousScreen: Screen | null;
  // Historial completo de navegación (para goBack)
  navigationHistory: Screen[];
  // Navegar a una pantalla específica
  navigate: (screen: Screen) => void;
  // Volver a la pantalla anterior
  goBack: () => void;

  // --- Drawer (menú lateral) ---
  // Estado de apertura/cierre del drawer
  isDrawerOpen: boolean;
  toggleDrawer: () => void;
  openDrawer: () => void;
  closeDrawer: () => void;

  // --- Estado del usuario ---
  // Indica si el usuario ya completó el registro
  isRegistered: boolean;
  // Indica si el usuario ya completó los tips iniciales
  tipsCompleted: boolean;
  // Datos personales del usuario (nombre, palomar, ubicación, foto)
  userData: UserData | null;
  // Actualizar datos del usuario
  setUserData: (data: Partial<UserData>) => void;
  // Marcar como registrado
  setRegistered: (val: boolean) => void;
  // Marcar tips como completados
  setTipsCompleted: (val: boolean) => void;

  // --- Selección de elementos ---
  // ID de la paloma actualmente seleccionada
  selectedPigeonId: string | null;
  setSelectedPigeonId: (id: string | null) => void;
  // ID de la reproducción actualmente seleccionada
  selectedBreedingId: string | null;
  setSelectedBreedingId: (id: string | null) => void;
  // ID del tratamiento actualmente seleccionado
  selectedTreatmentId: string | null;
  setSelectedTreatmentId: (id: string | null) => void;
  // ID de la captura actualmente seleccionada (edición offline)
  selectedCaptureId: string | null;
  setSelectedCaptureId: (id: string | null) => void;

  // --- Licencia (v4.7.0: freemium real — plan free/pro + uso) ---
  isPremium: boolean;
  plan: PlanId;
  planLimits: Record<string, number> | null;
  planUsage: Record<string, number> | null;
  licenseActivatedAt: string | null;
  licenseExpiresAt: string | null;
  hasPendingRequest: boolean;
  setLicenseStatus: (
    isPremium: boolean,
    activatedAt: string | null,
    expiresAt: string | null,
    hasPending: boolean,
    planInfo?: PlanInfo
  ) => void;
}

// ============================================
// STORE - Creación con Zustand + persist middleware
// Solo se persisten los campos no volátiles:
// isRegistered, tipsCompleted, userData
// ============================================
export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      // --- Navegación ---
      // Pantalla inicial: splash (pantalla de carga)
      currentScreen: 'splash' as Screen,
      previousScreen: null,
      navigationHistory: ['splash'] as Screen[],

      // Navegar a una nueva pantalla:
      // 1. Guardar la pantalla actual como anterior
      // 2. Agregar al historial
      // 3. Actualizar la pantalla actual
      navigate: (screen: Screen) => {
        const { currentScreen, navigationHistory } = get();
        set({
          previousScreen: currentScreen,
          currentScreen: screen,
          navigationHistory: [...navigationHistory, screen],
        });
      },

      // Volver a la pantalla anterior:
      // 1. Remover la pantalla actual del historial
      // 2. La nueva pantalla actual es la última del historial
      goBack: () => {
        const { navigationHistory } = get();
        if (navigationHistory.length <= 1) return; // No hay a dónde volver
        const newHistory = navigationHistory.slice(0, -1);
        const previousScreen = newHistory[newHistory.length - 1];
        set({
          currentScreen: previousScreen,
          previousScreen: get().currentScreen,
          navigationHistory: newHistory,
        });
      },

      // --- Drawer ---
      isDrawerOpen: false,
      toggleDrawer: () => set((state) => ({ isDrawerOpen: !state.isDrawerOpen })),
      openDrawer: () => set({ isDrawerOpen: true }),
      closeDrawer: () => set({ isDrawerOpen: false }),

      // --- Estado del usuario ---
      isRegistered: false,
      tipsCompleted: false,
      userData: null,

      // Actualizar datos del usuario (merge parcial)
      setUserData: (data: Partial<UserData>) => {
        const currentData = get().userData;
        set({
          userData: {
            loftName: currentData?.loftName ?? null,
            username: currentData?.username ?? '',
            loftPhoto: currentData?.loftPhoto ?? null,
            location: currentData?.location ?? null,
            ...data,
          },
        });
      },

      setRegistered: (val: boolean) => set({ isRegistered: val }),
      setTipsCompleted: (val: boolean) => set({ tipsCompleted: val }),

      // --- Selección de elementos ---
      selectedPigeonId: null,
      setSelectedPigeonId: (id: string | null) => set({ selectedPigeonId: id }),
      selectedBreedingId: null,
      setSelectedBreedingId: (id: string | null) => set({ selectedBreedingId: id }),
      selectedTreatmentId: null,
      setSelectedTreatmentId: (id: string | null) => set({ selectedTreatmentId: id }),
      selectedCaptureId: null,
      setSelectedCaptureId: (id: string | null) => set({ selectedCaptureId: id }),

      // --- Licencia (v4.7.0: freemium real — plan free/pro + uso) ---
      isPremium: false,
      plan: 'free' as PlanId,
      planLimits: null,
      planUsage: null,
      licenseActivatedAt: null,
      licenseExpiresAt: null,
      hasPendingRequest: false,
      setLicenseStatus: (
        isPremium: boolean,
        activatedAt: string | null,
        expiresAt: string | null,
        hasPending: boolean,
        planInfo?: PlanInfo
      ) =>
        set({
          isPremium,
          licenseActivatedAt: activatedAt,
          licenseExpiresAt: expiresAt,
          hasPendingRequest: hasPending,
          plan: planInfo?.plan ?? (isPremium ? 'pro' : 'free'),
          planLimits: planInfo?.limits ?? null,
          planUsage: planInfo?.usage ?? null,
        }),
    }),
    {
      // Nombre de la clave en localStorage
      name: 'palomagest-storage',
      // Solo persistir estos campos (no el estado de navegación ni drawer)
      partialize: (state) => ({
        isRegistered: state.isRegistered,
        tipsCompleted: state.tipsCompleted,
        userData: state.userData,
        isPremium: state.isPremium,
        plan: state.plan,
        planLimits: state.planLimits,
        planUsage: state.planUsage,
        licenseActivatedAt: state.licenseActivatedAt,
        licenseExpiresAt: state.licenseExpiresAt,
        hasPendingRequest: state.hasPendingRequest,
      }),
    }
  )
);
