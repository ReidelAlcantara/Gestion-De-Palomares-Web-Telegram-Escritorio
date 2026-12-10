// ============================================
// APP SHELL - Contenedor Principal - PalomaGest
// - Header oculto en splash/tips/register/web-login/landing
// - Drawer lateral
// - AnimatePresence para transiciones suaves
// - Mobile-first (max-width 480px)
// - Plataformas: Telegram, Web/PWA, Browser
// ============================================
'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore, type Screen } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/api';
// V5 Fase A (P8-1/P8-2): rehidratación post-montaje del idioma y del
// contexto de cuidador (skipHydration en ambos stores evita romper la
// hidratación de React con el HTML generado en el servidor).
import { rehydrateLocale } from '@/lib/i18n-store';
import { rehydrateLoftContext } from '@/lib/loft-context-store';
import { useDrawerNavigation, useWebShell, useSyncPlatformWebClass } from '@/components/hooks/usePlatformLayout';
import { useSwUpdateToast } from '@/hooks/useSwUpdateToast';
import { Header } from './Header';
import { Drawer } from './Drawer';
import { WebShellRail } from './WebShellRail';
import { SplashScreen } from '@/components/screens/SplashScreen';
import { AccountScreen } from '@/components/screens/auth/AccountScreen';
import { LoftSetupScreen } from '@/components/screens/auth/LoftSetupScreen';
import { WebLoginScreen } from '@/components/screens/auth/WebLoginScreen';
import { LandingScreen } from '@/components/screens/LandingScreen';
import { CommandPalette } from './CommandPalette';
import { AndroidBackHandler } from './AndroidBackHandler';
import { BottomNav } from './BottomNav';
import { UpdateDialog } from './UpdateDialog';
import { OnboardingWizard } from '@/components/onboarding/OnboardingWizard';
import { isTourCompleted } from '@/lib/flow';
import { getTelegramIdentityChoice } from '@/lib/telegram-identity';
import { DashboardScreen } from '@/components/screens/DashboardScreen';
// P0-W2 (auditoría 2026-11-10): boundary por pantalla — un error de
// render ya no tumba la app entera (antes: pantalla en blanco total)
import { ScreenErrorBoundary } from '@/components/layout/ScreenErrorBoundary';
import { MiPalomarScreen } from '@/components/screens/modules/MiPalomarScreen';

// ============================================
// Sprint 3 (auditoría 2026-11-14): code-splitting
// ============================================
// Las pantallas fuera del flujo núcleo (splash → auth → dashboard /
// mi-palomar) se cargan bajo demanda con next/dynamic: el JS inicial
// de la mini-app deja de incluir ~20 pantallas de módulo — recharts
// (Estadísticas), formularios y detalles incluidos — y cada módulo se
// descarga en su primera visita con un spinner de transición.
// El mapa screenComponents no cambia: los dynamic() devuelven
// componentes normales.
// ============================================
import dynamic from 'next/dynamic';
import { Loader2 } from 'lucide-react';

const LazyScreenFallback = () => (
  <div className="min-h-screen flex items-center justify-center">
    <Loader2 className="size-8 text-primary animate-spin" />
  </div>
);

const AddPigeonForm = dynamic(() => import('@/components/pigeon/AddPigeonForm').then(m => m.AddPigeonForm), { loading: LazyScreenFallback });
const PigeonProfileScreen = dynamic(() => import('@/components/pigeon/PigeonProfileScreen').then(m => m.PigeonProfileScreen), { loading: LazyScreenFallback });
const ReproduccionScreen = dynamic(() => import('@/components/screens/modules/ReproduccionScreen').then(m => m.ReproduccionScreen), { loading: LazyScreenFallback });
const AddBreedingForm = dynamic(() => import('@/components/breeding/AddBreedingForm').then(m => m.AddBreedingForm), { loading: LazyScreenFallback });
const BreedingDetailScreen = dynamic(() => import('@/components/breeding/BreedingDetailScreen').then(m => m.BreedingDetailScreen), { loading: LazyScreenFallback });
// V5 Fase B (P1): planificador de cruces (carga perezosa igual que el resto)
const CrossPlannerScreen = dynamic(() => import('@/components/breeding/CrossPlannerScreen').then(m => m.CrossPlannerScreen), { loading: LazyScreenFallback });
const TratamientosScreen = dynamic(() => import('@/components/screens/modules/TratamientosScreen').then(m => m.TratamientosScreen), { loading: LazyScreenFallback });
const AddTreatmentForm = dynamic(() => import('@/components/treatment/AddTreatmentForm').then(m => m.AddTreatmentForm), { loading: LazyScreenFallback });
const TreatmentDetailScreen = dynamic(() => import('@/components/treatment/TreatmentDetailScreen').then(m => m.TreatmentDetailScreen), { loading: LazyScreenFallback });
const CapturasScreen = dynamic(() => import('@/components/screens/modules/CapturasScreen').then(m => m.CapturasScreen), { loading: LazyScreenFallback });
const AddCaptureForm = dynamic(() => import('@/components/capture/AddCaptureForm').then(m => m.AddCaptureForm), { loading: LazyScreenFallback });
const CaptureDetailScreen = dynamic(() => import('@/components/capture/CaptureDetailScreen').then(m => m.CaptureDetailScreen), { loading: LazyScreenFallback });
const EditCaptureForm = dynamic(() => import('@/components/capture/EditCaptureForm').then(m => m.EditCaptureForm), { loading: LazyScreenFallback });
const CompeticionesScreen = dynamic(() => import('@/components/screens/modules/CompeticionesScreen').then(m => m.CompeticionesScreen), { loading: LazyScreenFallback });
const CompraVentaScreen = dynamic(() => import('@/components/screens/modules/CompraVentaScreen').then(m => m.CompraVentaScreen), { loading: LazyScreenFallback });
const AddTransactionForm = dynamic(() => import('@/components/transaction/AddTransactionForm').then(m => m.AddTransactionForm), { loading: LazyScreenFallback });
const EstadisticasScreen = dynamic(() => import('@/components/screens/modules/EstadisticasScreen').then(m => m.EstadisticasScreen), { loading: LazyScreenFallback });
// V5 Fase G (P5): pantalla del copiloto IA — chat + hallazgos + herramientas
const CopilotoScreen = dynamic(() => import('@/components/screens/modules/CopilotoScreen').then(m => m.CopilotoScreen), { loading: LazyScreenFallback });
const ConfiguracionScreen = dynamic(() => import('@/components/screens/modules/ConfiguracionScreen').then(m => m.ConfiguracionScreen), { loading: LazyScreenFallback });
const LicenciaScreen = dynamic(() => import('@/components/screens/modules/LicenciaScreen').then(m => m.LicenciaScreen), { loading: LazyScreenFallback });
const AdminScreen = dynamic(() => import('@/components/screens/modules/AdminScreen').then(m => m.AdminScreen), { loading: LazyScreenFallback });

// ============================================
// Pantallas donde NO se muestra el Header
// (pantallas de flujo inicial y pantallas modales de pantalla completa)
// ============================================
const noHeaderScreens: Screen[] = [
  'splash',
  // v4.26.0: el tour de bienvenida (replay desde Configuración) es
  // pantalla completa sin chrome — igual que el splash
  'tour',
  'register',
  'loft-setup',
  'desktop-login',
  'landing',
  // Los formularios modales de pantalla completa tampoco muestran header
  'mi-palomar-add',
  'mi-palomar-profile',
  'reproduccion-add',
  'reproduccion-plan',
  'reproduccion-detail',
  'tratamientos-add',
  'tratamientos-detail',
  'capturas-add',
  'capturas-detail',
  'capturas-edit',
  'compra-venta-add',
];

// ============================================
// Variantes de animación para transiciones de página
// ============================================
const pageVariants = {
  initial: {
    opacity: 0,
    x: 30,
  },
  animate: {
    opacity: 1,
    x: 0,
  },
  exit: {
    opacity: 0,
    x: -30,
  },
};

// ============================================
// PANTALLA 'tour' — replay del tour de bienvenida (v4.26.0)
// Se llega desde Configuración («Ver tutorial»): mismas láminas de
// la primera vez en modo replay — sin pasos de setup/seed (no se
// re-siembran catálogos existentes) y sin tocar flags. Al terminar
// (u omitir) vuelve al dashboard.
// ============================================
function TourReplayScreen() {
  const navigate = useAppStore((s) => s.navigate);
  return <OnboardingWizard mode="replay" onComplete={() => navigate('dashboard')} />;
}

// ============================================
// Mapa de pantallas: asocia cada Screen con su componente
// Los formularios modales (mi-palomar-add, mi-palomar-profile)
// usan sus propios componentes con diseño full-screen
// ============================================
const screenComponents: Record<Screen, React.ComponentType> = {
  splash: SplashScreen,
  landing: LandingScreen,
  // v4.26.0: replay del tour de bienvenida (desde Configuración) —
  // misma láminas de la primera vez, sin setup ni seed
  tour: TourReplayScreen,
  // v4.0.0: flujo Cuenta (paso 1) → Configurar Palomar (paso 2)
  register: AccountScreen,
  'loft-setup': LoftSetupScreen,
  'desktop-login': WebLoginScreen,
  dashboard: DashboardScreen,
  // Módulo Mi Palomar: listado, formulario de alta y perfil
  'mi-palomar': MiPalomarScreen,
  'mi-palomar-add': AddPigeonForm,
  'mi-palomar-profile': PigeonProfileScreen,
  // Módulo Reproducción: listado, formulario y detalle
  reproduccion: ReproduccionScreen,
  'reproduccion-add': AddBreedingForm,
  'reproduccion-detail': BreedingDetailScreen,
  // V5 Fase B (P1): planificador de cruces con COI
  'reproduccion-plan': CrossPlannerScreen,
  // Módulo Tratamientos Médicos: listado, formulario y detalle
  tratamientos: TratamientosScreen,
  'tratamientos-add': AddTreatmentForm,
  'tratamientos-detail': TreatmentDetailScreen,
  // Módulo Capturas
  capturas: CapturasScreen,
  'capturas-add': AddCaptureForm,
  'capturas-detail': CaptureDetailScreen,
  'capturas-edit': EditCaptureForm,
  competiciones: CompeticionesScreen,
  'compra-venta': CompraVentaScreen,
  'compra-venta-add': AddTransactionForm,
  estadisticas: EstadisticasScreen,
  copiloto: CopilotoScreen,
  configuracion: ConfiguracionScreen,
  licencia: LicenciaScreen,
  admin: AdminScreen,
};

// ============================================
// Componente AppShell exportado
// ============================================
export function AppShell() {
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigate = useAppStore((s) => s.navigate);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const setLicenseStatus = useAppStore((s) => s.setLicenseStatus);
  const isPremium = useAppStore((s) => s.isPremium);
  const { platform, user, isAuthenticated, isLoading: authLoading } = useAuth();

  const [isCheckingLicense, setIsCheckingLicense] = useState(true);

  // v4.0.0: el drawer lateral SOLO en APK nativa y Telegram MiniApp.
  // En web/PWA la navegación completa vive en la barra inferior
  // flotante + hoja "Más" (BottomNav). useSyncExternalStore resuelve
  // SSR/hidratación sin setState en effects.
  const drawerEnabled = useDrawerNavigation();

  // Rediseño web (sesión 22): rail lateral de escritorio — SOLO en
  // plataforma web (navegador/PWA) con viewport ≥1024px. Cuando está
  // activo, la barra flotante se oculta (CSS .bottomnav-web con el rail
  // montado) y el contenedor le cede sitio (padding-left). QvaPay /
  // Telegram / APK no montan el rail: su chrome queda intacto.
  const webShell = useWebShell();

  // Fix 2026-11-14 (layout roto en producción): sincroniza la clase
  // platform-web post-hidratación. El script anti-flash corre al final
  // de la cadena beforeInteractive y si el CDN de telegram.org falla,
  // Next aborta la cadena → sin clase → contenido bajo el rail. Este
  // effect es el respaldo que garantiza la clase en web real.
  useSyncPlatformWebClass();

  // Fase 3 (ítem 7 — PG-30): cuando un SW nuevo toma el control con la
  // pestaña abierta (skipWaiting+clientsClaim, lección W-4), un aviso
  // no bloqueante ofrece la recarga — la pestaña nunca se tumba sola
  useSwUpdateToast();

  // ============================================
  // v4.26.0 — TOUR DE BIENVENIDA tras la presentación
  // ============================================
  // Directriz del dueño: el tutorial va LUEGO de la pantalla de
  // presentación (ANTES se disparaba al entrar por primera vez al
  // módulo Configuración y solo configuraba listas). Ahora:
  // overlay a pantalla completa en cuanto hay sesión y el splash
  // terminó — funciona igual venga del splash directo (Telegram con
  // initData), del login web o del loft-setup de un registro nuevo,
  // sin tocar la frágil decisión de navegación del splash.
  // Exclusiones de pantalla: 'splash' (no tapar la presentación) y
  // 'loft-setup' (el usuario nuevo termina de configurar su palomar
  // primero); sin sesión isAuthenticated ya lo excluye.
  // Se muestra UNA vez por usuario (flag TOUR_KEY, v4.26.0 — clave
  // NUEVA: también lo ven los registrados antes de esta versión, por
  // encargo explícito). El estado es derivado (mismo patrón v4.2.0
  // del onboarding viejo): el flag se lee por identidad y
  // "dismissed" se activa por evento al terminar.
  const tourCompleted = useMemo(
    () => isTourCompleted(user?.id),
    [user?.id]
  );
  const [tourDismissed, setTourDismissed] = useState(false);
  const showTour =
    isAuthenticated &&
    !tourCompleted &&
    !tourDismissed &&
    currentScreen !== 'splash' &&
    currentScreen !== 'loft-setup';

  // SAFE AREA APK (Capacitor): marcar <html> con
  // `capacitor-native` para activar las reglas de
  // safe-area (header bajo barra de estado, barra
  // inferior bajo barra de gestos). Solo afecta al
  // APK; web/PWA/Telegram quedan intactos.
  // ============================================
  useEffect(() => {
    const isNativeApp = !!(window as any).Capacitor?.isNativePlatform?.();
    if (isNativeApp) {
      document.documentElement.classList.add('capacitor-native');
    }
  }, []);

  // ============================================
  // V5 Fase A (P8-1/P8-2): rehidratar idioma (i18n ES/EN) y contexto de
  // cuidador DESPUÉS del primer render. Ambos stores persisten en
  // localStorage con skipHydration: el HTML del servidor se genera en
  // español y sobre el propio palomar — React 19 exige que el primer
  // render del cliente coincida; si el usuario había elegido EN o
  // colaborar en otro palomar, la UI cambia justo después de montarse
  // (en caliente, sin recargar la sesión — criterio de salida P8-2).
  // ============================================
  useEffect(() => {
    rehydrateLocale();
    rehydrateLoftContext();
  }, []);

  // ============================================
  // Redirigir a web-login si es web y no autenticado
  // (plataforma 'web' cubre navegador, PWA en escritorio y PWA en móvil)
  // ============================================
  useEffect(() => {
    if (authLoading) return;

    // v4.0.0: 'register' (crear cuenta) es accesible SIN sesión en web
    // (el punto de entrada desde el landing "Empezar Gratis").
    if (platform === 'web' && !isAuthenticated) {
      if (currentScreen !== 'desktop-login' && currentScreen !== 'register') {
        navigate('desktop-login');
      }
    }

    // v4.6.0 (auth exclusiva): en la mini-app de Telegram sin sesión
    // viva y sesión cerrada a propósito ('logged-out') → pantalla de
    // acceso (que ofrece SOLO «Continuar con Telegram»).
    // Sin elección guardada NO se redirige: es el comportamiento
    // histórico del canal (initData autentica al usuario existente).
    if (platform === 'telegram' && !isAuthenticated) {
      const choice = getTelegramIdentityChoice();
      if (
        choice === 'logged-out' &&
        currentScreen !== 'desktop-login' &&
        currentScreen !== 'register' &&
        currentScreen !== 'landing'
      ) {
        navigate('desktop-login');
      }
    }

    // F2-fix (2026-11-11, revisión del simulador): en la mini-app de
    // QvaPay sin sesión viva el único destino válido es el login de
    // QvaPay (register → QvaPayLoginCard — directriz oficial: ningún
    // otro método de login dentro del contenedor). ANTES no había
    // redirect para esta plataforma: una sesión caducada dejaba la
    // pantalla actual (dashboard/landing con Google) haciendo llamadas
    // sin sesión. Se exceptúa 'splash' (el temporizador del splash
    // decide a los 3 s con la sesión ya resuelta — no cortar su
    // animación) y 'loft-setup' (onboarding previo a la puerta de
    // licencia, solo alcanzable autenticado).
    if (platform === 'qvapay' && !isAuthenticated) {
      if (
        currentScreen !== 'register' &&
        currentScreen !== 'loft-setup' &&
        currentScreen !== 'splash'
      ) {
        navigate('register');
      }
    }

    // v4.7.0 (freemium real): SIN puerta de licencia — el plan Free
    // usa la app completa dentro de sus límites (8 palomas, 2
    // reproducciones, ...). El upgrade a Pro aparece al alcanzar un
    // límite (402 FREE_LIMIT_REACHED en el formulario) o desde la
    // pantalla de Licencia del menú.
  }, [platform, isAuthenticated, authLoading, currentScreen, navigate]);

  // ============================================
  // Sincronizar estado de licencia al iniciar
  // (v4.7.0: plan free/pro + límites + uso — sin trial)
  // ============================================
  useEffect(() => {
    const checkLicense = async () => {
      try {
        const res = await apiFetch('/api/license/status');
        if (res.ok) {
          const data = await res.json();
          setLicenseStatus(
            data.isPremium,
            data.license?.activatedAt || null,
            data.license?.expiresAt || null,
            !!data.pendingRequest,
            {
              plan: data.plan === 'pro' ? 'pro' : 'free',
              limits: data.limits ?? null,
              usage: data.usage ?? null,
            }
          );
        }
      } catch (error) {
        console.error('Error checking license on mount:', error);
      } finally {
        setIsCheckingLicense(false);
      }
    };

    checkLicense();
  }, [setLicenseStatus]);
  // Referencia al contenedor para detectar touch desde el borde izquierdo
  const containerRef = useRef<HTMLDivElement>(null);

  // Determinar si se debe mostrar el header
  const showHeader = !noHeaderScreens.includes(currentScreen);
  // v4.3.8: el landing usa su propio contenedor simétrico (landing-shell)
  const isLandingScreen = currentScreen === 'landing';

  // Componente de la pantalla actual
  const CurrentScreenComponent = screenComponents[currentScreen];

  // ============================================
  // Detector de swipe desde el borde izquierdo
  // Permite abrir el drawer deslizando desde el borde
  // Solo se activa en pantallas que tienen header (no en modales)
  // ============================================
  useEffect(() => {
    if (!showHeader || !drawerEnabled) return; // Swipe solo donde hay drawer (APK/Telegram)
    const container = containerRef.current;
    if (!container) return;

    let touchStartX = 0;
    let touchStartY = 0;

    const handleTouchStart = (e: TouchEvent) => {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    };

    const handleTouchEnd = (e: TouchEvent) => {
      const touchEndX = e.changedTouches[0].clientX;
      const touchEndY = e.changedTouches[0].clientY;
      const diffX = touchEndX - touchStartX;
      const diffY = Math.abs(touchEndY - touchStartY);

      // Solo si: empezó en los primeros 30px del borde izquierdo,
      // deslizó más de 60px horizontalmente, y fue más horizontal que vertical
      if (touchStartX < 30 && diffX > 60 && diffY < diffX) {
        import('@/store/app-store').then(({ useAppStore }) => {
          useAppStore.getState().openDrawer();
        });
      }
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: true });
    container.addEventListener('touchend', handleTouchEnd, { passive: true });

    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
      container.removeEventListener('touchend', handleTouchEnd);
    };
  }, [showHeader, drawerEnabled]);

  return (
    // Contenedor principal con ancho máximo de 480px
    // Rediseño web (sesión 22): `bottomnav-web` permite ocultar la barra
    // flotante en CSS cuando el rail de escritorio está montado.
    // v4.3.8: el landing es una página pública de marketing — NO usa el
    // shell de escritorio (rail + hueco de 220px): `landing-shell` lo
    // centra simétrico y le da todo el ancho disponible (ver globals.css).
    <div
      ref={containerRef}
      className={`app-container bg-background${showHeader ? '' : ' safe-top'}${webShell && !isLandingScreen ? ' bottomnav-web' : ''}${isLandingScreen ? ' landing-shell' : ''}`}
    >
      {/* Header: se muestra en todas las pantallas excepto splash/tips/register/desktop-login y modales full-screen */}
      {showHeader && <Header />}

      {/* Drawer lateral — SOLO APK nativa + Telegram (v4.0.0).
          En web/PWA se eliminó: la navegación vive en la barra
          inferior flotante con hoja "Más" (ver BottomNav). */}
      {drawerEnabled && <Drawer />}

      {/* Rail lateral de escritorio (rediseño web, sesión 22): solo
          plataforma web con viewport ≥1024px. Sustituye a la barra
          flotante en escritorio. v4.3.8: NO en el landing (página
          pública de marketing: sin rail ni su hueco). */}
      {webShell && !isLandingScreen && <WebShellRail />}

      {/* Command Palette (Ctrl+K / Cmd+K) */}
      <CommandPalette />

      {/* Bottom Navigation (solo móvil) */}
      {showHeader && <BottomNav />}

      {/* Update Dialog (detecta nuevas versiones automáticamente) */}
      <UpdateDialog />

      {/* Botón de retroceso de Android → navegación interna */}
      <AndroidBackHandler />

      {/* Tour de bienvenida (v4.26.0): overlay tras la presentación,
          primera vez por usuario — el replay vive en la pantalla
          'tour' desde Configuración */}
      {showTour && (
        <OnboardingWizard mode="first-run" onComplete={() => setTourDismissed(true)} />
      )}

      {/* Contenedor de pantallas con animaciones */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentScreen}
          variants={pageVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={{
            type: 'tween' as const,
            ease: 'easeInOut' as const,
            duration: 0.25,
          }}
        >
          {/* P0-W2: el error de una pantalla queda contenido aquí —
              header, drawer y navegación siguen vivos */}
          <ScreenErrorBoundary screen={currentScreen} onNavigateDashboard={() => navigate('dashboard')}>
            {/* P0-W1: defensa extra — si el estado interno llegara a una
                pantalla sin componente, se muestra el dashboard en vez de
                romper el render (undefined como componente = crash) */}
            {CurrentScreenComponent ? (
              <CurrentScreenComponent />
            ) : (
              <DashboardScreen />
            )}
          </ScreenErrorBoundary>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
