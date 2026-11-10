// ============================================
// SPLASH SCREEN "STATIFY ENTRANCE" - PalomaGest
// La primera impresión es la que cuenta.
// ============================================
'use client';

import { useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ShieldCheck } from 'lucide-react';
import { useAppStore, isValidScreen } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { useQvaPay } from '@/components/providers/QvaPayProvider';

export function SplashScreen() {
  const tipsCompleted = useAppStore((s) => s.tipsCompleted);
  const isRegistered = useAppStore((s) => s.isRegistered);
  const navigate = useAppStore((s) => s.navigate);
  const { platform, isAuthenticated, isLoading: authLoading } = useAuth();
  const { isQvaPay } = useQvaPay();

  // F2-fix (2026-11-11): espejo por ref de la auth — el temporizador
  // de 3 s del splash debe dispararse UNA vez desde el montaje; meter
  // platform/isAuthenticated en las deps reiniciaba el reloj con cada
  // cambio de estado de auth (fuente extra de pestañeo). El callback
  // lee siempre el último valor por la ref.
  const authRef = useRef({ platform, isAuthenticated, authLoading, isQvaPay });
  useEffect(() => {
    authRef.current = { platform, isAuthenticated, authLoading, isQvaPay };
  }, [platform, isAuthenticated, authLoading, isQvaPay]);

  useEffect(() => {
    let cancelled = false;

    // ============================================
    // Decisión de navegación inicial (F2-fix 2026-11-11):
    //  0. ?skip_landing=1 → register (debug) · ?screen= válido con
    //     registro → esa pantalla (AppShell corrige si falta sesión).
    //  1. Mini-app QvaPay: con sesión → dashboard; sin sesión →
    //     register (QvaPayLoginCard — directriz del contenedor: solo
    //     login con QvaPay). ANTES se miraba isRegistered persistido y
    //     un usuario con sesión caducada caía al dashboard SIN sesión:
    //     lluvia de 401 → logout → Q.close() → cierre instantáneo.
    //  2. Autenticado y registrado → dashboard.
    //  3. Registrado SIN sesión: web → desktop-login (pantalla de
    //     acceso, no el landing: el redirect de AppShell lo forzaba
    //     igual y el paso intermedio por el landing era un ping-pong
    //     visible — «Empezar gratis» asomándose y saltando);
    //     telegram → register (elección de identidad F6);
    //     browser → dashboard (histórico, canal sin auth).
    //  4. Sin registro: web → desktop-login (mismo ping-pong);
    //     resto → landing.
    //  Si la auth sigue cargando (red lenta) se espera hasta 4 s
    //  extra antes de decidir, para no navegar con datos a medias.
    // ============================================
    const decide = (attempt = 0) => {
      if (cancelled) return;
      const auth = authRef.current;
      if (auth.authLoading && attempt < 16) {
        setTimeout(() => decide(attempt + 1), 250);
        return;
      }

      if (typeof window !== 'undefined') {
        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('skip_landing') === '1') {
          navigate('register');
          return;
        }
        // v4.2.0 (auditoría M6): los shortcuts de la PWA instalada
        // (manifest.json) apuntan a ?screen=… — sin esto abrían la app
        // en el flujo normal en vez del módulo prometido.
        // P0-W1 (auditoría 2026-11-10): el parámetro se valida contra
        // la lista blanca de pantallas — ?screen=cualquier-cosa ya no
        // rompe el render (antes: pantalla en blanco garantizada).
        const screenParam = urlParams.get('screen');
        if (screenParam && isRegistered && isValidScreen(screenParam)) {
          navigate(screenParam);
          return;
        }
      }

      // F2 (mini-app QvaPay): quien entra desde QvaPay ya conoce la
      // app (viene del catálogo) — el landing es ruido. Directo al
      // flujo de cuenta/login (plan §7-F2).
      if (auth.isQvaPay || (typeof window !== 'undefined' && !!(window as any).QvaPay)) {
        navigate(auth.isAuthenticated ? 'dashboard' : 'register');
        return;
      }

      if (isRegistered && auth.isAuthenticated) {
        navigate('dashboard');
        return;
      }

      if (isRegistered && !auth.isAuthenticated) {
        if (auth.platform === 'web') {
          navigate('desktop-login');
        } else if (auth.platform === 'telegram') {
          navigate('register');
        } else {
          navigate('dashboard');
        }
        return;
      }

      // Sin registro: en web el redirect de AppShell fuerza la
      // pantalla de acceso — ir directos evita el flash del landing.
      if (auth.platform === 'web') {
        navigate('desktop-login');
      } else {
        navigate('landing');
      }
    };

    const timer = setTimeout(() => decide(), 3000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // Deps de montaje: la decisión lee la auth por ref (ver arriba) y
    // así el reloj de 3 s no se reinicia con cada cambio de estado.
  }, [isRegistered, navigate]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, scale: 1.1 }}
      className="min-h-screen bg-background flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Fondo aurora boreal animado — ondas de color reales */}
      <div className="absolute inset-0 aurora-bg pointer-events-none" />

      {/* Bloques de blur coloridos grandes */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="absolute top-1/4 left-1/2 -translate-x-1/2 size-[500px] rounded-full blur-[100px] opacity-40"
          style={{ background: 'radial-gradient(circle, oklch(0.65 0.29 350 / 0.4), transparent 70%)' }} />
        <div className="absolute bottom-1/4 left-1/3 size-[400px] rounded-full blur-[100px] opacity-40"
          style={{ background: 'radial-gradient(circle, oklch(0.78 0.18 200 / 0.35), transparent 70%)' }} />
        <div className="absolute top-1/3 right-1/4 size-[350px] rounded-full blur-[100px] opacity-30"
          style={{ background: 'radial-gradient(circle, oklch(0.55 0.25 295 / 0.4), transparent 70%)' }} />
      </div>

      {/* Partículas neón flotantes */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {[
          { left: '10%', top: '20%', size: 6, color: 'oklch(0.65 0.29 350)', delay: 0, duration: 8 },
          { left: '85%', top: '15%', size: 8, color: 'oklch(0.78 0.18 200)', delay: 1, duration: 10 },
          { left: '15%', top: '75%', size: 5, color: 'oklch(0.55 0.25 295)', delay: 2, duration: 9 },
          { left: '80%', top: '80%', size: 7, color: 'oklch(0.82 0.20 85)', delay: 0.5, duration: 11 },
          { left: '50%', top: '10%', size: 4, color: 'oklch(0.65 0.29 350)', delay: 1.5, duration: 7 },
          { left: '90%', top: '50%', size: 6, color: 'oklch(0.78 0.18 200)', delay: 2.5, duration: 10 },
          { left: '5%', top: '50%', size: 5, color: 'oklch(0.55 0.25 295)', delay: 3, duration: 8 },
          { left: '70%', top: '30%', size: 5, color: 'oklch(0.65 0.22 160)', delay: 3.5, duration: 9 },
        ].map((p, i) => (
          <div
            key={i}
            className="absolute rounded-full float-particle"
            style={{
              left: p.left,
              top: p.top,
              width: `${p.size}px`,
              height: `${p.size}px`,
              background: p.color,
              boxShadow: `0 0 ${p.size * 2}px ${p.color}`,
              animationDelay: `${p.delay}s`,
              animationDuration: `${p.duration}s`,
            }}
          />
        ))}
      </div>

      <div className="relative z-10 flex flex-col items-center gap-12">
        {/* Animated Brand Mark */}
        <div className="relative">
          {/* Pulse Rings coloridos */}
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
              className="absolute inset-0 rounded-[2.5rem]"
              style={{
                background: i % 2 === 0
                  ? 'oklch(0.65 0.29 350 / 0.25)'
                  : 'oklch(0.78 0.18 200 / 0.25)',
              }}
            />
          ))}

          <motion.div
            initial={{ y: 20, opacity: 0, scale: 0.5 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            transition={{ type: "spring" as const, stiffness: 200, damping: 20 }}
            className="relative size-24 rounded-[2rem] p-1 flex items-center justify-center holo-border"
            style={{
              background: 'linear-gradient(135deg, oklch(0.65 0.29 350), oklch(0.55 0.25 295), oklch(0.78 0.18 200))',
              boxShadow: '0 0 40px -5px oklch(0.65 0.29 350 / 0.6), 0 0 80px -20px oklch(0.78 0.18 200 / 0.4)',
            }}
          >
            {/* Icono oficial de la app — el mismo que la APK Android */}
            <div className="size-full rounded-[1.8rem] overflow-hidden border border-white/20">
               <motion.div
                 animate={{ y: [0, -4, 0] }}
                 transition={{ duration: 2.5, repeat: Infinity, ease: "easeInOut" as const }}
               >
                 <img src="/icons/icon-512.png" alt="PalomaGest" className="size-full object-cover" draggable={false} />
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
                <span className="text-neon-magenta">Paloma</span>
                <span className="text-neon-cyan italic">Gest</span>
              </h1>
              <motion.p
                initial={{ opacity: 0 }}
                animate={{ opacity: 0.7 }}
                transition={{ delay: 0.8 }}
                className="text-[10px] font-black uppercase tracking-[0.5em] text-muted-foreground mt-2 ml-1"
              >
                Loft Intelligence
              </motion.p>
           </motion.div>

           {/* Security / Quality Badge */}
           <motion.div
             initial={{ opacity: 0, y: 5 }}
             animate={{ opacity: 0.6, y: 0 }}
             transition={{ delay: 1 }}
             className="inline-flex items-center gap-2 mt-8 px-3 py-1.5 rounded-full glass-card-premium"
           >
              <ShieldCheck className="size-3 text-neon-cyan breathe" />
              <span className="text-[8px] font-bold uppercase tracking-widest text-foreground/80">Sesiones Revocables · TLS</span>
           </motion.div>
        </div>

        {/* Barra de progreso neón */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1.5 }}
          className="w-40 h-1 rounded-full overflow-hidden bg-muted/30"
        >
          <motion.div
            className="h-full rounded-full"
            style={{
              background: 'linear-gradient(90deg, oklch(0.65 0.29 350), oklch(0.78 0.18 200), oklch(0.55 0.25 295))',
              boxShadow: '0 0 10px oklch(0.65 0.29 350 / 0.6)',
            }}
            initial={{ width: '0%' }}
            animate={{ width: '100%' }}
            transition={{ duration: 2.5, ease: 'easeInOut' as const }}
          />
        </motion.div>
      </div>

      {/* Footer Credit */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 0.3 }}
        transition={{ delay: 2 }}
        className="absolute bottom-12 text-[8px] font-black uppercase tracking-[0.3em] text-muted-foreground"
      >
        Designed by Reidell Alcantara
      </motion.div>
    </motion.div>
  );
}
