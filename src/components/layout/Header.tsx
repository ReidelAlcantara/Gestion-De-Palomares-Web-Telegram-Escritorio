// ============================================
// HEADER - Cabecera de la App - PalomaGest
// Componente de barra superior que muestra:
// - Título "PalomaGest" a la izquierda
// - Icono de campana para notificaciones (centro-derecha)
// - Botón hamburguesa animado (3 líneas → X) arriba a la derecha
//
// Usa Framer Motion para la animación del hamburguesa
// y efecto glassmorphism en el fondo
// ============================================
'use client';

import { motion } from 'framer-motion';
import { Bell, Menu, X } from 'lucide-react';
import { useAppStore } from '@/store/app-store';

// ============================================
// Componente Header
// Se muestra en todas las pantallas excepto:
// splash, tips, register
// ============================================
export function Header() {
  // Estado global: control del drawer
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const isDrawerOpen = useAppStore((s) => s.isDrawerOpen);

  return (
    <motion.header
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' }}
      className="sticky top-0 z-40 w-full"
    >
      {/* Fondo glassmorphism: blur + semitransparente */}
      <div className="glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="flex items-center justify-between">
          {/* Título de la app */}
          <motion.h1
            className="text-lg font-bold text-primary tracking-tight"
            whileTap={{ scale: 0.98 }}
          >
            PalomaGest
          </motion.h1>

          {/* Acciones a la derecha: notificaciones y menú */}
          <div className="flex items-center gap-2">
            {/* Botón de notificaciones (placeholder) */}
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.05 }}
              className="relative flex items-center justify-center size-9 rounded-lg hover:bg-muted transition-colors"
              aria-label="Notificaciones"
            >
              <Bell className="size-[18px] text-foreground/70" />
              {/* Indicador de notificaciones no leídas (dot rojo) */}
              <span className="absolute top-1.5 right-1.5 size-2 bg-destructive rounded-full" />
            </motion.button>

            {/* Botón hamburguesa con animación → X */}
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.05 }}
              onClick={toggleDrawer}
              className="flex items-center justify-center size-9 rounded-lg hover:bg-muted transition-colors"
              aria-label={isDrawerOpen ? 'Cerrar menú' : 'Abrir menú'}
            >
              {/* Animación SVG: 3 líneas se convierten en X */}
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                className="text-foreground/70"
              >
                <motion.line
                  x1="2"
                  y1="4"
                  x2="16"
                  y2="4"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  animate={{
                    rotate: isDrawerOpen ? 45 : 0,
                    y: isDrawerOpen ? 7 : 0,
                  }}
                  transition={{ duration: 0.25, ease: 'easeInOut' }}
                />
                <motion.line
                  x1="2"
                  y1="9"
                  x2="16"
                  y2="9"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  animate={{
                    opacity: isDrawerOpen ? 0 : 1,
                    scaleX: isDrawerOpen ? 0 : 1,
                  }}
                  transition={{ duration: 0.2, ease: 'easeInOut' }}
                />
                <motion.line
                  x1="2"
                  y1="14"
                  x2="16"
                  y2="14"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  animate={{
                    rotate: isDrawerOpen ? -45 : 0,
                    y: isDrawerOpen ? -7 : 0,
                  }}
                  transition={{ duration: 0.25, ease: 'easeInOut' }}
                />
              </svg>
            </motion.button>
          </div>
        </div>
      </div>
    </motion.header>
  );
}
