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
  Info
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

  const fetchNotifications = React.useCallback(async () => {
    setIsLoading(true);
    try {
      const res = await apiFetch('/api/notifications?limit=20');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data);
      }
    } catch (error) {
      console.error('Error fetching notifications:', error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    if (open) {
      fetchNotifications();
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
      <DrawerContent className="max-h-[90vh]">
        <DrawerHeader className="px-6 border-b pb-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="p-2 rounded-xl bg-primary/10">
                <Bell className="h-5 w-5 text-primary" />
              </div>
              <div>
                <DrawerTitle className="text-xl">Notificaciones</DrawerTitle>
                <DrawerDescription>Mantente al día con tu palomar</DrawerDescription>
              </div>
            </div>
            <Button variant="ghost" size="icon" className="rounded-xl">
              <Settings className="h-5 w-5" />
            </Button>
          </div>
        </DrawerHeader>

        <ScrollArea className="flex-1 px-4 py-4 min-h-[400px]">
          {isLoading ? (
            <div className="space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex gap-4 p-4 rounded-2xl border bg-card/50">
                  <Skeleton className="h-10 w-10 rounded-xl shrink-0" />
                  <div className="space-y-2 flex-1">
                    <Skeleton className="h-4 w-1/3" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-1/4" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
              <div className="p-6 rounded-full bg-muted/30">
                <Bell className="h-12 w-12 text-muted-foreground/30" />
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-lg">No hay notificaciones</p>
                <p className="text-sm text-muted-foreground">Te avisaremos cuando ocurra algo importante.</p>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {notifications.map((notif) => (
                <motion.div
                  key={notif.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex gap-4 p-4 rounded-2xl border bg-card hover:bg-accent/5 transition-colors relative group"
                >
                  <div className={cn(
                    "h-10 w-10 rounded-xl flex items-center justify-center shrink-0",
                    "bg-muted/50"
                  )}>
                    {getIcon(notif.type)}
                  </div>
                  <div className="flex-1 min-w-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-bold text-sm truncate uppercase tracking-wider text-muted-foreground/80">
                        {notif.type.replace('_', ' ')}
                      </p>
                      <span className="text-[10px] text-muted-foreground font-medium">
                        {new Date(notif.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <h4 className="font-semibold text-base text-foreground leading-tight">
                      {notif.title}
                    </h4>
                    <p className="text-sm text-muted-foreground leading-normal">
                      {notif.body}
                    </p>
                    <div className="pt-1">
                      <p className="text-[11px] font-medium text-primary/70">
                        {new Date(notif.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                      </p>
                    </div>
                  </div>
                </motion.div>
              ))}
            </div>
          )}
        </ScrollArea>

        <DrawerFooter className="px-6 pt-2 pb-8 flex-row gap-3 border-t">
          <Button variant="outline" className="flex-1 h-12 rounded-xl font-semibold" onClick={() => onOpenChange(false)}>
            Cerrar
          </Button>
          <Button className="flex-1 h-12 rounded-xl font-semibold bg-primary text-primary-foreground shadow-lg shadow-primary/20">
            Marcar todo leido
          </Button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
