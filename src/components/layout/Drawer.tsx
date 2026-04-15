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
import { cn } from '@/lib/utils';

// ============================================
// Definición de los módulos del drawer
// Orden exacto según las especificaciones del AGENTS.md
// ============================================
interface DrawerModule {
  id: Screen;
  label: string;
  icon: React.ElementType;
  badge?: string;
}

const drawerModules: DrawerModule[] = [
  { id: 'mi-palomar', label: 'Mi Palomar', icon: Home },
  { id: 'reproduccion', label: 'Reproducción', icon: Heart },
  { id: 'tratamientos', label: 'Tratamientos Médicos', icon: Pill },
  { id: 'capturas', label: 'Registro de Capturas', icon: Target },
  { id: 'competiciones', label: 'Competiciones', icon: Trophy, badge: 'En Desarrollo' },
  { id: 'compra-venta', label: 'Compra Venta', icon: DollarSign },
  { id: 'estadisticas', label: 'Estadísticas Generales', icon: BarChart3 },
  { id: 'configuracion', label: 'Configuración', icon: Settings },
  { id: 'licencia', label: 'Licencia', icon: Key },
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
        className="w-[60%] max-w-[280px] p-0 rounded-r-2xl overflow-hidden"
      >
        <SheetHeader className="p-0">
          {/* Cabecera del drawer con fondo degradado */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="relative bg-gradient-to-br from-primary to-secondary p-5 pb-4"
          >
            <SheetTitle className="text-white text-lg font-bold">
              PalomaGest
            </SheetTitle>
            <SheetDescription className="text-white/80 text-xs mt-0.5">
              Gestión Integral de Palomares
            </SheetDescription>

            {/* Avatar y datos del usuario/palomar */}
            <div className="flex items-center gap-3 mt-4">
              <Avatar className="size-12 border-2 border-white/30">
                <AvatarImage
                  src={userData?.loftPhoto ?? undefined}
                  alt={userData?.loftName ?? 'Palomar'}
                />
                <AvatarFallback className="bg-white/20 text-white font-semibold text-sm">
                  {userData?.loftName
                    ? getInitials(userData.loftName)
                    : 'PG'}
                </AvatarFallback>
              </Avatar>
              <div className="flex-1 min-w-0">
                <p className="text-white font-semibold text-sm truncate">
                  {userData?.loftName ?? 'Mi Palomar'}
                </p>
                <p className="text-white/70 text-xs truncate">
                  {userData?.username ?? 'Usuario'}
                </p>
                {userData?.location && (
                  <div className="flex items-center gap-1 mt-0.5">
                    <MapPin className="size-3 text-white/50" />
                    <p className="text-white/50 text-[10px] truncate">
                      {userData.location}
                    </p>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </SheetHeader>

        {/* Lista de módulos del drawer */}
        <ScrollArea className="flex-1 custom-scrollbar">
          <div className="py-2 px-2">
            {drawerModules.map((module, index) => {
              const Icon = module.icon;
              // Determinar si el módulo actual está activo
              const isActive = currentScreen === module.id ||
                (module.id === 'mi-palomar' && currentScreen?.startsWith('mi-palomar')) ||
                (module.id === 'reproduccion' && currentScreen?.startsWith('reproduccion')) ||
                (module.id === 'tratamientos' && currentScreen?.startsWith('tratamientos')) ||
                (module.id === 'capturas' && currentScreen?.startsWith('capturas')) ||
                (module.id === 'compra-venta' && currentScreen?.startsWith('compra-venta'));

              // Determinar si el módulo está bloqueado (Trial expirado)
              const isLocked = !isPremium && module.id !== 'licencia' && module.id !== 'configuracion';

              return (
                <motion.button
                  key={module.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ duration: 0.2, delay: index * 0.04 }}
                  onClick={() => handleModuleClick(module.id)}
                  className={cn(
                    'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium',
                    'transition-all duration-200 ripple-container',
                    isActive
                      ? 'bg-primary/10 text-primary dark:bg-primary/20'
                      : isLocked
                        ? 'opacity-40 grayscale cursor-not-allowed'
                        : 'text-foreground/70 hover:bg-muted hover:text-foreground'
                  )}
                >
                  {/* Icono del módulo */}
                  <div
                    className={cn(
                      'flex items-center justify-center size-9 rounded-lg transition-colors',
                      isActive
                        ? 'bg-primary/15 text-primary'
                        : 'bg-muted text-muted-foreground'
                    )}
                  >
                    <Icon className="size-[18px]" />
                  </div>

                  {/* Nombre del módulo */}
                  <span className="flex-1 text-left truncate">
                    {module.label}
                  </span>

                  {/* Badge opcional (ej: "En Desarrollo") */}
                  {module.badge && (
                    <Badge
                      variant="outline"
                      className="text-[9px] px-1.5 py-0 h-4 font-normal border-primary/30 text-primary"
                    >
                      {module.badge}
                    </Badge>
                  )}
                </motion.button>
              );
            })}
          </div>
        </ScrollArea>

        <Separator />

        {/* Pie del drawer: versión y crédito */}
        <div className="p-3 px-4">
          <p className="text-[10px] text-muted-foreground text-center">
            v2.0.0 · Reidell Alcantara Castellanos
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
