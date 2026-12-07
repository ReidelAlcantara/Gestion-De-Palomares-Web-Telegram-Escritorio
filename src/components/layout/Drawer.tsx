// ============================================
// DRAWER - Menú Lateral - PalomaGest
// Componente de navegación deslizable que muestra:
// - Cabecera con foto/nombre del palomar y usuario
// - Lista de módulos con iconos y badges
// - Pie con versión y crédito del desarrollador
//
// Utiliza Sheet de shadcn/ui para la base del drawer
// y Framer Motion para animaciones de entrada/salida
// ============================================
'use client';

import { motion } from 'framer-motion';
import {
  Home,
  Heart,
  Pill,
  Target,
  Trophy,
  DollarSign,
  BarChart3,
  Settings,
  Key,
  MapPin,
} from 'lucide-react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { ScrollArea } from '@/components/ui/scroll-area';
import { useAppStore, type Screen } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { useLogoutGuard } from '@/components/layout/LogoutGuardDialog';
import { APP_VERSION } from '@/lib/version';
import { cn } from '@/lib/utils';
import { toast } from 'sonner';
import { LogOut } from 'lucide-react';
import { haptic } from '@/lib/haptics';
// V5 Fase A (P8-2, i18n ES/EN): etiquetas del menú bilingües vía
// diccionario — mismo valor en 'es' que los literales históricos
// (cero cambio visual en español; 'en' traduce al cambiar el idioma).
import { useI18n } from '@/lib/i18n-store';

// ============================================
// Definición de los módulos del drawer
// Orden exacto según las especificaciones del AGENTS.md
// V5 Fase A (P8-2): el `label` pasa a ser la CLAVE del diccionario
// i18n (espacio nav.*) — se resuelve con t() al renderizar, así el
// menú cambia de idioma en caliente al elegir el idioma en
// Configuración sin recargar nada.
// ============================================
interface DrawerModule {
  id: Screen;
  label: string; // clave i18n (nav.*)
  icon: React.ElementType;
  badge?: string;
  color: string; // Color aurora del módulo
}

const drawerModules: DrawerModule[] = [
  { id: 'mi-palomar', label: 'nav.miPalomar', icon: Home, color: 'oklch(0.65 0.29 350)' },        // magenta
  { id: 'reproduccion', label: 'nav.reproduccion', icon: Heart, color: 'oklch(0.55 0.25 295)' },   // violeta
  { id: 'tratamientos', label: 'nav.tratamientos', icon: Pill, color: 'oklch(0.82 0.20 85)' }, // amarillo
  { id: 'capturas', label: 'nav.capturas', icon: Target, color: 'oklch(0.78 0.18 200)' }, // cian
  { id: 'competiciones', label: 'nav.competiciones', icon: Trophy, color: 'oklch(0.82 0.20 85)' },
  { id: 'compra-venta', label: 'nav.compraVenta', icon: DollarSign, color: 'oklch(0.65 0.22 160)' }, // esmeralda
  { id: 'estadisticas', label: 'nav.estadisticas', icon: BarChart3, color: 'oklch(0.78 0.18 200)' }, // cian
  { id: 'configuracion', label: 'nav.configuracion', icon: Settings, color: 'oklch(0.55 0.25 295)' }, // violeta
  { id: 'licencia', label: 'nav.licencia', icon: Key, color: 'oklch(0.82 0.20 85)' }, // amarillo
];

// ============================================
// Componente Drawer
// Renderiza el menú lateral con Sheet de shadcn
// ============================================
export function Drawer() {
  // Estado global de la app
  const isDrawerOpen = useAppStore((s) => s.isDrawerOpen);
  const closeDrawer = useAppStore((s) => s.closeDrawer);
  const currentScreen = useAppStore((s) => s.currentScreen);
  const navigate = useAppStore((s) => s.navigate);
  const userData = useAppStore((s) => s.userData);
  const isPremium = useAppStore((s) => s.isPremium);
  const { platform } = useAuth();
  // V5 Fase A (P8-2): idioma activo para las etiquetas del menú
  const { t } = useI18n();
  // v4.25.0 (OFF-01): logout protegido — si hay cambios offline
  // pendientes, diálogo con opciones (sincronizar/conservar/descartar).
  const logoutGuard = useLogoutGuard();

  // Manejar la selección de un módulo del drawer
  const handleModuleClick = (moduleId: Screen) => {
    navigate(moduleId);
    closeDrawer();
  };

  // Obtener iniciales del nombre del palomar para el avatar fallback
  const getInitials = (name: string) => {
    return name
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  return (
    <Sheet open={isDrawerOpen} onOpenChange={(open) => !open && closeDrawer()}>
      <SheetContent
        side="left"
        className="drawer-sheet w-[75%] max-w-[300px] sm:w-[320px] sm:max-w-[400px] p-0 rounded-r-[2.5rem] overflow-hidden border-r-primary/20 bg-background/95 backdrop-blur-3xl"
      >
        <SheetHeader className="p-0">
          {/* Cabecera del drawer con gradiente aurora */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="relative p-8 pb-10 overflow-hidden"
            style={{
              background: 'linear-gradient(135deg, oklch(0.65 0.29 350), oklch(0.55 0.25 295), oklch(0.78 0.18 200))',
            }}
          >
            {/* Decoration */}
            <div className="absolute top-0 right-0 size-32 rounded-full blur-3xl -mr-16 -mt-16"
              style={{ background: 'radial-gradient(circle, oklch(0.78 0.18 200 / 0.4), transparent 70%)' }}
            />

            <SheetTitle className="text-white text-2xl font-black tracking-[-0.05em] uppercase leading-none italic"
              style={{ textShadow: '0 0 20px rgba(255,255,255,0.3)' }}
            >
              Paloma<span className="opacity-70">Gest</span>
            </SheetTitle>
            <SheetDescription className="text-white/70 text-[9px] font-black uppercase tracking-[0.3em] mt-2 ml-0.5">
              Loft Intelligence
            </SheetDescription>

            {/* Avatar y datos del usuario/palomar con diseño premium */}
            <div className="flex items-center gap-4 mt-8">
              <div className="relative group">
                <Avatar className="size-16 border-2 border-white/40 shadow-2xl"
                  style={{ boxShadow: '0 0 20px -2px rgba(255,255,255,0.3)' }}
                >
                  <AvatarImage
                    src={userData?.loftPhoto ?? undefined}
                    alt={userData?.loftName ?? 'Palomar'}
                  />
                  <AvatarFallback className="bg-white/10 text-white font-black text-lg">
                    {userData?.loftName
                      ? getInitials(userData.loftName)
                      : 'PG'}
                  </AvatarFallback>
                </Avatar>
                <div className="absolute -bottom-1 -right-1 size-5 rounded-lg bg-white text-primary flex items-center justify-center shadow-lg border-2 border-primary/20">
                   {isPremium ? <Key className="size-2.5" /> : <Settings className="size-2.5" />}
                </div>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white font-black text-sm truncate uppercase tracking-tight leading-tight">
                  {userData?.loftName ?? t('drawer.loftFallback')}
                </p>
                <p className="text-white/60 text-[10px] font-bold truncate mt-0.5">
                  @{userData?.username || t('drawer.userFallback')}
                </p>
              </div>
            </div>
          </motion.div>
        </SheetHeader>

        {/* Lista de módulos del drawer con colores aurora */}
        <ScrollArea className="flex-1 py-6 px-4 no-scrollbar">
          <div className="space-y-1.5 pb-10">
            {drawerModules.map((module, index) => {
              const Icon = module.icon;
              const isActive = currentScreen === module.id ||
                (module.id === 'mi-palomar' && currentScreen?.startsWith('mi-palomar')) ||
                (module.id === 'reproduccion' && currentScreen?.startsWith('reproduccion')) ||
                (module.id === 'tratamientos' && currentScreen?.startsWith('tratamientos')) ||
                (module.id === 'capturas' && currentScreen?.startsWith('capturas')) ||
                (module.id === 'compra-venta' && currentScreen?.startsWith('compra-venta'));

              const isLocked = !isPremium && module.id !== 'licencia' && module.id !== 'configuracion';

              return (
                <motion.button
                  key={module.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.3, delay: index * 0.05 }}
                  onClick={() => handleModuleClick(module.id)}
                  className={cn(
                    'w-full flex items-center gap-4 px-4 py-3 rounded-2xl text-[10px] font-black uppercase tracking-[0.15em]',
                    'transition-all duration-300 relative group overflow-hidden',
                    isActive
                      ? 'text-white shadow-lg'
                      : isLocked
                        ? 'opacity-30 grayscale cursor-not-allowed'
                        : 'text-muted-foreground hover:text-foreground'
                  )}
                  // v4.3.3 (P1-18a del informe): los colores oklch(...) se
                  // convierten a oklch(... / alpha) con .replace(')', ' / X)')
                  // — las plantillas `${color} / 0.5)` producían
                  // "oklch(0.65 0.29 350) / 0.5)" (paréntesis extra) y el
                  // navegador descartaba la declaración completa: sin glow
                  // ni hover en el menú desde siempre.
                  style={isActive ? {
                    background: `${module.color.replace(')', ' / 0.2)')}`,
                    boxShadow: `0 0 20px -5px ${module.color.replace(')', ' / 0.5)')}, inset 0 0 0 1px ${module.color.replace(')', ' / 0.3)')}`,
                  } : !isLocked ? {
                    // Hover con tinte del color del módulo
                  } : undefined}
                  onMouseEnter={(e) => {
                    if (!isActive && !isLocked) {
                      e.currentTarget.style.background = `${module.color.replace(')', ' / 0.1)')}`;
                      e.currentTarget.style.color = module.color;
                    }
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive && !isLocked) {
                      e.currentTarget.style.background = '';
                      e.currentTarget.style.color = '';
                    }
                  }}
                >
                  {/* Icono del módulo con color aurora */}
                  <Icon
                    className="size-4 shrink-0 transition-colors"
                    style={isActive ? { color: '#fff' } : { color: `${module.color.replace(')', ' / 0.8)')}` }}
                  />

                  {/* Nombre del módulo (V5 Fase A: bilingüe vía t()) */}
                  <span className="flex-1 text-left truncate">
                    {t(module.label)}
                  </span>

                  {/* Badge opcional */}
                  {module.badge && (
                    <Badge
                      variant="outline"
                      className="text-[7px] px-1.5 py-0 h-3.5 font-black uppercase tracking-tighter"
                      style={{ borderColor: `${module.color.replace(')', ' / 0.4)')}`, color: module.color }}
                    >
                      {module.badge}
                    </Badge>
                  )}
                  {isActive && (
                    <div
                      className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-4 rounded-l-full"
                      style={{ background: module.color, boxShadow: `0 0 8px ${module.color}` }}
                    />
                  )}
                </motion.button>
              );
            })}
          </div>
        </ScrollArea>

        <Separator className="opacity-10" />

        {/* F6: cerrar sesión también en las plataformas con drawer
            (APK / mini-app Telegram / mini-app QvaPay — antes solo existía
            en la hoja "Más" de la web). En Telegram limpia la elección de
            identidad y devuelve a la pantalla de elección (Telegram o
            QvaPay); en la mini-app QvaPay el provider cierra al catálogo. */}
        <div className="px-6 pt-4">
          <button
            onClick={() => {
              closeDrawer();
              // F2-fix: logout EXPLÍCITO — el único que cierra la
              // mini-app de QvaPay (Q.close() → catálogo). v4.25.0:
              // pasa por el guard de pendientes offline (OFF-01).
              logoutGuard.confirmLogout();
            }}
            className="w-full flex items-center justify-center gap-2 h-12 rounded-2xl bg-destructive/10 border border-destructive/20 text-destructive font-black uppercase tracking-widest text-[10px] hover:bg-destructive/20 transition-colors"
          >
            <LogOut className="size-4" />
            {t('drawer.logout')}
          </button>
        </div>

        {/* Pie del drawer: versión y crédito */}
        <div className="p-6 text-center">
          <p className="text-[8px] font-black text-muted-foreground/40 uppercase tracking-[0.2em] leading-loose">
            v{APP_VERSION} Aurora · Reidell Alcantara<br />
            Architected in Cuba
          </p>
        </div>
      </SheetContent>
      {/* v4.25.0 (OFF-01): diálogo de protección de pendientes offline */}
      {logoutGuard.dialog}
    </Sheet>
  );
}
