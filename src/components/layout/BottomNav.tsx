// ============================================
// BOTTOM NAVIGATION - PalomaGest
// ============================================
// Barra de navegación inferior fija con 6 items.
// Visible en TODAS las pantallas (móvil + desktop).
// En desktop se centra con max-width para no ocupar todo el ancho.
//
// Items: Inicio, Palomar, Cría, Capturas, Salud, Stats
// Diseño: glass-card-premium con indicador neón activo
// ============================================
'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { LayoutGrid, Bird, Heart, Pill, BarChart3, Target } from 'lucide-react';
import { useAppStore, type Screen } from '@/store/app-store';
import { haptic } from '@/lib/haptics';

interface NavItem {
  id: Screen;
  label: string;
  icon: React.ElementType;
  color: string;
}

const navItems: NavItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, color: 'oklch(0.65 0.29 350)' },     // magenta
  { id: 'mi-palomar', label: 'Palomar', icon: Bird, color: 'oklch(0.78 0.18 200)' },         // cian
  { id: 'reproduccion', label: 'Cría', icon: Heart, color: 'oklch(0.55 0.25 295)' },         // violeta
  { id: 'capturas', label: 'Capturas', icon: Target, color: 'oklch(0.78 0.18 200)' },        // cian
  { id: 'tratamientos', label: 'Salud', icon: Pill, color: 'oklch(0.82 0.20 85)' },          // amarillo
  { id: 'estadisticas', label: 'Stats', icon: BarChart3, color: 'oklch(0.65 0.22 160)' },    // esmeralda
];

export function BottomNav() {
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigate = useAppStore((s) => s.navigate);

  const getActiveIndex = (): number => {
    for (let i = navItems.length - 1; i >= 0; i--) {
      const item = navItems[i];
      if (currentScreen === item.id) return i;
      if (item.id === 'mi-palomar' && currentScreen?.startsWith('mi-palomar')) return i;
      if (item.id === 'reproduccion' && currentScreen?.startsWith('reproduccion')) return i;
      if (item.id === 'capturas' && currentScreen?.startsWith('capturas')) return i;
      if (item.id === 'tratamientos' && currentScreen?.startsWith('tratamientos')) return i;
    }
    return 0;
  };

  const activeIndex = getActiveIndex();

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
          {navItems.map((item, index) => {
            const Icon = item.icon;
            const isActive = index === activeIndex;

            return (
              <motion.button
                key={item.id}
                whileTap={{ scale: 0.85 }}
                whileHover={{ y: -2 }}
                onClick={() => {
                  haptic.tick();
                  navigate(item.id);
                }}
                className="relative flex flex-col items-center gap-1 py-1.5 px-2 sm:px-3 min-w-[48px] sm:min-w-[60px]"
                aria-label={item.label}
              >
                {/* Indicador activo: barra superior neón */}
                <AnimatePresence>
                  {isActive && (
                    <motion.div
                      layoutId="bottom-nav-indicator"
                      initial={{ opacity: 0, scaleX: 0 }}
                      animate={{ opacity: 1, scaleX: 1 }}
                      exit={{ opacity: 0, scaleX: 0 }}
                      transition={{ type: 'spring' as const, stiffness: 400, damping: 30 }}
                      className="absolute -top-0.5 left-1/2 -translate-x-1/2 w-8 h-[3px] rounded-full"
                      style={{
                        background: item.color,
                        boxShadow: `0 0 8px ${item.color}`,
                      }}
                    />
                  )}
                </AnimatePresence>

                {/* Icono */}
                <Icon
                  className="size-4 sm:size-5 transition-all duration-300"
                  style={{
                    color: isActive ? item.color : 'oklch(0.65 0.04 280 / 0.6)',
                    filter: isActive ? `drop-shadow(0 0 4px ${item.color} / 0.6))` : 'none',
                    transform: isActive ? 'scale(1.1)' : 'scale(1)',
                  }}
                />

                {/* Label */}
                <span
                  className="text-[7px] sm:text-[8px] font-black uppercase tracking-wider transition-colors duration-300"
                  style={{
                    color: isActive ? item.color : 'oklch(0.65 0.04 280 / 0.5)',
                  }}
                >
                  {item.label}
                </span>

                {/* Glow background activo */}
                {isActive && (
                  <motion.div
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="absolute inset-0 rounded-2xl pointer-events-none"
                    style={{
                      background: `radial-gradient(circle at center, ${item.color} / 0.1), transparent 70%)`,
                    }}
                  />
                )}
              </motion.button>
            );
          })}
        </div>
      </div>
    </motion.nav>
  );
}
