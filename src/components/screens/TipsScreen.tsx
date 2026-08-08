// ============================================
// TIPS "STATIFY ONBOARDING" - PalomaGest
// El manual de vuelo para tu palomar inteligente.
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
  Sparkles,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';

interface Tip {
  icon: React.ElementType;
  title: string;
  description: string;
  color: string;
  bg: string;
}

const tips: Tip[] = [
  { icon: Home, title: 'Bienvenido a PalomaGest', description: 'Tu asistente completo para gestionar tu palomar desde Telegram.', color: 'text-primary', bg: 'bg-primary/10' },
  { icon: Bird, title: 'Registra tus Palomas', description: 'Agrega ejemplares con nombre, color, raza, rol y foto HD.', color: 'text-blue-500', bg: 'bg-blue-500/10' },
  { icon: Heart, title: 'Control de Reproducción', description: 'Gestiona cruces, seguimiento de huevos y nacimientos.', color: 'text-pink-500', bg: 'bg-pink-500/10' },
  { icon: Pill, title: 'Tratamientos Médicos', description: 'Registro completo de enfermedades, medicamentos y dosis.', color: 'text-orange-500', bg: 'bg-orange-500/10' },
  { icon: Target, title: 'Registro de Capturas', description: 'Registra las conquistas de tus palomos seductores.', color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
  { icon: Trophy, title: 'Competiciones Active', description: 'Gestiona competiciones y sigue rankings en tiempo real.', color: 'text-yellow-500', bg: 'bg-yellow-500/10' },
  { icon: DollarSign, title: 'Finanzas & Logística', description: 'Control de compras, ventas y artículos de tu palomar.', color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  { icon: BarChart3, title: 'Estadísticas Premium', description: 'Visualiza gráficos avanzados de todo tu ecosistema.', color: 'text-violet-500', bg: 'bg-violet-500/10' },
  { icon: Settings, title: 'Máxima Personalización', description: 'Configura cada detalle de la app según tus necesidades.', color: 'text-slate-500', bg: 'bg-slate-500/10' },
  { icon: Key, title: 'Licencia Statify', description: 'Activa tu acceso total para desbloquear el poder completo.', color: 'text-primary', bg: 'bg-primary/10' },
];

const slideVariants = {
  enter: (direction: number) => ({ x: direction > 0 ? 500 : -500, opacity: 0, scale: 0.8 }),
  center: { x: 0, opacity: 1, scale: 1 },
  exit: (direction: number) => ({ x: direction < 0 ? 500 : -500, opacity: 0, scale: 0.8 }),
};

export function TipsScreen() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const navigate = useAppStore((s) => s.navigate);
  const setTipsCompleted = useAppStore((s) => s.setTipsCompleted);

  const goNext = useCallback(() => {
    if (currentIndex < tips.length - 1) {
      setDirection(1);
      setCurrentIndex((prev) => prev + 1);
    } else {
      setTipsCompleted(true);
      navigate('register');
    }
  }, [currentIndex, setTipsCompleted, navigate]);

  const goPrev = useCallback(() => {
    if (currentIndex > 0) {
      setDirection(-1);
      setCurrentIndex((prev) => prev - 1);
    }
  }, [currentIndex]);

  const skipAll = useCallback(() => {
    setTipsCompleted(true);
    navigate('register');
  }, [setTipsCompleted, navigate]);

  const currentTip = tips[currentIndex];
  const Icon = currentTip.icon;
  const isLast = currentIndex === tips.length - 1;
  const isFirst = currentIndex === 0;

  return (
    <div className="min-h-screen bg-background flex flex-col p-6 overflow-hidden relative">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Background Decor */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-96 bg-primary/5 rounded-full blur-[60px] pointer-events-none" />

      {/* Header Info */}
      <div className="pt-8 flex items-center justify-between z-10">
         <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center">
               <Sparkles className="size-4 text-primary" />
            </div>
            <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Manual de Inicio</span>
         </div>
         {!isLast && (
           <button onClick={skipAll} className="flex items-center gap-1.5 text-[9px] font-black uppercase tracking-widest text-muted-foreground hover:text-primary transition-colors">
              Omitir Guía <SkipForward className="size-3" />
           </button>
         )}
      </div>

      {/* Slide Area */}
      <div className="flex-1 flex flex-col items-center justify-center relative z-10">
         <div className="w-full max-w-sm">
            <AnimatePresence mode="wait" custom={direction}>
               <motion.div
                 key={currentIndex}
                 custom={direction}
                 variants={slideVariants}
                 initial="enter"
                 animate="center"
                 exit="exit"
                 transition={{ type: 'spring' as const, stiffness: 200, damping: 25 }}
                 className="glass-card p-10 rounded-[3rem] text-center border-white/10 shadow-2xl relative overflow-hidden"
               >
                  {/* Icon Area */}
                  <motion.div
                    initial={{ scale: 0, rotate: -45 }}
                    animate={{ scale: 1, rotate: 0 }}
                    className={`inline-flex items-center justify-center size-24 rounded-[2rem] ${currentTip.bg} mb-8 shadow-inner`}
                  >
                     <Icon className={`size-12 ${currentTip.color}`} strokeWidth={1.5} />
                  </motion.div>

                  <div className="space-y-4">
                     <h2 className="text-2xl font-black uppercase tracking-tighter leading-none italic">
                       {currentTip.title}
                     </h2>
                     <p className="text-sm font-bold text-muted-foreground leading-relaxed max-w-[240px] mx-auto opacity-70">
                       {currentTip.description}
                     </p>
                  </div>

                  {/* Visual Progress inside card */}
                  <div className="absolute top-6 right-8 text-[8px] font-black uppercase tracking-widest opacity-20">
                    Paso {currentIndex + 1} / {tips.length}
                  </div>
               </motion.div>
            </AnimatePresence>
         </div>

         {/* Navigation Dots Statify Styled */}
         <div className="flex items-center gap-1.5 mt-10">
            {tips.map((_, index) => (
              <motion.div
                key={index}
                className="h-1.5 rounded-full bg-primary"
                animate={{
                  width: index === currentIndex ? 24 : 6,
                  opacity: index === currentIndex ? 1 : 0.2,
                }}
              />
            ))}
         </div>
      </div>

      {/* Footer Actions */}
      <div className="pb-8 pt-4 flex items-center justify-between z-10">
         <div className="flex gap-2">
            {!isFirst && (
               <Button variant="outline" size="icon" onClick={goPrev} className="size-14 rounded-2xl border-none glass-card">
                  <motion.div whileTap={{ x: -5 }}><ChevronRight className="size-5 rotate-180" /></motion.div>
               </Button>
            )}
         </div>

         <Button 
           onClick={goNext}
           className="h-16 px-10 rounded-[2rem] bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/20 group"
         >
           {isLast ? 'Empezar ahora' : 'Siguiente'}
           <ChevronRight className="size-5 ml-2 group-hover:translate-x-1 transition-transform" />
         </Button>
      </div>
    </div>
  );
}
