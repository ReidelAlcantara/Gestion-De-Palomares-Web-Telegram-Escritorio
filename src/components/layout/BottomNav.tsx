// ============================================
// BOTTOM NAVIGATION - PalomaGest (v4.0.0)
// ============================================
// Barra de navegación inferior con DOS presentaciones:
//
// 1. WEB / PWA (sin drawer): BARRA FLOTANTE tipo píldora
//    con 5 destinos directos (Inicio, Palomar, Cría, Capturas,
//    Salud) + botón "Más" que abre una hoja inferior con el
//    resto de los módulos del antiguo drawer (Estadísticas,
//    Competiciones, Compra-Venta, Configuración, Licencia),
//    la tarjeta del usuario y "Cerrar sesión".
//    → El drawer lateral queda ELIMINADO en web/PWA.
//
// 2. APK (nativa) y Telegram MiniApp (mantienen drawer):
//    barra acoplada de 6 items como venía siendo
//    (Inicio, Palomar, Cría, Capturas, Salud, Stats).
//
// Diseño: glass-card-premium con indicador neón activo.
// ============================================
'use client';

import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  LayoutGrid, Bird, Heart, Pill, BarChart3, Target, Trophy, DollarSign,
  Settings, Key, MoreHorizontal, LogOut, X,
} from 'lucide-react';
import { useAppStore, type Screen } from '@/store/app-store';
import { haptic } from '@/lib/haptics';
import { useFloatingBottomBar } from '@/components/hooks/usePlatformLayout';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLogoutGuard } from '@/components/layout/LogoutGuardDialog';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { APP_VERSION } from '@/lib/version';
import { toast } from 'sonner';

interface NavItem {
  id: Screen;
  label: string;
  icon: React.ElementType;
  color: string;
}

// Destinos directos de la barra flotante (web/PWA)
const floatingNavItems: NavItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, color: 'oklch(0.65 0.29 350)' },     // magenta
  { id: 'mi-palomar', label: 'Palomar', icon: Bird, color: 'oklch(0.78 0.18 200)' },        // cian
  { id: 'reproduccion', label: 'Cría', icon: Heart, color: 'oklch(0.55 0.25 295)' },        // violeta
  { id: 'capturas', label: 'Capturas', icon: Target, color: 'oklch(0.82 0.10 200)' },       // cian
  { id: 'tratamientos', label: 'Salud', icon: Pill, color: 'oklch(0.82 0.20 85)' },         // amarillo
];

// Barra acoplada clásica (APK / Telegram — con drawer)
const dockedNavItems: NavItem[] = [
  ...floatingNavItems,
  { id: 'estadisticas', label: 'Stats', icon: BarChart3, color: 'oklch(0.65 0.22 160)' },   // esmeralda
];

// Módulos de la hoja "Más" (web/PWA): todo lo que estaba en el drawer
const moreModules: NavItem[] = [
  { id: 'estadisticas', label: 'Estadísticas', icon: BarChart3, color: 'oklch(0.65 0.22 160)' },
  { id: 'competiciones', label: 'Competiciones', icon: Trophy, color: 'oklch(0.82 0.20 85)' },
  { id: 'compra-venta', label: 'Compra-Venta', icon: DollarSign, color: 'oklch(0.65 0.22 160)' },
  { id: 'configuracion', label: 'Configuración', icon: Settings, color: 'oklch(0.55 0.25 295)' },
  { id: 'licencia', label: 'Licencia', icon: Key, color: 'oklch(0.82 0.20 85)' },
];

// ============================================
// v4.26.0 — contrato del tour de bienvenida
// ============================================
// Ids de TODOS los módulos navegables (barra flotante + dock + hoja
// «Más»). El test de contrato del tour (tour-content.test.ts)
// compara esta lista contra las láminas de TOUR_SLIDES: si se añade
// un módulo a la navegación sin su lámina explicativa en el tour de
// bienvenida, el CI rompe — el tour no puede desactualizarse en
// silencio (misma clase de contrato que CLIENT_SENT_HEADERS ↔ CORS).
export const NAV_MODULE_IDS: readonly Screen[] = [
  ...new Set([...floatingNavItems, ...dockedNavItems, ...moreModules].map((i) => i.id)),
];

// ============================================
// Lógica compartida de "item activo"
// ============================================
function useActiveIndex(items: NavItem[], currentScreen: Screen | undefined): number {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i];
    if (currentScreen === item.id) return i;
    if (item.id === 'mi-palomar' && currentScreen?.startsWith('mi-palomar')) return i;
    if (item.id === 'reproduccion' && currentScreen?.startsWith('reproduccion')) return i;
    if (item.id === 'capturas' && currentScreen?.startsWith('capturas')) return i;
    if (item.id === 'tratamientos' && currentScreen?.startsWith('tratamientos')) return i;
  }
  return 0;
}

// ============================================
// Botón individual (compartido por ambas barras)
// ============================================
function NavButton({ item, isActive, onClick, compact }: {
  item: NavItem;
  isActive: boolean;
  onClick: () => void;
  compact?: boolean;
}) {
  const Icon = item.icon;
  return (
    <motion.button
      whileTap={{ scale: 0.85 }}
      whileHover={{ y: -2 }}
      onClick={onClick}
      className="relative flex flex-col items-center gap-1 py-1.5 px-2 sm:px-3 min-w-[44px]"
      aria-label={item.label}
    >
      {/* Indicador activo: barra superior neón */}
      <AnimatePresence>
        {isActive && (
          <motion.div
            layoutId={compact ? 'bottom-nav-indicator' : 'bottom-nav-indicator-float'}
            initial={{ opacity: 0, scaleX: 0 }}
            animate={{ opacity: 1, scaleX: 1 }}
            exit={{ opacity: 0, scaleX: 0 }}
            transition={{ type: 'spring' as const, stiffness: 400, damping: 30 }}
            className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-full"
            style={{ background: item.color, boxShadow: `0 0 8px ${item.color}` }}
          />
        )}
      </AnimatePresence>

      <Icon
        className="size-4 sm:size-5 transition-all duration-300"
        style={{
          color: isActive ? item.color : 'oklch(0.65 0.04 280 / 0.6)',
          filter: isActive ? `drop-shadow(0 0 4px ${item.color})` : 'none',
          transform: isActive ? 'scale(1.1)' : 'scale(1)',
        }}
      />

      <span
        className="text-[7px] sm:text-[8px] font-black uppercase tracking-wider transition-colors duration-300"
        style={{ color: isActive ? item.color : 'oklch(0.65 0.04 280 / 0.5)' }}
      >
        {item.label}
      </span>

      {isActive && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="absolute inset-0 rounded-2xl pointer-events-none"
          style={{ background: `radial-gradient(circle at center, ${item.color.replace(')', ' / 0.1)')}, transparent 70%)` }}
        />
      )}
    </motion.button>
  );
}

// ============================================
// Componente BottomNav
// ============================================
export function BottomNav() {
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigate = useAppStore((s) => s.navigate);
  const userData = useAppStore((s) => s.userData);
  const isPremium = useAppStore((s) => s.isPremium);
  const { platform } = useAuth();
  // v4.25.0 (OFF-01): logout protegido — diálogo si hay pendientes offline.
  const logoutGuard = useLogoutGuard();
  const [moreOpen, setMoreOpen] = useState(false);

  // Decisión de presentación (cliente): useSyncExternalStore resuelve
  // SSR/hidratación sin setState en effects.
  const floating = useFloatingBottomBar();

  const dockedActive = useActiveIndex(dockedNavItems, currentScreen);
  const floatingActive = useActiveIndex(floatingNavItems, currentScreen);
  const activeModuleOpen = moreModules.some(
    (m) => currentScreen === m.id || currentScreen?.startsWith(String(m.id))
  );

  // ============================================
  // PRESENTACIÓN WEB/PWA: barra flotante + hoja "Más"
  // ============================================
  if (floating) {
    return (
      <>
        <motion.nav
          initial={{ y: 100 }}
          animate={{ y: 0 }}
          transition={{ type: 'spring' as const, stiffness: 300, damping: 30 }}
          // bottomnav-floating: el CSS de escritorio (sesión 22) oculta esta
          // barra cuando el rail lateral está montado (contenedor .bottomnav-web)
          className="bottomnav-floating fixed bottom-3 left-0 right-0 z-30 px-4 pb-[env(safe-area-inset-bottom)]"
        >
          <div className="glass-card-premium rounded-[2rem] border shadow-2xl shadow-black/30 px-2 py-2 max-w-[600px] mx-auto">
            <div className="flex items-center justify-around">
              {floatingNavItems.map((item, index) => (
                <NavButton
                  key={item.id}
                  item={item}
                  isActive={index === floatingActive}
                  onClick={() => { haptic.tick(); navigate(item.id); setMoreOpen(false); }}
                />
              ))}

              {/* Botón "Más" — abre la hoja con el resto del drawer */}
              <motion.button
                whileTap={{ scale: 0.85 }}
                whileHover={{ y: -2 }}
                onClick={() => { haptic.tick(); setMoreOpen(true); }}
                className="relative flex flex-col items-center gap-1 py-1.5 px-2 sm:px-3 min-w-[44px]"
                aria-label="Más módulos"
              >
                {activeModuleOpen && (
                  <motion.div
                    layoutId="bottom-nav-indicator-float"
                    initial={{ opacity: 0, scaleX: 0 }}
                    animate={{ opacity: 1, scaleX: 1 }}
                    className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-full"
                    style={{ background: 'oklch(0.65 0.29 350)', boxShadow: '0 0 8px oklch(0.65 0.29 350)' }}
                  />
                )}
                <MoreHorizontal
                  className="size-4 sm:size-5 transition-all duration-300"
                  style={{
                    color: activeModuleOpen ? 'oklch(0.65 0.29 350)' : 'oklch(0.65 0.04 280 / 0.6)',
                    transform: activeModuleOpen ? 'scale(1.1)' : 'scale(1)',
                  }}
                />
                <span
                  className="text-[7px] sm:text-[8px] font-black uppercase tracking-wider"
                  style={{ color: activeModuleOpen ? 'oklch(0.65 0.29 350)' : 'oklch(0.65 0.04 280 / 0.5)' }}
                >
                  Más
                </span>
              </motion.button>
            </div>
          </div>
        </motion.nav>

        {/* ============ HOJA "MÁS" (reemplazo del drawer en web/PWA) ============ */}
        <AnimatePresence>
          {moreOpen && (
            <motion.div
              key="more-sheet"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-[90] bg-black/60 backdrop-blur-md flex items-end justify-center"
              onClick={() => setMoreOpen(false)}
            >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ type: 'spring' as const, stiffness: 400, damping: 40 }}
                className="relative w-full max-w-[600px] glass-card-premium rounded-t-[2.5rem] border-x-0 border-b-0 p-6 pb-[calc(1.5rem+env(safe-area-inset-bottom))] max-h-[85vh] overflow-y-auto no-scrollbar"
                onClick={(e) => e.stopPropagation()}
              >
                {/* Asa de arrastre */}
                <div className="mx-auto w-12 h-1.5 rounded-full bg-muted-foreground/30 mb-5" />

                {/* Cabecera: usuario + cerrar */}
                <div className="flex items-center gap-4 mb-6">
                  <Avatar className="size-14 border-2 border-primary/20">
                    <AvatarImage src={userData?.loftPhoto ?? undefined} alt={userData?.loftName ?? 'Palomar'} />
                    <AvatarFallback className="bg-primary/10 text-primary font-black text-lg">
                      {userData?.loftName?.slice(0, 2).toUpperCase() || 'PG'}
                    </AvatarFallback>
                  </Avatar>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-black uppercase tracking-tight truncate">
                      {userData?.loftName ?? 'Mi Palomar'}
                    </p>
                    <p className="text-[10px] font-bold text-muted-foreground truncate">
                      @{userData?.username || 'usuario'} {isPremium ? '· Premium' : ''}
                    </p>
                  </div>
                  <button
                    onClick={() => setMoreOpen(false)}
                    className="size-10 rounded-xl bg-muted/50 flex items-center justify-center hover:bg-muted transition-colors"
                    aria-label="Cerrar"
                  >
                    <X className="size-4" />
                  </button>
                </div>

                {/* Módulos (los que antes vivían solo en el drawer) */}
                <div className="grid grid-cols-2 gap-3">
                  {moreModules.map((module, index) => {
                    const Icon = module.icon;
                    const isActive = currentScreen === module.id;
                    return (
                      <motion.button
                        key={module.id}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: index * 0.04 }}
                        whileTap={{ scale: 0.95 }}
                        onClick={() => {
                          haptic.tick();
                          navigate(module.id);
                          setMoreOpen(false);
                        }}
                        className={`flex flex-col items-start gap-2.5 p-4 rounded-2xl border transition-all ${
                          isActive
                            ? 'border-primary/40 bg-primary/10 shadow-lg shadow-primary/10'
                            : 'bg-background/40 border-white/5 hover:border-white/15'
                        }`}
                      >
                        <div
                          className="size-10 rounded-xl flex items-center justify-center"
                          style={{ background: `${module.color.replace(')', ' / 0.15)')}` }}
                        >
                          <Icon className="size-5" style={{ color: module.color }} />
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-widest text-left leading-tight">
                          {module.label}
                        </span>
                      </motion.button>
                    );
                  })}
                </div>

                {/* Pie: versión + cerrar sesión (web/PWA no tiene drawer
                    donde hacerlo; esta es su única puerta de salida).
                    F6: también en la mini-app de Telegram — cerrar sesión
                    limpia la elección de identidad y devuelve a la
                    pantalla de elección (Telegram o QvaPay). */}
                <div className="mt-6 pt-4 border-t border-white/10 space-y-3">
                  <button
                    onClick={() => {
                      haptic.medium();
                      // F2-fix: logout EXPLÍCITO — el único que cierra la
                      // mini-app de QvaPay (Q.close() → catálogo). v4.25.0:
                      // pasa por el guard de pendientes offline (OFF-01).
                      setMoreOpen(false);
                      logoutGuard.confirmLogout();
                    }}
                    className="w-full flex items-center justify-center gap-2 h-12 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive font-black uppercase tracking-widest text-[10px] hover:bg-destructive/20 transition-colors"
                  >
                    <LogOut className="size-4" />
                    Cerrar Sesión
                  </button>
                  <p className="text-center text-[8px] font-black text-muted-foreground/40 uppercase tracking-[0.2em]">
                    v{APP_VERSION} Aurora · Reidell Alcantara · Architected in Cuba
                  </p>
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
        {/* v4.25.0 (OFF-01): diálogo de protección de pendientes offline */}
        {logoutGuard.dialog}
      </>
    );
  }

  // ============================================
  // PRESENTACIÓN APK / TELEGRAM: barra acoplada clásica
  // (el drawer lateral sigue disponible en estas plataformas)
  // ============================================
  return (
    <motion.nav
      initial={{ y: 100 }}
      animate={{ y: 0 }}
      transition={{ type: 'spring' as const, stiffness: 300, damping: 30 }}
      className="fixed bottom-0 left-0 right-0 z-30"
    >
      {/* `bottomnav-surface`: en el APK (edge-to-edge) el cristal se extiende
          bajo la barra de gestos vía safe-area (ver globals.css) */}
      <div className="bottomnav-surface glass-card-premium rounded-t-[2rem] border-x-0 border-b-0 px-2 py-2">
        <div className="flex items-center justify-around max-w-[600px] mx-auto">
          {dockedNavItems.map((item, index) => (
            <NavButton
              key={item.id}
              item={item}
              isActive={index === dockedActive}
              onClick={() => { haptic.tick(); navigate(item.id); }}
              compact
            />
          ))}
        </div>
      </div>
    </motion.nav>
  );
}
