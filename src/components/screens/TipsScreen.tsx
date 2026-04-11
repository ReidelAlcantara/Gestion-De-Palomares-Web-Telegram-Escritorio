// ============================================
// TIPS SCREEN - Pantalla de Tips Interactivos - PalomaGest
// Pantalla de onboarding que se muestra SOLO UNA VEZ
// después de la instalación. Presenta 10 tips en formato
// carrusel con iconos, títulos y descripciones.
//
// Navegación:
// - Botón "Siguiente" para avanzar
// - Botón "Omitir Todo" para saltar
// - Indicador de puntos (dots) mostrando progreso
//
// Al finalizar u omitir → va a la pantalla de Registro
// ============================================
'use client';

import { useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  Bird,
  Heart,
  Pill,
  Target,
  Trophy,
  DollarSign,
  BarChart3,
  Settings,
  Key,
  ChevronRight,
  SkipForward,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';

// ============================================
// Definición de los 10 tips del onboarding
// Cada tip tiene: icono, título y descripción
// ============================================
interface Tip {
  icon: React.ElementType;
  title: string;
  description: string;
  // Gradiente de fondo decorativo para cada tarjeta
  gradient: string;
}

const tips: Tip[] = [
  {
    icon: Home,
    title: 'Bienvenido a PalomaGest',
    description:
      'Tu asistente completo para gestionar tu palomar desde Telegram.',
    gradient: 'from-primary/10 via-blue-50 to-secondary/10 dark:from-primary/5 dark:via-blue-950/20 dark:to-secondary/5',
  },
  {
    icon: Bird,
    title: 'Registra tus Palomas',
    description:
      'Agrega todas tus palomas con nombre, color, raza, rol y foto.',
    gradient: 'from-green-50 to-emerald-50 dark:from-green-950/20 dark:to-emerald-950/20',
  },
  {
    icon: Heart,
    title: 'Control de Reproducción',
    description:
      'Gestiona cruces, seguimiento de huevos, incubación y nacimiento de pichones.',
    gradient: 'from-pink-50 to-rose-50 dark:from-pink-950/20 dark:to-rose-950/20',
  },
  {
    icon: Pill,
    title: 'Tratamientos Médicos',
    description:
      'Lleva un registro completo de enfermedades, medicamentos y dosis.',
    gradient: 'from-orange-50 to-amber-50 dark:from-orange-950/20 dark:to-amber-950/20',
  },
  {
    icon: Target,
    title: 'Registro de Capturas',
    description:
      'Registra las capturas de tus palomos seductores con todos los detalles.',
    gradient: 'from-cyan-50 to-teal-50 dark:from-cyan-950/20 dark:to-teal-950/20',
  },
  {
    icon: Trophy,
    title: 'Competiciones (Próximamente)',
    description:
      'Pronto podrás gestionar y seguir tus competencias de palomas.',
    gradient: 'from-yellow-50 to-amber-50 dark:from-yellow-950/20 dark:to-amber-950/20',
  },
  {
    icon: DollarSign,
    title: 'Compra y Venta',
    description:
      'Controla tus finanzas: compras, ventas de palomas y artículos.',
    gradient: 'from-emerald-50 to-green-50 dark:from-emerald-950/20 dark:to-green-950/20',
  },
  {
    icon: BarChart3,
    title: 'Estadísticas Generales',
    description:
      'Visualiza gráficos y datos estadísticos de todo tu palomar.',
    gradient: 'from-indigo-50 to-violet-50 dark:from-indigo-950/20 dark:to-violet-950/20',
  },
  {
    icon: Settings,
    title: 'Configuración',
    description:
      'Personaliza colores, razas, roles y preferencias de la app.',
    gradient: 'from-slate-50 to-gray-50 dark:from-slate-900/30 dark:to-gray-900/30',
  },
  {
    icon: Key,
    title: 'Licencia',
    description:
      'Activa tu licencia para desbloquear todas las funciones de la app.',
    gradient: 'from-primary/10 to-secondary/10 dark:from-primary/5 dark:to-secondary/5',
  },
];

// ============================================
// Variantes de animación para las transiciones de tips
// ============================================
const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 300 : -300,
    opacity: 0,
  }),
  center: {
    x: 0,
    opacity: 1,
  },
  exit: (direction: number) => ({
    x: direction < 0 ? 300 : -300,
    opacity: 0,
  }),
};

export function TipsScreen() {
  // Estado del tip actual (índice 0-9)
  const [currentIndex, setCurrentIndex] = useState(0);
  // Dirección del swipe para la animación
  const [direction, setDirection] = useState(1);

  const navigate = useAppStore((s) => s.navigate);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);

  // Avanzar al siguiente tip
  const goNext = useCallback(() => {
    if (currentIndex < tips.length - 1) {
      setDirection(1);
      setCurrentIndex((prev) => prev + 1);
    } else {
      // Último tip: marcar como completado e ir a registro
      setTipsCompleted(true);
      navigate('register');
    }
  }, [currentIndex, setTipsCompleted, navigate]);

  // Retroceder al tip anterior
  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      setDirection(-1);
      setCurrentIndex((prev) => prev - 1);
    }
  }, [currentIndex]);

  // Omitir todos los tips e ir al registro
  const skipAll = useCallback(() => {
    setTipsCompleted(true);
    navigate('register');
  }, [setTipsCompleted, navigate]);

  // Tip actual renderizado
  const currentTip = tips[currentIndex];
  const Icon = currentTip.icon;
  const isLast = currentIndex === tips.length - 1;
  const isFirst = currentIndex === 0;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="min-h-screen flex flex-col p-4"
    >
      {/* Área del carrusel de tips */}
      <div className="flex-1 flex flex-col items-center justify-center">
        {/* Contenedor de la tarjeta de tip */}
        <div className="w-full max-w-sm relative overflow-hidden">
          <AnimatePresence mode="wait" custom={direction}>
            <motion.div
              key={currentIndex}
              custom={direction}
              variants={slideVariants}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              drag="x"
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.2}
              onDragEnd={(_, info) => {
                // Swipe para cambiar de tip
                if (info.offset.x > 80) goPrev();
                else if (info.offset.x < -80) goNext();
              }}
              className={`bg-gradient-to-br ${currentTip.gradient} rounded-2xl p-8 text-center glass-card`}
            >
              {/* Icono del tip */}
              <motion.div
                initial={{ scale: 0 }}
                animate={{ scale: 1 }}
                transition={{ delay: 0.1, type: 'spring', stiffness: 200 }}
                className="inline-flex items-center justify-center size-16 rounded-2xl bg-gradient-to-br from-primary to-secondary mb-5 shadow-md"
              >
                <Icon className="size-8 text-white" strokeWidth={1.5} />
              </motion.div>

              {/* Título del tip */}
              <h2 className="text-xl font-bold text-foreground mb-3">
                {currentTip.title}
              </h2>

              {/* Descripción del tip */}
              <p className="text-sm text-muted-foreground leading-relaxed">
                {currentTip.description}
              </p>
            </motion.div>
          </AnimatePresence>
        </div>

        {/* Indicador de puntos (dots) */}
        <div className="flex items-center gap-2 mt-6">
          {tips.map((_, index) => (
            <motion.div
              key={index}
              className="rounded-full"
              animate={{
                width: index === currentIndex ? 24 : 8,
                backgroundColor:
                  index === currentIndex
                    ? 'var(--primary)'
                    : 'var(--muted-foreground)',
                opacity: index === currentIndex ? 1 : 0.3,
              }}
              transition={{ duration: 0.3 }}
            />
          ))}
        </div>
      </div>

      {/* Botones de navegación */}
      <div className="flex items-center justify-between pt-4 pb-2">
        {/* Botón "Omitir Todo" (solo si no es el primero) */}
        {!isFirst ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={skipAll}
            className="text-muted-foreground"
          >
            <SkipForward className="size-4 mr-1" />
            Omitir
          </Button>
        ) : (
          <div />
        )}

        {/* Botón "Siguiente" o "Comenzar" (último tip) */}
        <Button
          onClick={goNext}
          className="rounded-xl px-6 bg-gradient-to-r from-primary to-secondary text-white shadow-md hover:shadow-lg transition-shadow"
        >
          {isLast ? 'Comenzar' : 'Siguiente'}
          <ChevronRight className="size-4 ml-1" />
        </Button>
      </div>
    </motion.div>
  );
}
