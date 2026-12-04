// ============================================
// WEB SHELL RAIL - Rail lateral de escritorio (sesión 22, 2026-11-13)
// ============================================
// Rediseño web aprobado por el dueño: en escritorio (≥1024px, navegador
// o PWA) la navegación vive en este rail lateral FIJO con los mismos
// módulos que la barra flotante + hoja "Más" (ningún destino nuevo).
//
// Aislamiento por plataforma: este componente SOLO se monta cuando
// useWebShell() es true (plataforma 'web' + viewport ≥1024px). La
// mini-app QvaPay, el bot de Telegram y el APK no lo montan jamás
// (siguen con drawer + barra acoplada, intactos).
//
// La barra inferior flotante se oculta en CSS cuando el rail está
// montado (html.platform-web .bottomnav-web), así el rail es la única
// navegación visible en escritorio.
// ============================================
'use client';

import { motion } from 'framer-motion';
import {
  LayoutGrid, Bird, Heart, Target, Pill, BarChart3, Trophy, DollarSign,
  Settings, Key, LogOut,
} from 'lucide-react';
import { useAppStore, type Screen } from '@/store/app-store';
import { haptic } from '@/lib/haptics';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLogoutGuard } from '@/components/layout/LogoutGuardDialog';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { APP_VERSION } from '@/lib/version';
import { toast } from 'sonner';

interface RailItem {
  id: Screen;
  label: string;
  icon: React.ElementType;
  color: string;
}

// Los mismos destinos de BottomNav + hoja "Más" (sin duplicar ni omitir)
const railItems: RailItem[] = [
  { id: 'dashboard', label: 'Inicio', icon: LayoutGrid, color: 'oklch(0.65 0.29 350)' },
  { id: 'mi-palomar', label: 'Palomar', icon: Bird, color: 'oklch(0.78 0.18 200)' },
  { id: 'reproduccion', label: 'Cría', icon: Heart, color: 'oklch(0.55 0.25 295)' },
  { id: 'capturas', label: 'Capturas', icon: Target, color: 'oklch(0.82 0.10 200)' },
  { id: 'tratamientos', label: 'Salud', icon: Pill, color: 'oklch(0.82 0.20 85)' },
  { id: 'estadisticas', label: 'Estadísticas', icon: BarChart3, color: 'oklch(0.65 0.22 160)' },
  { id: 'competiciones', label: 'Competiciones', icon: Trophy, color: 'oklch(0.82 0.20 85)' },
  { id: 'compra-venta', label: 'Compra-Venta', icon: DollarSign, color: 'oklch(0.65 0.22 160)' },
  { id: 'configuracion', label: 'Configuración', icon: Settings, color: 'oklch(0.55 0.25 295)' },
  { id: 'licencia', label: 'Licencia', icon: Key, color: 'oklch(0.82 0.20 85)' },
];

/** ¿El ítem está activo? (misma lógica de prefijos de BottomNav) */
function isItemActive(item: RailItem, currentScreen: Screen | undefined): boolean {
  if (!currentScreen) return false;
  if (currentScreen === item.id) return true;
  if (item.id === 'mi-palomar' && currentScreen.startsWith('mi-palomar')) return true;
  if (item.id === 'reproduccion' && currentScreen.startsWith('reproduccion')) return true;
  if (item.id === 'capturas' && currentScreen.startsWith('capturas')) return true;
  if (item.id === 'tratamientos' && currentScreen.startsWith('tratamientos')) return true;
  // Los formularios full-screen de un módulo mantienen su ítem activo
  if (item.id === 'compra-venta' && currentScreen.startsWith('compra-venta')) return true;
  return false;
}

export function WebShellRail() {
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigate = useAppStore((s) => s.navigate);
  const userData = useAppStore((s) => s.userData);
  const isPremium = useAppStore((s) => s.isPremium);
  const { platform } = useAuth();
  // v4.25.0 (OFF-01): logout protegido — diálogo si hay pendientes offline.
  const logoutGuard = useLogoutGuard();

  return (
    <motion.aside
      initial={{ x: -60, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 260, damping: 28 }}
      className="web-shell-rail"
      aria-label="Navegación principal (escritorio)"
    >
      {/* Marca compacta arriba */}
      <div className="flex items-center gap-2.5 px-2.5 pb-4 mb-2 border-b border-white/5">
        <div className="size-9 rounded-full p-0.5 bg-gradient-to-br from-primary to-secondary shrink-0">
          <img src="/icons/icon-512.png" alt="" className="size-full rounded-full object-cover" draggable={false} />
        </div>
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-tight italic leading-none">
            Paloma<span className="text-primary">Gest</span>
          </p>
          <p className="text-[7px] font-black uppercase tracking-[0.3em] text-muted-foreground opacity-50 mt-0.5">
            {isPremium ? 'Prime' : 'Web'}
          </p>
        </div>
      </div>

      {/* Usuario */}
      <div className="flex items-center gap-2.5 px-2.5 py-3 mb-2">
        <Avatar className="size-8 border border-primary/20 shrink-0">
          <AvatarImage src={userData?.loftPhoto ?? undefined} alt={userData?.loftName ?? 'Palomar'} />
          <AvatarFallback className="bg-primary/10 text-primary font-black text-[10px]">
            {userData?.loftName?.slice(0, 2).toUpperCase() || 'PG'}
          </AvatarFallback>
        </Avatar>
        <div className="min-w-0">
          <p className="text-[11px] font-black uppercase tracking-tight truncate">
            {userData?.loftName ?? 'Mi Palomar'}
          </p>
          <p className="text-[8px] font-bold text-muted-foreground truncate">
            @{userData?.username || 'usuario'}
          </p>
        </div>
      </div>

      {/* Destinos */}
      <nav className="flex flex-col gap-0.5 flex-1">
        {railItems.map((item) => {
          const Icon = item.icon;
          const active = isItemActive(item, currentScreen);
          return (
            <button
              key={item.id}
              onClick={() => { haptic.tick(); navigate(item.id); }}
              className="web-shell-rail-item"
              data-active={active}
              style={active ? { color: item.color } : undefined}
            >
              <Icon
                className="size-4 shrink-0"
                style={{ color: active ? item.color : undefined }}
              />
              <span className="truncate">{item.label}</span>
              {active && (
                <span
                  className="ml-auto h-4 w-[3px] rounded-full shrink-0"
                  style={{ background: item.color, boxShadow: `0 0 8px ${item.color}` }}
                />
              )}
            </button>
          );
        })}
      </nav>

      {/* Pie: sesión + versión (misma puerta de salida de la hoja "Más") */}
      <div className="pt-3 mt-2 border-t border-white/5 space-y-2">
        <button
          onClick={() => {
            haptic.medium();
            // v4.25.0 (OFF-01): pasa por el guard de pendientes offline.
            logoutGuard.confirmLogout();
          }}
          className="web-shell-rail-item"
          style={{ color: undefined }}
        >
          <LogOut className="size-4 shrink-0 text-destructive/80" />
          <span className="text-destructive/90">Cerrar sesión</span>
        </button>
        <p className="text-[7px] font-black text-muted-foreground/40 uppercase tracking-[0.2em] text-center pt-1">
          v{APP_VERSION} Aurora · Architected in Cuba
        </p>
      </div>
      {/* v4.25.0 (OFF-01): diálogo de protección de pendientes offline */}
      {logoutGuard.dialog}
    </motion.aside>
  );
}
