// ============================================
// COMPETICIONES SCREEN - Módulo 5 - PalomaGest
// Pantalla "En Desarrollo" para el módulo de Competiciones.
// Muestra:
// - Icono de trofeo con animación de pulso
// - Mensaje "Próximamente"
// - Descripción de funciones futuras
// - Botón para notificarse cuando esté disponible
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Trophy, Bell, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function CompeticionesScreen() {
  // Funciones futuras que estarán disponibles
  const futureFeatures = [
    'Registro de competencias',
    'Seguimiento de posiciones',
    'Estadísticas de rendimiento',
    'Clasificaciones y rankings',
  ];

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <div className="flex items-center justify-center size-9 rounded-lg bg-yellow-500/10">
          <Trophy className="size-[18px] text-yellow-500" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Competiciones</h1>
      </div>

      {/* Contenido principal: Coming Soon */}
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 0.2 }}
        className="flex flex-col items-center justify-center px-4 mt-12"
      >
        {/* Trofeo animado con efecto de brillo */}
        <motion.div
          animate={{
            scale: [1, 1.08, 1],
            rotate: [0, 3, -3, 0],
          }}
          transition={{
            duration: 4,
            repeat: Infinity,
            ease: 'easeInOut',
          }}
          className="relative mb-6"
        >
          {/* Anillo de brillo alrededor del trofeo */}
          <motion.div
            animate={{ rotate: 360 }}
            transition={{ duration: 8, repeat: Infinity, ease: 'linear' }}
            className="absolute -inset-6 rounded-full"
            style={{
              background: 'conic-gradient(from 0deg, transparent 0%, rgba(234, 179, 8, 0.2) 25%, transparent 50%, rgba(234, 179, 8, 0.1) 75%, transparent 100%)',
            }}
          />
          <div className="relative size-24 rounded-3xl bg-gradient-to-br from-yellow-400 to-amber-500 flex items-center justify-center shadow-lg">
            <Trophy className="size-12 text-white" strokeWidth={1.5} />
          </div>
        </motion.div>

        {/* Título y subtítulo */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4 }}
          className="text-center"
        >
          <h2 className="text-2xl font-bold bg-gradient-to-r from-yellow-500 to-amber-500 bg-clip-text text-transparent">
            ¡Próximamente!
          </h2>
          <p className="text-sm text-muted-foreground mt-2 max-w-[280px]">
            Estamos trabajando en el módulo de competiciones para que puedas
            gestionar y seguir todas tus competencias de palomas.
          </p>
        </motion.div>

        {/* Lista de funciones futuras */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="w-full max-w-sm mt-6 glass-card p-4"
        >
          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-3">
            Funciones que incluirá
          </h3>
          <div className="space-y-2.5">
            {futureFeatures.map((feature, index) => (
              <motion.div
                key={feature}
                initial={{ opacity: 0, x: -10 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: 0.6 + index * 0.1 }}
                className="flex items-center gap-2 text-sm text-foreground/70"
              >
                <ChevronRight className="size-3 text-yellow-500" />
                {feature}
              </motion.div>
            ))}
          </div>
        </motion.div>

        {/* Botón de notificación */}
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.8 }}
          className="mt-6"
        >
          <Button
            variant="outline"
            className="rounded-lg"
          >
            <Bell className="size-4 mr-2" />
            Notificarme cuando esté disponible
          </Button>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
