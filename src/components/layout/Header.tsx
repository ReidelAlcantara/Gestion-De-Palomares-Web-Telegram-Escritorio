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

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, WifiOff, RefreshCw, CloudUpload } from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { NotificationDrawer } from './NotificationDrawer';
import { apiFetch } from '@/lib/api';
import { isOnline, onConnectivityChange } from '@/lib/platform';
import { useDrawerNavigation } from '@/components/hooks/usePlatformLayout';
import { useOfflineSync } from '@/lib/offline-queue';
import { haptic } from '@/lib/haptics';

// ============================================
// Componente Header
// Se muestra en todas las pantallas excepto:
// splash, tips, register
// ============================================
export function Header() {
  // Estado global: control del drawer
  const toggleDrawer = useAppStore((s) => s.toggleDrawer);
  const isDrawerOpen = useAppStore((s) => s.isDrawerOpen);

  // Estado local para notificaciones
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const [scrolled, setScrolled] = useState(false);
  const [currentTime, setCurrentTime] = useState('');

  // Hook de sincronización offline
  // v4.15.0 (PG-04, §2.5): `failed` = conflictos/rechazos PENDIENTES de
  // decisión en la dead-letter — el badge persistente que lleva al usuario
  // al resolutor (Configuración → Sincronización).
  const { online, pendingCount, syncing, failed } = useOfflineSync();

  // ============================================
  // Detectar scroll para cambiar estilo del header
  // ============================================
  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 20);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // ============================================
  // Reloj en vivo (actualiza cada minuto)
  // ============================================
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTime(now.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }));
    };
    updateTime();
    const interval = setInterval(updateTime, 60000);

    // F2 (mini-app QvaPay): la acción "bell" del header nativo llega
    // como evento. El componente sigue montado (solo su superficie
    // está oculta por CSS) y el NotificationDrawer viaja por portal.
    const handleOpenNotifications = () => setIsNotificationsOpen(true);
    window.addEventListener('palomagest:open-notifications', handleOpenNotifications);

    return () => {
      clearInterval(interval);
      window.removeEventListener('palomagest:open-notifications', handleOpenNotifications);
    };
  }, []);

  // Cargar contador de notificaciones
  // v4.3.3 (P2-20 del informe): endpoint LIGERO /api/notifications/
  // unread-count (un número, sin traer 50 filas completas) + pausa
  // cuando la pestaña está oculta (antes: polling fijo cada 60 s
  // multiplicado por usuarios/dispositivos aunque nadie mirara).
  useEffect(() => {
    let cancelled = false;
    async function checkNotifications() {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      try {
        const res = await apiFetch('/api/notifications/unread-count');
        if (!cancelled && res.ok) {
          const data = await res.json();
          setUnreadCount(typeof data?.count === 'number' ? data.count : 0);
        }
      } catch (e) {
        console.error('Error fetching notifications count:', e);
      }
    }
    checkNotifications();
    const interval = setInterval(checkNotifications, 60000); // Cada minuto (solo en primer plano)

    // Al volver a la pestaña: refrescar ya (pudo pasar un ciclo entero oculto)
    const onVisible = () => {
      if (document.visibilityState === 'visible') void checkNotifications();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      cancelled = true;
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  // v4.0.0: la hamburguesa solo existe donde existe el drawer
  // (APK nativa + Telegram). En web/PWA la navegación vive en la
  // barra inferior flotante y el header queda limpio.
  const showDrawerButton = useDrawerNavigation();

  // La detección de online/offline ahora la maneja useOfflineSync()
  // pero necesitamos el efecto por compatibilidad con código existente

  return (
    <motion.header
      initial={{ opacity: 0, y: -20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: 'easeOut' as const }}
      className="sticky top-0 z-40 w-full"
    >
      {/* Fondo glassmorphism dinámico: más sólido cuando hay scroll.
          `header-surface`: en el APK (edge-to-edge) el cristal se extiende
          bajo la barra de estado vía safe-area (ver globals.css) */}
      <div className={`header-surface rounded-none border-x-0 border-t-0 px-5 py-3.5 backdrop-blur-2xl transition-all duration-300 sm:px-8 lg:px-12 ${
        scrolled
          ? 'bg-background/95 shadow-lg shadow-primary/5 border-b border-primary/30'
          : 'glass-card-premium bg-background/70'
      }`}>
        <div className="flex items-center justify-between max-w-[1400px] mx-auto">
          {/* Título de la app + indicador offline + reloj */}
          <div className="flex items-center gap-2">
            <motion.h1
              className="text-xl font-black tracking-[-0.05em] uppercase pointer-events-none flex items-center gap-2"
              whileTap={{ scale: 0.98 }}
            >
              <span className="text-primary">Paloma</span>
              <span className="text-secondary italic">Gest</span>
            </motion.h1>

            {/* Reloj discreto (solo en desktop) */}
            {currentTime && (
              <span className="hidden lg:inline text-[10px] font-bold text-muted-foreground/60 uppercase tracking-widest ml-2">
                {currentTime}
              </span>
            )}

            {/* Badge offline + cola de sincronización */}
            <AnimatePresence>
              {syncing && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 border border-primary/20"
                >
                  <RefreshCw className="size-3 text-primary animate-spin" />
                  <span className="text-[8px] font-black uppercase tracking-widest text-primary">
                    Sincronizando
                  </span>
                </motion.span>
              )}
              {!online && !syncing && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 border border-amber-500/20"
                >
                  <WifiOff className="size-3 text-amber-500" />
                  {pendingCount > 0 ? (
                    <>
                      <span className="text-[8px] font-black uppercase tracking-widest text-amber-500">
                        Offline ({pendingCount})
                      </span>
                      <CloudUpload className="size-3 text-amber-500" />
                    </>
                  ) : (
                    <span className="text-[8px] font-black uppercase tracking-widest text-amber-500">
                      Sin conexión
                    </span>
                  )}
                </motion.span>
              )}
              {/* v4.15.0 (PG-04, plan fase 2 §2.5): badge PERSISTENTE de
                  conflictos sin resolver (dead-letter). Permanece mientras
                  haya decisiones pendientes — online u offline — y guía al
                  resolutor (Configuración → Sincronización). */}
              {failed > 0 && (
                <motion.span
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-orange-500/10 border border-orange-500/30"
                  data-testid="sync-conflicts-badge"
                  title="Cambios en conflicto o rechazados — revísalos en Configuración → Sincronización"
                >
                  <CloudUpload className="size-3 text-orange-500" />
                  <span className="text-[8px] font-black uppercase tracking-widest text-orange-500">
                    {failed} sin resolver
                  </span>
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          {/* Acciones a la derecha: notificaciones y menú */}
          <div className="flex items-center gap-2">
            {/* Botón de notificaciones real */}
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.05 }}
              onClick={() => {
                haptic.light();
                setIsNotificationsOpen(true);
              }}
              className="relative flex items-center justify-center size-10 rounded-xl hover:bg-muted transition-colors"
              aria-label="Notificaciones"
            >
              <Bell className="size-5 text-foreground/80 outline-none" />
              {/* Indicador de notificaciones no leídas */}
              <AnimatePresence>
                {unreadCount > 0 && (
                  <motion.span
                    initial={{ scale: 0 }}
                    animate={{ scale: 1 }}
                    exit={{ scale: 0 }}
                    className="absolute top-2.5 right-2.5 size-2 bg-destructive rounded-full ring-2 ring-background ring-offset-0 shadow-sm"
                  />
                )}
              </AnimatePresence>
            </motion.button>

            <NotificationDrawer 
              open={isNotificationsOpen} 
              onOpenChange={setIsNotificationsOpen} 
            />

            {/* Botón hamburguesa - Animación Premium
                (solo APK/Telegram; en web/PWA no hay drawer) */}
            {showDrawerButton && (
              <motion.button
                whileTap={{ scale: 0.92, rotate: isDrawerOpen ? -5 : 5 }}
                whileHover={{ scale: 1.05 }}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleDrawer();
                }}
                className="flex items-center justify-center size-10 rounded-xl hover:bg-muted transition-all duration-300"
                aria-label={isDrawerOpen ? 'Cerrar menú' : 'Abrir menú'}
              >
                <div className="relative size-5 flex flex-col justify-between items-end">
                  <motion.span
                    animate={{
                      width: isDrawerOpen ? '100%' : '100%',
                      rotate: isDrawerOpen ? 45 : 0,
                      y: isDrawerOpen ? 9 : 0,
                    }}
                    className="h-0.5 bg-foreground/80 rounded-full block origin-center"
                    transition={{ type: 'spring' as const, stiffness: 260, damping: 20 }}
                  />
                  <motion.span
                    animate={{
                      width: isDrawerOpen ? '0%' : '70%',
                      opacity: isDrawerOpen ? 0 : 1,
                    }}
                    className="h-0.5 bg-foreground/80 rounded-full block"
                    transition={{ duration: 0.2 }}
                  />
                  <motion.span
                    animate={{
                      width: isDrawerOpen ? '100%' : '100%',
                      rotate: isDrawerOpen ? -45 : 0,
                      y: isDrawerOpen ? -9 : 0,
                    }}
                    className="h-0.5 bg-foreground/80 rounded-full block origin-center"
                    transition={{ type: 'spring' as const, stiffness: 260, damping: 20 }}
                  />
                </div>
              </motion.button>
            )}
          </div>
        </div>
      </div>
    </motion.header>
  );
}
