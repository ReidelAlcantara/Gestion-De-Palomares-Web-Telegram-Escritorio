// ============================================
// QVAPAY PROVIDER - PalomaGest (F2)
// ============================================
// Contorno de la plataforma 'qvapay' (mini-app dentro de la app
// de QvaPay). Se monta DENTRO del ThemeProvider (page.tsx) porque
// sincroniza el tema nativo con next-themes.
//
// Responsabilidades (plan §7-F2, docs /docs/miniapps/sdk):
//  - Detectar el puente window.QvaPay (o el evento qvapay:ready).
//  - Q.ready() al arrancar (quita el loader nativo).
//  - Tema: getTheme() → next-themes + on('themeChanged') en caliente.
//  - Colores de marca: ui.colors.set({ header }) (3.7.1+, opcional).
//  - Header nativo: clase `in-qvapay` en <html> (CSS oculta nuestra
//    barra propia — directriz: nunca doble barra) + subtitle por
//    pantalla + 2 acciones (buscar / notificaciones).
//  - Botón atrás: la SPA no usa el historial del navegador →
//    backButton.set({ visible }) dinámico + on('backButton') →
//    goBack() del store (espejo de AndroidBackHandler).
//  - Idioma: launchParams.language distinto de español → aviso
//    único de que la app está en español (v1; base para i18n).
//  - Logout → Q.close() (volver al catálogo de mini-apps).
//
// Fuera de la mini-app (web, APK, Telegram, navegador) el provider
// no hace NADA: solo aporta el contexto con isQvaPay=false.
// ============================================
'use client';

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useTheme } from 'next-themes';
import { toast } from 'sonner';
import { useAppStore } from '@/store/app-store';
import {
  isQvaPayBridge,
  screenSubtitle,
  hasRealBackTarget,
  type QvaPayBridge,
} from '@/lib/qvapay-client';

// ============================================
// Contexto
// ============================================
interface QvaPayContextType {
  /** ¿Estamos dentro de la mini-app de QvaPay? */
  isQvaPay: boolean;
  /** Idioma de la app anfitriona (launchParams.language), si se conoce */
  language: string | null;
}

const QvaPayContext = createContext<QvaPayContextType>({
  isQvaPay: false,
  language: null,
});

export const useQvaPay = () => useContext(QvaPayContext);

// ============================================
// Constantes
// ============================================

// Azul institucional de PalomaGest (mismo que msapplication-TileColor)
const BRAND_HEADER_COLOR = '#01084E';

// Ventana del doble-toque de "atrás" en la raíz (ms) — igual que APK
const DOUBLE_PRESS_WINDOW = 2000;

// ============================================
// Provider
// ============================================
interface QvaPayProviderProps {
  children: ReactNode;
}

export function QvaPayProvider({ children }: QvaPayProviderProps) {
  // F2-fix (2026-11-11): inicializador perezoso — si el puente ya existe
  // (sdk-sim beforeInteractive / SDK nativo de la app), isQvaPay es true
  // DESDE EL PRIMER RENDER. Antes el estado nacía en false y se activaba
  // en el effect del provider: las pantallas de login renderizaban un
  // frame la rama web (solo Google) antes de cambiar a QvaPayLoginCard
  // — con el bucle cerrar↔reabrir del simulador ese flash se repetía en
  // cada ciclo («solo veo Google»). El evento qvapay:ready del listener
  // sigue cubriendo la carrera residual del puente tardío.
  const [isQvaPay, setIsQvaPay] = useState(() => isQvaPayBridge());
  const [language, setLanguage] = useState<string | null>(null);
  const { setTheme } = useTheme();

  // Estado de navegación (para subtítulo + visibilidad del botón atrás)
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigationHistory = useAppStore((s) => s.navigationHistory);
  const isDrawerOpen = useAppStore((s) => s.isDrawerOpen);

  const lastBackPressRef = useRef(0);

  // ============================================
  // 1) Adjuntar el puente UNA VEZ (al montar)
  //    El 99% de las veces window.QvaPay ya existe (inyectado antes
  //    de cargar / sdk-sim beforeInteractive). El evento cubre la
  //    carrera residual del simulador.
  // ============================================
  const bridgeRef = useRef<QvaPayBridge | null>(null);

  useEffect(() => {
    let disposed = false;
    let cleanupOnce: (() => void) | null = null;

    const setup = (Q: QvaPayBridge) => {
      if (disposed) return;
      bridgeRef.current = Q;
      setIsQvaPay(true);
      setLanguage(Q.launchParams?.language ?? null);

      // --- Ciclo de vida: quitar el loader nativo cuanto antes ---
      Q.ready?.().catch(() => { /* el loader también se quita al cargar */ });

      // --- Tema inicial + cambios en caliente ---
      const applyTheme = (t: { mode?: 'light' | 'dark' } | null | undefined) => {
        if (t?.mode) setTheme(t.mode === 'dark' ? 'dark' : 'light');
      };
      Q.getTheme?.().then(applyTheme).catch(() => { /* sin tema: queda el actual */ });
      Q.on?.('themeChanged', applyTheme);

      // --- Colores de marca (QvaPay 3.7.1+; opcional si no existe) ---
      if (Q.ui?.colors) {
        Q.ui.colors.set({ header: BRAND_HEADER_COLOR }).catch(() => {
          /* color de marca opcional: sin él, barra con tema de la app */
        });
      }

      // --- Header nativo (QvaPay 3.7.0+) ---
      // La clase in-qvapay oculta NUESTRA barra (globals.css) para
      // cumplir la directriz "no pintes otra barra propia debajo".
      let handleHeaderAction: ((payload: { id: string }) => void) | null = null;
      if (Q.ui?.header) {
        document.documentElement.classList.add('in-qvapay');

        Q.ui.header
          .set({
            subtitle: 'PalomaGest',
            actions: [
              { id: 'search', icon: 'search', label: 'Buscar' },
              { id: 'bell', icon: 'bell', label: 'Notificaciones' },
            ],
          })
          .catch(() => { /* header sin personalizar: sigue funcionando */ });

        handleHeaderAction = ({ id }: { id: string }) => {
          if (id === 'search') {
            window.dispatchEvent(new CustomEvent('palomagest:open-search'));
          } else if (id === 'bell') {
            window.dispatchEvent(new CustomEvent('palomagest:open-notifications'));
          }
        };
        Q.on?.('headerAction', handleHeaderAction);
      }

      // --- Botón atrás (SPA sin historial del navegador) ---
      // Con visible:false el botón izquierdo vuelve a ser la X nativa
      // (cierra la mini-app); con true es flecha y emite 'backButton'.
      // La visibilidad se recalcula en el effect de navegación.
      const handleBack = () => {
        const { isDrawerOpen: drawerOpen, closeDrawer, navigationHistory: history, goBack } =
          useAppStore.getState();

        // 1) Drawer abierto → cerrarlo
        if (drawerOpen) {
          closeDrawer();
          return;
        }

        // 2) Pantalla anterior real → retroceder
        if (hasRealBackTarget(history)) {
          goBack();
          return;
        }

        // 3) Raíz → doble pulsación para cerrar la mini-app
        const now = Date.now();
        if (now - lastBackPressRef.current < DOUBLE_PRESS_WINDOW) {
          Q.close?.().catch(() => { /* el menú ⋯ siempre puede cerrar */ });
        } else {
          lastBackPressRef.current = now;
          toast('Pulsa atrás de nuevo para salir', { duration: DOUBLE_PRESS_WINDOW });
        }
      };
      Q.on?.('backButton', handleBack);

      // --- Cerrar sesión → cerrar la mini-app (volver al catálogo) ---
      const handleLogout = () => {
        Q.close?.().catch(() => { /* best-effort */ });
      };
      window.addEventListener('palomagest:auth-logout', handleLogout);

      // --- Idioma distinto de español: aviso único (v1 español-only) ---
      const lang = (Q.launchParams?.language || '').toLowerCase();
      if (lang.startsWith('en') || lang.startsWith('pt')) {
        toast('PalomaGest está disponible en español de momento', { duration: 6000 });
      }

      cleanupOnce = () => {
        Q.off?.('themeChanged', applyTheme);
        if (handleHeaderAction) Q.off?.('headerAction', handleHeaderAction);
        Q.off?.('backButton', handleBack);
        window.removeEventListener('palomagest:auth-logout', handleLogout);
        document.documentElement.classList.remove('in-qvapay');
      };
    };

    if (isQvaPayBridge() && window.QvaPay) {
      setup(window.QvaPay);
    } else {
      // Carrera residual del simulador: el puente llega tarde
      const onReady = () => {
        if (!disposed && isQvaPayBridge() && window.QvaPay) setup(window.QvaPay);
      };
      window.addEventListener('qvapay:ready', onReady, { once: true });
      return () => {
        disposed = true;
        window.removeEventListener('qvapay:ready', onReady);
        cleanupOnce?.();
      };
    }

    return () => {
      disposed = true;
      cleanupOnce?.();
    };
    // Deps vacías a propósito: el puente se adjunta UNA vez al montar.
    // setTheme (next-themes) es estable y no necesita estar aquí.
  }, []);

  // ============================================
  // 2) Subtítulo del header + visibilidad del botón atrás
  //    por pantalla (se recalcula en cada navegación)
  // ============================================
  useEffect(() => {
    const Q = bridgeRef.current;
    if (!isQvaPay || !Q?.ui?.header) return;

    const subtitle = screenSubtitle(currentScreen);
    Q.ui.header
      .set({ subtitle: subtitle ?? null })
      .catch(() => { /* subtítulo es cosmético */ });

    // Flecha si hay a dónde volver (o el drawer está abierto y hay
    // que poder salir de él con atrás); en la raíz, la X nativa.
    const visible = hasRealBackTarget(navigationHistory) || isDrawerOpen;
    Q.ui.backButton?.set?.({ visible }).catch(() => { /* best-effort */ });
  }, [isQvaPay, currentScreen, navigationHistory, isDrawerOpen]);

  return (
    <QvaPayContext.Provider value={{ isQvaPay, language }}>
      {children}
    </QvaPayContext.Provider>
  );
}
