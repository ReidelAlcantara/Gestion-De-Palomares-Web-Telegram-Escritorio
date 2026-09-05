// ============================================
// ADMIN SCREEN - PalomaGest
// Pantalla oculta solo para el administrador
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { ShieldCheck, Users, Bird, RefreshCw, Activity, ArrowLeft, HeartPulse, CreditCard, Box, Target } from 'lucide-react';
import { useAppStore } from '@/store/app-store';
import { Button } from '@/components/ui/button';
import { apiFetch } from '@/lib/api';
import { offlineQueue } from '@/lib/offline-queue';
import { toast } from 'sonner';

interface AdminStats {
  totalUsers: number;
  totalPremiumUsers: number;
  totalPigeons: number;
  totalBreedings: number;
  totalTreatments: number;
  totalCaptures: number;
  totalTransactions: number;
}

export function AdminScreen() {
  const navigate = useAppStore(s => s.navigate);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [loading, setLoading] = useState(true);

  const fetchStats = async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/admin/stats');
      if (res.ok) {
        const data = await res.json();
        setStats(data.stats);
      } else {
        toast.error('Acceso denegado o error del servidor');
        // Si hay error (ej. no es admin), lo mandamos de vuelta
        navigate('configuracion');
      }
    } catch {
      toast.error('Error de red');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    // Microtask: difiere el setLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void fetchStats();
    });
  }, []);

  // ============================================
  // Utilidades reales (antes eran botones falsos
  // que solo mostraban un toast sin hacer nada)
  // ============================================

  // Purga las cachés del navegador (Service Worker caches)
  // y recarga las estadísticas desde el servidor
  const handlePurgeCache = async () => {
    try {
      let deleted = 0;
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map(async (k) => {
          const ok = await caches.delete(k);
          if (ok) deleted++;
        }));
      }
      await fetchStats();
      toast.success(`Caché purgada (${deleted} almacenes eliminados). Datos recargados.`);
    } catch {
      toast.error('No se pudo purgar la caché');
    }
  };

  // Procesa la cola offline pendiente y sincroniza notificaciones
  const handleForceSync = async () => {
    try {
      const result = await offlineQueue.processQueue();
      const res = await apiFetch('/api/notifications?limit=20');
      let unread = 0;
      if (res.ok) {
        const notifications = await res.json();
        unread = Array.isArray(notifications)
          ? notifications.filter((n: { status: string }) => n.status !== 'SENT').length
          : 0;
      }
      toast.success(`Sync completado: ${result.success} operaciones sincronizadas (${result.failed} pendientes), ${unread} notificaciones activas.`);
    } catch {
      toast.error('No se pudo forzar la sincronización');
    }
  };

  const statCards = [
    { label: 'Usuarios Totales', value: stats?.totalUsers || 0, icon: Users, color: 'text-blue-500', bg: 'bg-blue-500/10' },
    { label: 'Usuarios Premium', value: stats?.totalPremiumUsers || 0, icon: ShieldCheck, color: 'text-amber-500', bg: 'bg-amber-500/10' },
    { label: 'Palomas', value: stats?.totalPigeons || 0, icon: Bird, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
    { label: 'Reproducciones', value: stats?.totalBreedings || 0, icon: HeartPulse, color: 'text-pink-500', bg: 'bg-pink-500/10' },
    { label: 'Tratamientos', value: stats?.totalTreatments || 0, icon: Activity, color: 'text-rose-500', bg: 'bg-rose-500/10' },
    { label: 'Capturas', value: stats?.totalCaptures || 0, icon: Target, color: 'text-purple-500', bg: 'bg-purple-500/10' },
    { label: 'Transacciones', value: stats?.totalTransactions || 0, icon: CreditCard, color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
  ];

  return (
    <div className="min-h-screen relative pb-32">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Header Admin */}
      <div className="relative px-5 pt-8 pb-12 overflow-hidden">
        <div className="absolute top-0 right-0 size-64 bg-destructive/5 rounded-full blur-3xl -mr-32 -mt-32" />
        <div className="relative z-10 flex items-center justify-between mb-8">
           <div className="flex items-center gap-3">
              <Button variant="ghost" size="icon" onClick={() => navigate('configuracion')} className="size-10 rounded-xl bg-background/50 backdrop-blur-md border border-white/5">
                <ArrowLeft className="size-5" />
              </Button>
              <div className="size-12 rounded-2xl bg-destructive flex items-center justify-center shadow-lg shadow-destructive/20">
                 <ShieldCheck className="size-6 text-white" />
              </div>
              <div>
                 <h1 className="text-2xl font-black tracking-tighter uppercase text-destructive">Super Admin</h1>
                 <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Solo acceso autorizado</p>
              </div>
           </div>
           <Button variant="outline" size="icon" onClick={fetchStats} disabled={loading} className="rounded-xl">
             <RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} />
           </Button>
        </div>
      </div>

      {/* Contenido */}
      <div className="px-5 space-y-4">
        <h2 className="text-[10px] font-black uppercase tracking-widest opacity-50 ml-2 mb-2">Estadísticas Globales de la App</h2>
        
        <div className="grid grid-cols-2 gap-3">
          {statCards.map((card, i) => (
            <motion.div 
              key={card.label}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className={`glass-card p-4 rounded-3xl border border-white/5 flex flex-col justify-between h-28 ${i === 0 ? 'col-span-2 h-32 bg-primary/5 border-primary/20' : ''}`}
            >
              <div className="flex items-center gap-2">
                 <div className={`size-8 rounded-lg ${card.bg} flex items-center justify-center ${card.color}`}>
                   <card.icon className="size-4" />
                 </div>
                 <span className="text-[10px] font-black uppercase tracking-tight opacity-70 leading-tight">{card.label}</span>
              </div>
              <div className="text-3xl font-black tracking-tighter">{loading ? '...' : card.value}</div>
            </motion.div>
          ))}
        </div>

        <div className="glass-card p-6 rounded-3xl mt-6 border-white/5">
          <div className="flex items-center gap-3 mb-4">
            <Box className="size-5 text-muted-foreground" />
            <h3 className="text-xs font-black uppercase tracking-widest">Utilidades Rápidas</h3>
          </div>
          <p className="text-[10px] font-bold text-muted-foreground opacity-70 mb-4">Herramientas administrativas directas.</p>
          
          <div className="space-y-3">
            <Button variant="outline" className="w-full h-12 rounded-2xl justify-start px-4 text-xs font-bold" onClick={handlePurgeCache}>
              Purgar Caché de Sistema
            </Button>
            <Button variant="outline" className="w-full h-12 rounded-2xl justify-start px-4 text-xs font-bold" onClick={handleForceSync}>
              Forzar Sync de Notificaciones
            </Button>
          </div>
        </div>

      </div>
    </div>
  );
}
