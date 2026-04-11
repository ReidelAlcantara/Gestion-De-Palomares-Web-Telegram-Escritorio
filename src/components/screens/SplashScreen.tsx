// ============================================
// SPLASH SCREEN - Pantalla de Carga - PalomaGest
// Primera pantalla que se muestra al abrir la app.
// Contenido:
// - Icono de la app (Bird de Lucide)
// - Título "PalomaGest"
// - Subtítulo "Gestión Integral de Palomares"
// - Spinner circular estilo Windows 11
//
// Comportamiento:
// - Se muestra SIEMPRE al iniciar (2.5 segundos)
// - Si el usuario ya completó tips → va al Dashboard
// - Si es usuario nuevo → va a Tips
// ============================================
'use client';

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { Bird } from 'lucide-react';
import { useAppStore } from '@/store/app-store';

export function SplashScreen() {
  // Estado global
  const tipsCompleted = useAppStore((s) => s.tipsCompleted);
  const isRegistered = useAppStore((s) => s.isRegistered);
  const navigate = useAppStore((s) => s.navigate);

  // Redirigir automáticamente después de 2.5 segundos
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!tipsCompleted) {
        // Usuario nuevo: mostrar tips
        navigate('tips');
      } else if (!isRegistered) {
        // Tips completados pero no registrado: mostrar registro
        navigate('register');
      } else {
        // Usuario registrado: ir al dashboard
        navigate('dashboard');
      }
    }, 2500);

    return () => clearTimeout(timer);
  }, [tipsCompleted, isRegistered, navigate]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.5 }}
      className="min-h-screen flex flex-col items-center justify-center p-6 relative overflow-hidden"
    >
      {/* Fondo con gradiente decorativo */}
      <div className="absolute inset-0 animated-gradient-bg opacity-5" />

      {/* Contenido principal centrado */}
      <div className="relative z-10 flex flex-col items-center gap-6">
        {/* Icono de la app con animación de entrada */}
        <motion.div
          initial={{ scale: 0, rotate: -180 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{
            type: 'spring',
            stiffness: 200,
            damping: 15,
            delay: 0.2,
          }}
          className="relative"
        >
          {/* Círculo decorativo detrás del icono */}
          <motion.div
            initial={{ scale: 0.8 }}
            animate={{ scale: [0.8, 1.1, 0.8] }}
            transition={{
              duration: 2,
              repeat: Infinity,
              ease: 'easeInOut',
            }}
            className="absolute -inset-4 rounded-full bg-gradient-to-br from-primary/20 to-secondary/20"
          />
          <div className="relative size-20 flex items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary shadow-lg">
            <Bird className="size-10 text-white" strokeWidth={1.5} />
          </div>
        </motion.div>

        {/* Título de la app */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5, duration: 0.5 }}
          className="text-center"
        >
          <h1 className="text-3xl font-bold tracking-tight bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent">
            PalomaGest
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Gestión Integral de Palomares
          </p>
        </motion.div>

        {/* Spinner circular estilo Windows 11 */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.8 }}
        >
          <div className="win11-spinner" />
        </motion.div>
      </div>
    </motion.div>
  );
}
