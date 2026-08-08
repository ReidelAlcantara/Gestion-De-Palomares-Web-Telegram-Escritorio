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
      // Flujo de navegación inicial:
      // 1. Si nunca completó tips (primera visita histórica)
      //    → LANDING (página de presentación ultramoderna)
      // 2. Si completó tips pero NO está registrado (visitor recurrente
      //    que aún no se ha registrado) → LANDING (decide trial/login)
      // 3. Si ya está registrado → DASHBOARD directo
      //
      // Usamos sessionStorage para no mostrar el landing cada vez
      // que un usuario ya registrado recargue la página en la misma sesión.
      // El landing se muestra una vez por sesión nueva del navegador.
      // ============================================
      const hasSeenLandingThisSession = typeof window !== 'undefined'
        && sessionStorage.getItem('palomagest-landing-seen') === 'true';

      if (!isRegistered) {
        // Usuario no registrado: siempre mostrar landing (a menos que ya lo
        // vimos esta sesión, en cuyo caso ir directo a register)
        if (!hasSeenLandingThisSession && !tipsCompleted) {
          navigate('landing');
        } else {
          navigate('register');
        }
      } else {
        // Usuario ya registrado: directo al dashboard
        navigate('dashboard');
      }
    }, 3000); // 3 segundos para una intro épica
    return () => clearTimeout(timer);
  }, [tipsCompleted, isRegistered, navigate]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.1 }}
      className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Background Decor */}
      <div className="absolute top-0 left-0 w-full h-full pointer-events-none">
         <div className="absolute top-1/4 left-1/2 -translate-x-1/2 size-96 bg-primary/10 rounded-full blur-[60px]" />
         <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 size-96 bg-secondary/10 rounded-full blur-[60px]" />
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
                ease: "easeOut"
              }}
              className="absolute inset-0 rounded-[2.5rem] bg-primary/20"
            />
          ))}

          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.5 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ type: "spring", stiffness: 200, damping: 20 }}
            className="relative size-24 rounded-[2rem] bg-gradient-to-br from-primary via-primary/90 to-secondary p-1 shadow-2xl shadow-primary/30 flex items-center justify-center"
          >
            <div className="size-full rounded-[1.8rem] bg-background/10 backdrop-blur-sm flex items-center justify-center border border-white/20">
               <Bird className="size-12 text-white" strokeWidth={1} />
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
                Paloma<span className="text-primary italic">Gest</span>
              </h1>
              <p className="text-[10px] font-black uppercase tracking-[0.5em] text-muted-foreground opacity-50 mt-2 ml-1">
                Loft Intelligence
              </p>
           </motion.div>

           {/* Security / Quality Badge */}
           <motion.div 
             initial={{ opacity: 0 }}
             animate={{ opacity: 0.4 }}
             transition={{ delay: 1 }}
             className="flex items-center justify-center gap-2 mt-8"
           >
              <ShieldCheck className="size-3" />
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
