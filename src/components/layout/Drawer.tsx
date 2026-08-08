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
        className="w-[75%] max-w-[300px] sm:w-[320px] sm:max-w-[400px] p-0 rounded-r-[2.5rem] overflow-hidden border-r-white/10 bg-background/95 backdrop-blur-3xl"
      >
        <SheetHeader className="p-0">
          {/* Cabecera del drawer con fondo degradado premium */}
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            className="relative bg-gradient-to-br from-primary via-primary/90 to-secondary p-8 pb-10 overflow-hidden"
          >
            {/* Decoration */}
            <div className="absolute top-0 right-0 size-32 bg-white/10 rounded-full blur-3xl -mr-16 -mt-16" />
            
            <SheetTitle className="text-white text-2xl font-black tracking-[-0.05em] uppercase leading-none italic">
              Paloma<span className="opacity-70">Gest</span>
            </SheetTitle>
            <SheetDescription className="text-white/60 text-[9px] font-black uppercase tracking-[0.3em] mt-2 ml-0.5">
              Loft Intelligence
            </SheetDescription>
 
            {/* Avatar y datos del usuario/palomar con diseño premium */}
            <div className="flex items-center gap-4 mt-8">
              <div className="relative group">
                <Avatar className="size-16 border-2 border-white/30 shadow-2xl">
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
                  {userData?.loftName ?? 'Mi Palomar'}
                </p>
                <p className="text-white/50 text-[10px] font-bold truncate mt-0.5">
                  @{userData?.username || 'usuario'}
                </p>
              </div>
            </div>
          </motion.div>
        </SheetHeader>
 
        {/* Lista de módulos del drawer */}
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
                      ? 'bg-primary text-white shadow-lg shadow-primary/20'
                      : isLocked
                        ? 'opacity-30 grayscale cursor-not-allowed'
                        : 'text-muted-foreground hover:bg-primary/5 hover:text-primary'
                  )}
                >
                  {/* Icono del módulo */}
                  <Icon className={cn("size-4 shrink-0", isActive ? "text-white" : "text-primary/70 group-hover:text-primary")} />
 
                  {/* Nombre del módulo */}
                  <span className="flex-1 text-left truncate">
                    {module.label}
                  </span>
 
                  {/* Badge opcional */}
                  {module.badge && (
                    <Badge
                      variant="outline"
                      className="text-[7px] px-1.5 py-0 h-3.5 font-black border-primary/30 text-primary uppercase tracking-tighter"
                    >
                      {module.badge}
                    </Badge>
                  )}
                  {isActive && <div className="absolute right-0 top-1/2 -translate-y-1/2 w-1 h-4 bg-white/30 rounded-l-full" />}
                </motion.button>
              );
            })}
          </div>
        </ScrollArea>
 
        <Separator className="opacity-5" />
 
        {/* Pie del drawer: versión y crédito */}
        <div className="p-6 text-center">
          <p className="text-[8px] font-black text-muted-foreground/30 uppercase tracking-[0.2em] leading-loose">
            v2.1 Prime · Reidell Alcantara<br />
            Architected in Cuba
          </p>
        </div>
      </SheetContent>
    </Sheet>
  );
}
