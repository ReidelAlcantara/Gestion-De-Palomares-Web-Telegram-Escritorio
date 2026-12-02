'use client';

import * as React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Bell, 
  Settings, 
  Trash2, 
  Calendar, 
  AlertCircle,
  Egg,
  Heart,
  Syringe,
  Info,
  WifiOff,
  RefreshCw
} from 'lucide-react';
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@/components/ui/drawer';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { cn } from '@/lib/utils';
import { apiFetch } from '@/lib/api';
// v4.3.1 (auditoría): el engranaje y actionUrl navegan con el navigate
// del store (mismo mecanismo que el resto de la app)
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';

interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  actionUrl?: string | null;
  createdAt: string;
  status: string;
}

interface NotificationDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function NotificationDrawer({
  open,
  onOpenChange,
}: NotificationDrawerProps) {
  const [notifications, setNotifications] = React.useState<Notification[]>([]);
  const [isLoading, setIsLoading] = React.useState(false);
  const [isClearing, setIsClearing] = React.useState(false);
  // v4.3.3 (P2-10 del informe): un fallo de red ya no se disfraza de
  // "Silencio Absoluto" — estado de error explícito con Reintentar
  const [loadError, setLoadError] = React.useState(false);
  // v4.3.1 (auditoría): navegación desde el drawer (engranaje + actionUrl)
  const navigate = useAppStore((s) => s.navigate);

  // v4.3.1 (auditoría): actionUrl → pantalla interna de la app. Las URLs
  // vienen como /treatment/<id> y /breeding/<id> (src/lib/notifications.ts);
  // se mapean a las pantallas de detalle existentes con su id seleccionado.
  const openActionUrl = React.useCallback((actionUrl: string) => {
    const setIdFor = (setter: (id: string | null) => void) => {
      const id = actionUrl.split('/')[2];
      if (id) setter(id);
    };
    if (actionUrl.startsWith('/treatment/')) {
      setIdFor(useAppStore.getState().setSelectedTreatmentId);
      navigate('tratamientos-detail');
    } else if (actionUrl.startsWith('/breeding/')) {
      setIdFor(useAppStore.getState().setSelectedBreedingId);
      navigate('reproduccion-detail');
    } else if (actionUrl.startsWith('/capture/')) {
      setIdFor(useAppStore.getState().setSelectedCaptureId);
      navigate('capturas-detail');
    }
  }, [navigate]);

  const fetchNotifications = React.useCallback(async () => {
    setIsLoading(true);
    setLoadError(false);
    try {
      const res = await apiFetch('/api/notifications?limit=20');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data);
      } else {
        // v4.3.3 (P2-10): respuesta de error del servidor → estado de error
        setLoadError(true);
      }
    } catch (error) {
      // v4.3.3 (P2-10): fallo de red → estado de error con Reintentar
      console.error('Error fetching notifications:', error);
      setLoadError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // ============================================
  // Limpiar feed: elimina del servidor las notificaciones
  // ya enviadas/fallidas (las pendientes se conservan).
  // (antes este botón no tenía handler)
  // ============================================
  const handleClearFeed = React.useCallback(async () => {
    setIsClearing(true);
    try {
      const res = await apiFetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'clear-sent' }),
      });
      if (res.ok) {
        const data = await res.json();
        toast.success(`Feed limpiado (${data.deleted ?? 0} notificaciones eliminadas)`);
        await fetchNotifications();
      } else {
        toast.error('No se pudo limpiar el feed');
      }
    } catch {
      toast.error('Error de red al limpiar el feed');
    } finally {
      setIsClearing(false);
    }
  }, [fetchNotifications]);

  React.useEffect(() => {
    if (open) {
      // Microtask: difiere el setIsLoading(true) síncrono del arranque de la
      // petición fuera del cuerpo del effect (evita el render en cascada)
      queueMicrotask(() => {
        void fetchNotifications();
      });
    }
  }, [open, fetchNotifications]);

  const getIcon = (type: string) => {
    switch (type) {
      case 'BREEDING_EGG':
      case 'BREEDING_HATCH':
        return <Egg className="h-5 w-5 text-amber-500" />;
      case 'BREEDING_BAND':
      case 'BREEDING_COMPLETE':
        return <Heart className="h-5 w-5 text-pink-500" />;
      case 'TREATMENT_START':
      case 'TREATMENT_DAILY':
      case 'TREATMENT_END':
        return <Syringe className="h-5 w-5 text-emerald-500" />;
      case 'TREATMENT_MISSED':
        return <AlertCircle className="h-5 w-5 text-destructive" />;
      default:
        return <Info className="h-5 w-5 text-primary" />;
    }
  };

  const formatDate = (dateStr: string) => {
    const date = new Date(dateStr);
    return new Intl.RelativeTimeFormat('es', { numeric: 'auto' }).format(
      Math.ceil((date.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)),
      'day'
    );
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      {/* v4.24.0 (bug del dueño, versión web): el panel se desbordaba hacia
          abajo y los botones (Cerrar/Limpiar) quedaban fuera de la pantalla.
          Causa: el ScrollArea exigía min-h de 400px y los ítems flex no
          pueden encoger por debajo de su contenido — en pantallas bajas el
          pie quedaba empujado fuera del tope de 90vh. Ahora la cabecera y
          el pie son shrink-0 (fijos), la lista es la que hace scroll
          (min-h-0) y el contenedor recorta el desborde. */}
      <DrawerContent className="bottomsheet-safe max-h-[90vh] overflow-hidden bg-background/95 backdrop-blur-3xl border-t-white/10 rounded-t-[3rem]">
        <DrawerHeader className="px-8 pb-6 pt-10 shrink-0">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="p-3 rounded-2xl bg-primary/10 shadow-inner">
                <Bell className="h-6 w-6 text-primary" />
              </div>
              <div>
                <DrawerTitle className="text-2xl font-black uppercase tracking-tighter leading-none italic">Centro <span className="text-primary italic">Noticias</span></DrawerTitle>
                <DrawerDescription className="text-[10px] font-black uppercase tracking-[0.2em] opacity-40 mt-1.5">Intelligence Feed</DrawerDescription>
              </div>
            </div>
            {/* v4.3.1 (auditoría): el engranaje abre la Configuración
                (antes era decorativo, sin handler) */}
            <Button
              variant="ghost"
              size="icon"
              className="size-12 rounded-2xl bg-muted/30 hover:bg-muted/50 transition-colors"
              onClick={() => {
                onOpenChange(false);
                navigate('configuracion');
              }}
            >
              <Settings className="h-5 w-5 opacity-40" />
            </Button>
          </div>
        </DrawerHeader>
 
        {/* La lista es la zona flexible que hace scroll interno:
            min-h-0 (no min-h fijo) — se ajusta al espacio que dejan
            cabecera y pie dentro del tope de 90vh */}
        <ScrollArea className="flex-1 min-h-0 px-5 py-4 no-scrollbar">
          {isLoading ? (
            <div className="space-y-4 px-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex gap-4 p-5 rounded-[2rem] border-none bg-muted/20 animate-pulse">
                  <Skeleton className="h-12 w-12 rounded-2xl shrink-0 bg-muted/50" />
                  <div className="space-y-3 flex-1 pt-1">
                    <Skeleton className="h-3 w-1/3 bg-muted/50" />
                    <Skeleton className="h-4 w-full bg-muted/50" />
                    <Skeleton className="h-2 w-1/4 bg-muted/50 text-[10px]" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-6">
              <div className="p-8 rounded-[2.5rem] bg-destructive/10 relative">
                <WifiOff className="h-14 w-14 text-destructive/50" />
              </div>
              <div className="space-y-2">
                <p className="font-black text-lg uppercase tracking-tight italic">Sin Conexión</p>
                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 max-w-[220px]">
                  No se pudieron cargar las notificaciones. Revisa tu conexión.
                </p>
              </div>
              <Button
                variant="outline"
                className="h-12 rounded-2xl font-black uppercase tracking-widest text-[10px] border-white/10 bg-muted/30 hover:bg-muted/50"
                onClick={fetchNotifications}
              >
                <RefreshCw className="size-4 mr-2" /> Reintentar
              </Button>
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-24 text-center space-y-6">
              <div className="p-8 rounded-[2.5rem] bg-muted/20 relative">
                <Bell className="h-14 w-14 text-muted-foreground/20" />
                <div className="absolute top-0 right-0 size-4 bg-muted animate-ping rounded-full opacity-20" />
              </div>
              <div className="space-y-2">
                <p className="font-black text-lg uppercase tracking-tight italic">Silencio Absoluto</p>
                <p className="text-[11px] font-bold text-muted-foreground uppercase tracking-widest opacity-40 max-w-[200px]">Sin alertas de inteligencia registradas.</p>
              </div>
            </div>
          ) : (
            <div className="space-y-4 px-3 pb-8">
              {notifications.map((notif) => (
                <motion.div
                  key={notif.id}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  // v4.3.1 (auditoría): actionUrl navega al detalle al hacer
                  // clic en la notificación (antes no se usaba)
                  onClick={() => {
                    if (notif.actionUrl) {
                      onOpenChange(false);
                      openActionUrl(notif.actionUrl);
                    }
                  }}
                  className={`flex gap-5 p-6 rounded-[2.5rem] bg-card/40 border border-white/5 hover:bg-primary/5 transition-all relative group overflow-hidden ${notif.actionUrl ? 'cursor-pointer' : ''}`}
                >
                  <div className={cn(
                    "size-14 rounded-[1.5rem] flex items-center justify-center shrink-0 shadow-inner",
                    "bg-background/50 border border-white/5"
                  )}>
                    {getIcon(notif.type)}
                  </div>
                  <div className="flex-1 min-w-0 flex flex-col justify-center">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <Badge variant="secondary" className="bg-primary/10 text-primary border-none text-[8px] font-black uppercase px-2 py-0.5 tracking-widest">
                      {/* v4.3.1 (auditoría): /g — reemplaza TODOS los guiones
                          bajos (TREATMENT_START → "TREATMENT START") */}
                        {notif.type.replace(/_/g, ' ')}
                      </Badge>
                      <span className="text-[9px] text-muted-foreground font-black uppercase opacity-30">
                        {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <h4 className="font-black text-[15px] text-foreground tracking-tight leading-tight">
                      {notif.title}
                    </h4>
                    <p className="text-[11px] font-bold text-muted-foreground/70 leading-relaxed mt-1 italic">
                      {notif.body}
                    </p>
                    <div className="pt-3">
                      <p className="text-[9px] font-black uppercase tracking-widest text-primary/40">
                        {new Date(notif.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}
                      </p>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </ScrollArea>
 
        <DrawerFooter className="px-8 pt-6 pb-12 flex-row gap-4 bg-background/50 backdrop-blur-3xl border-t border-white/5 shrink-0">
          <Button variant="outline" className="flex-1 h-14 rounded-2xl font-black uppercase tracking-widest text-[10px] border-none bg-muted/30 hover:bg-muted" onClick={() => onOpenChange(false)}>
            Cerrar Panel
          </Button>
          <Button 
            className="flex-1 h-14 rounded-2xl font-black uppercase tracking-widest text-[10px] bg-primary text-white shadow-xl shadow-primary/20"
            onClick={handleClearFeed}
            disabled={isClearing || isLoading}
          >
            {isClearing ? 'Limpiando...' : 'Limpiar Feed'}
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
