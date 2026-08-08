// ============================================
// SPLASH SCREEN "STATIFY ENTRANCE" - PalomaGest
// La primera impresión es la que cuenta.
// ============================================
'use client';

import { useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bird, ShieldCheck } from 'lucide-react';
import { useAppStore } from '@/store/app-store';

export function SplashScreen() {
  const tipsCompleted = useAppStore((s) => s.tipsCompleted);
  const isRegistered = useAppStore((s) => s.isRegistered);
  const navigate = useAppStore((s) => s.navigate);

  useEffect(() => {
    const timer = setTimeout(() => {
      // ============================================
      // Flujo de navegación inicial SIMPLE y robusto:
      // 1. Si ya está registrado → DASHBOARD directo
      // 2. Si NO está registrado → LANDING (siempre, sin importar sessionStorage)
      //
      // El LandingScreen se encarga de marcar 'palomagest-landing-seen'
      // en sessionStorage para que, si el usuario recarga la página
      // estando en el landing, no vuelva a aparecer. Pero el splash
      // NO verifica sessionStorage — siempre va al landing para
      // usuarios no registrados.
      //
      // Bypass de debug: si la URL tiene ?skip_landing=1, saltar directo
      // a register (útil para desarrollo y testing).
      // ============================================
      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('skip_landing') === '1') {
          navigate('register');
          return;
        }
      }

      if (isRegistered) {
        navigate('dashboard');
      } else {
        navigate('landing');
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [isRegistered, navigate]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.1 }}
      className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Fondo mesh gradient animado */}
      <div className="absolute inset-0 mesh-gradient opacity-40 pointer-events-none" />

      {/* Partículas flotantes decorativas */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {[
          { left: '10%', top: '20%', size: 6, delay: 0, duration: 8 },
          { left: '85%', top: '15%', size: 8, delay: 1, duration: 10 },
          { left: '15%', top: '75%', size: 5, delay: 2, duration: 9 },
          { left: '80%', top: '80%', size: 7, delay: 0.5, duration: 11 },
          { left: '50%', top: '10%', size: 4, delay: 1.5, duration: 7 },
          { left: '90%', top: '50%', size: 6, delay: 2.5, duration: 10 },
          { left: '5%', top: '50%', size: 5, delay: 3, duration: 8 },
        ].map((p, i) => (
          <div
            key={i}
            className="absolute rounded-full bg-primary/30 float-particle"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
            }}
          />
        ))}
      </div>

      {/* Bloques de blur decorativos */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
         <div className="absolute top-1/4 left-1/2 -translate-x-1/2 size-96 bg-primary/10 rounded-full blur-[80px]" />
         <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 size-96 bg-secondary/10 rounded-full blur-[80px]" />
      </div>

      <div className="relative z-10 flex flex-col items-center gap-12">
        {/* Animated Brand Mark */}
        <div className="relative">
          {/* Pulse Rings */}
          {[1, 2, 3].map((i) => (
            <motion.div
              key={i}
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: [1, 1.8, 2.5], opacity: [0.5, 0.2, 0] }}
              transition={{
                duration: 3,
                repeat: Infinity,
                delay: i * 0.8,
                ease: "easeOut" as const
              }}
              className="absolute inset-0 rounded-[2.5rem] bg-primary/20"
            />
          ))}

          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.5 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ type: "spring" as const, stiffness: 200, damping: 20 }}
            className="relative size-24 rounded-[2rem] bg-gradient-to-br from-primary via-primary/90 to-secondary p-1 shadow-2xl shadow-primary/30 flex items-center justify-center glow-pulse"
          >
            <div className="size-full rounded-[1.8rem] bg-background/10 backdrop-blur-sm flex items-center justify-center border border-white/20">
               <motion.div
                 animate={{ y: [0, -4, 0] }}
                 transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" as const }}
               >
                 <Bird className="size-12 text-white" strokeWidth={1} />
               </motion.div>
            </div>
          </motion.div>
        </div>

        {/* Title & Brand Identity */}
        <div className="text-center space-y-4">
           <motion.div
             initial={{ y: 10, opacity: 0 }}
             animate={{ y: 0, opacity: 1 }}
             transition={{ delay: 0.5 }}
           >
              <h1 className="text-4xl font-black tracking-[-0.05em] uppercase leading-none">
                Paloma<span className="text-gradient-animated italic">Gest</span>
              </h1>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.5 }}
                transition={{ delay: 0.8 }}
                className="text-[10px] font-black uppercase tracking-[0.5em] text-muted-foreground mt-2 ml-1"
              >
                Loft Intelligence
              </motion.p>
           </motion.div>

           {/* Security / Quality Badge */}
           <motion.div
             initial={{ opacity: 0, y: 5 }}
             animate={{ opacity: 0.4, y: 0 }}
             transition={{ delay: 1 }}
             className="flex items-center justify-center gap-2 mt-8"
           >
              <ShieldCheck className="size-3 breathe" />
              <span className="text-[8px] font-bold uppercase tracking-widest">End-to-End Encrypted</span>
           </motion.div>
        </div>

        {/* Custom Win11 Spinner Ultra-Minimalist */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.2 }}
          className="mt-8"
        >
          <div className="win11-spinner scale-75" />
        </motion.div>

        {/* Barra de progreso indeterminada */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.5 }}
          className="w-32 h-1 rounded-full progress-indeterminate"
        />
      </div>

      {/* Footer Credit */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.2 }}
        transition={{ delay: 2 }}
        className="absolute bottom-12 text-[8px] font-black uppercase tracking-[0.3em]"
      >
        Designed by Reidell Alcantara
      </motion.div>
    </motion.div>
  );
}
