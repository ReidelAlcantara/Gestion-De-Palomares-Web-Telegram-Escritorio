// ============================================
// APP SHELL - Contenedor Principal - PalomaGest
// Componente wrapper que orquesta toda la navegación SPA:
// - Renderiza el Header (excepto en splash/tips/register/desktop-login)
// - Renderiza el Drawer (Sheet lateral)
// - Renderiza la pantalla actual según Zustand store
// - AnimatePresence para transiciones suaves entre pantallas
// - Contenedor máximo 480px centrado (mobile-first)
// - Soporte multiplataforma: Telegram, Desktop (Tauri), Browser
//
// Este es el componente principal que se monta en page.tsx
// ============================================
'use client';

import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAppStore, type Screen } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { apiFetch } from '@/lib/api';
import { Header } from './Header';
import { Drawer } from './Drawer';
import { SplashScreen } from '@/components/screens/SplashScreen';
import { TipsScreen } from '@/components/screens/TipsScreen';
import { RegisterScreen } from '@/components/screens/RegisterScreen';
import { DesktopLoginScreen } from '@/components/screens/auth/DesktopLoginScreen';
import { DashboardScreen } from '@/components/screens/DashboardScreen';
import { MiPalomarScreen } from '@/components/screens/modules/MiPalomarScreen';
import { AddPigeonForm } from '@/components/pigeon/AddPigeonForm';
import { PigeonProfileScreen } from '@/components/pigeon/PigeonProfileScreen';
import { ReproduccionScreen } from '@/components/screens/modules/ReproduccionScreen';
import { AddBreedingForm } from '@/components/breeding/AddBreedingForm';
import { BreedingDetailScreen } from '@/components/breeding/BreedingDetailScreen';
import { TratamientosScreen } from '@/components/screens/modules/TratamientosScreen';
import { AddTreatmentForm } from '@/components/treatment/AddTreatmentForm';
import { TreatmentDetailScreen } from '@/components/treatment/TreatmentDetailScreen';
import { CapturasScreen } from '@/components/screens/modules/CapturasScreen';
import { AddCaptureForm } from '@/components/capture/AddCaptureForm';
import { CaptureDetailScreen } from '@/components/capture/CaptureDetailScreen';
import { CompeticionesScreen } from '@/components/screens/modules/CompeticionesScreen';
import { CompraVentaScreen } from '@/components/screens/modules/CompraVentaScreen';
import { AddTransactionForm } from '@/components/transaction/AddTransactionForm';
import { EstadisticasScreen } from '@/components/screens/modules/EstadisticasScreen';
import { ConfiguracionScreen } from '@/components/screens/modules/ConfiguracionScreen';
import { LicenciaScreen } from '@/components/screens/modules/LicenciaScreen';
import { AdminScreen } from '@/components/screens/modules/AdminScreen';

// ============================================
// Pantallas donde NO se muestra el Header
// (pantallas de flujo inicial y pantallas modales de pantalla completa)
// ============================================
const noHeaderScreens: Screen[] = [
  'splash',
  'tips',
  'register',
  'desktop-login',
  // Los formularios modales de pantalla completa tampoco muestran header
  'mi-palomar-add',
  'mi-palomar-profile',
  'reproduccion-add',
  'reproduccion-detail',
  'tratamientos-add',
  'tratamientos-detail',
  'capturas-add',
  'capturas-detail',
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
// Mapa de pantallas: asocia cada Screen con su componente
// Los formularios modales (mi-palomar-add, mi-palomar-profile)
// usan sus propios componentes con diseño full-screen
// ============================================
const screenComponents: Record<Screen, React.ComponentType> = {
  splash: SplashScreen,
  tips: TipsScreen,
  register: RegisterScreen,
  'desktop-login': DesktopLoginScreen,
  dashboard: DashboardScreen,
  // Módulo Mi Palomar: listado, formulario de alta y perfil
  'mi-palomar': MiPalomarScreen,
  'mi-palomar-add': AddPigeonForm,
  'mi-palomar-profile': PigeonProfileScreen,
  // Módulo Reproducción: listado, formulario y detalle
  reproduccion: ReproduccionScreen,
  'reproduccion-add': AddBreedingForm,
  'reproduccion-detail': BreedingDetailScreen,
  // Módulo Tratamientos Médicos: listado, formulario y detalle
  tratamientos: TratamientosScreen,
  'tratamientos-add': AddTreatmentForm,
  'tratamientos-detail': TreatmentDetailScreen,
  // Módulo Capturas
  capturas: CapturasScreen,
  'capturas-add': AddCaptureForm,
  'capturas-detail': CaptureDetailScreen,
  competiciones: CompeticionesScreen,
  'compra-venta': CompraVentaScreen,
  'compra-venta-add': AddTransactionForm,
  estadisticas: EstadisticasScreen,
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
  const { platform, isAuthenticated, isLoading: authLoading } = useAuth();

  const [isCheckingLicense, setIsCheckingLicense] = useState(true);

  // ============================================
  // Redirigir a desktop-login si es desktop y no autenticado
  // ============================================
  useEffect(() => {
    // No bloquear si está cargando licencia, dejar que el renderizado fluya
    if (authLoading) return; 

    if ((platform === 'desktop' || platform === 'mobile') && !isAuthenticated) {
      // En desktop/mobile sin autenticación: mostrar login
      if (currentScreen !== 'desktop-login') {
        navigate('desktop-login');
      }
    }

    // 3. Si está autenticado pero NO es premium (y no estamos cargando auth/licencia),
    // forzar ir a la pantalla de licencia (Bloqueo de app)
    if (isAuthenticated && !isPremium && currentScreen !== 'licencia' && currentScreen !== 'configuracion') {
      console.log('[AppShell] Acceso expirado. Redirigiendo a licencia.');
      navigate('licencia');
      return;
    }
  }, [platform, isAuthenticated, authLoading, isCheckingLicense, isPremium, currentScreen, navigate]);

  // ============================================
  // Sincronizar estado de licencia al iniciar
  // ============================================
  useEffect(() => {
    const checkLicense = async () => {
      try {
        const res = await apiFetch('/api/license/status');
        if (res.ok) {
          const data = await res.json();
          setLicenseStatus(
            data.isPremium,
            data.license?.expiresAt || null,
            !!data.pendingRequest,
            data.trialInfo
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

  // Componente de la pantalla actual
  const CurrentScreenComponent = screenComponents[currentScreen];

  // ============================================
  // Detector de swipe desde el borde izquierdo
  // Permite abrir el drawer deslizando desde el borde
  // Solo se activa en pantallas que tienen header (no en modales)
  // ============================================
  useEffect(() => {
    if (!showHeader) return; // No activar swipe en pantallas modales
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
  }, [showHeader]);

  return (
    // Contenedor principal con ancho máximo de 480px
    <div
      ref={containerRef}
      className="app-container bg-background"
    >
      {/* Header: se muestra en todas las pantallas excepto splash/tips/register/desktop-login y modales full-screen */}
      {showHeader && <Header />}

      {/* Drawer lateral */}
      <Drawer />

      {/* Contenedor de pantallas con animaciones */}
      <AnimatePresence mode="wait">
        <motion.div
          key={currentScreen}
          variants={pageVariants}
          initial="initial"
          animate="animate"
          exit="exit"
          transition={{
            type: 'tween',
            ease: 'easeInOut',
            duration: 0.25,
          }}
        >
          {/* Renderizar el componente de la pantalla actual */}
          <CurrentScreenComponent />
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
