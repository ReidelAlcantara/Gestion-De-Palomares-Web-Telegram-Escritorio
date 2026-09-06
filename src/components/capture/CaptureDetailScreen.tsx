// ============================================
// PANTALLA DE DETALLE DE CAPTURAS - PalomaGest
// Análisis de rendimiento cinegético "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Bird,
  Calendar,
  Clock,
  CloudSun,
  Tag,
  Palette,
  FileText,
  Target,
  TrendingUp,
  ChevronRight,
  Sparkles,
  Search,
  Activity,
  History,
  ShieldCheck,
  Trophy,
  Edit3,
  Trash2,
  Loader2,
  AlertTriangle,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender, getRoleColor, getSexLabel } from '@/lib/age-calculator';
import { apiFetch } from '@/lib/api';
import { toast } from 'sonner';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';
import type { SyncRow } from '@/lib/sync/types';

// ============================================
// Interfaces e Identidad
// ============================================
interface CaptureStats {
  total: number;
  thisMonth: number;
  thisYear: number;
  lastCaptureDate: string | null;
  monthlyCounts: { month: string; count: number }[];
}

interface CaptureItem {
  id: string;
  capturedName: string;
  ringNumber: string | null;
  capturedColor: string;
  capturedSex: string;
  capturedBreed: string | null;
  captureDate: string;
  captureTime: string | null;
  weatherConditions: string | null;
  observations: string | null;
}

interface PigeonData {
  id: string;
  name: string;
  color: string;
  role: string;
  sex: string;
  photo: string | null;
  status: string;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, scale: 0.95, y: 15 },
  visible: { opacity: 1, scale: 1, y: 0 },
};

// ============================================
// Adaptadores del espejo local (sync offline v3.10.0)
// ============================================
// Fila cruda del espejo → CaptureItem (mismos campos que devuelve
// /api/captures/by-pigeon)
function toCaptureItem(c: SyncRow): CaptureItem {
  return {
    id: String(c.id),
    capturedName: String(c.capturedName ?? ''),
    ringNumber: (c.ringNumber as string | null) ?? null,
    capturedColor: String(c.capturedColor ?? ''),
    capturedSex: String(c.capturedSex ?? 'UNDEFINED'),
    capturedBreed: (c.capturedBreed as string | null) ?? null,
    captureDate: String(c.captureDate ?? ''),
    captureTime: (c.captureTime as string | null) ?? null,
    weatherConditions: (c.weatherConditions as string | null) ?? null,
    observations: (c.observations as string | null) ?? null,
  };
}

// Estadísticas idénticas a las del servidor, computadas en local
// (offline OK): total, mes, año, último éxito y 12 meses de progreso
function computeStats(items: CaptureItem[]): CaptureStats {
  const now = new Date();
  const thisMonth = items.filter((c) => {
    const d = new Date(c.captureDate);
    return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
  }).length;
  const thisYear = items.filter((c) => new Date(c.captureDate).getFullYear() === now.getFullYear()).length;
  const lastCaptureDate = items.length > 0
    ? items.map((c) => c.captureDate).sort().at(-1) ?? null
    : null;

  // Progreso mensual: últimos 12 meses con al menos una captura
  // (mismo formato que el endpoint: { month: 'nombre año', count })
  const byMonth = new Map<string, number>();
  for (const c of items) {
    const d = new Date(c.captureDate);
    const key = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, '0')}`;
    byMonth.set(key, (byMonth.get(key) ?? 0) + 1);
  }
  const monthNames = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
  const monthlyCounts = Array.from(byMonth.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-12)
    .map(([key, count]) => {
      const [y, m] = key.split('-');
      return { month: `${monthNames[Number(m)]} ${y}`, count };
    });

  return { total: items.length, thisMonth, thisYear, lastCaptureDate, monthlyCounts };
}

export function CaptureDetailScreen() {
  const goBack = useAppStore((s) => s.goBack);
  const selectedPigeonId = useAppStore((s) => s.selectedPigeonId);
  const setSelectedCaptureId = useAppStore((s) => s.setSelectedCaptureId);
  const navigate = useAppStore((s) => s.navigate);

  const [loading, setLoading] = useState(true);
  const [pigeon, setPigeon] = useState<PigeonData | null>(null);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [stats, setStats] = useState<CaptureStats | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Carga de datos (sync offline v3.10.0: cache-first)
  // 1. Espejo local al instante (offline incluido): capturas del palomo
  //    + datos de la paloma + estadísticas computadas en local
  // 2. Refresco online best-effort (mantenido para datos frescos)
  useEffect(() => {
    if (!selectedPigeonId) {
      queueMicrotask(() => setLoading(false));
      return;
    }

    async function loadFromMirror() {
      try {
        const [captureRows, pigeonRows] = await Promise.all([
          getCachedRows('captures'),
          getCachedRows('pigeons'),
        ]);
        const pigeonRow = pigeonRows.find((p) => String(p.id) === String(selectedPigeonId));
        if (!pigeonRow) return; // espejo sin la paloma: esperar al refresco online

        const mine = captureRows
          .filter((c) => String(c.capturerPigeonId) === String(selectedPigeonId))
          .sort((a, b) => String(b.captureDate).localeCompare(String(a.captureDate)));

        const pigeonData: PigeonData = {
          id: String(pigeonRow.id),
          name: String(pigeonRow.name ?? ''),
          color: String(pigeonRow.color ?? ''),
          role: String(pigeonRow.role ?? 'UNDEFINED'),
          sex: String(pigeonRow.sex ?? 'UNDEFINED'),
          photo: (pigeonRow.photo as string | null) ?? null,
          status: String(pigeonRow.status ?? 'ACTIVE'),
        };
        const items = mine.map(toCaptureItem);

        setPigeon(pigeonData);
        setCaptures(items);
        setStats(computeStats(items));
        setLoading(false); // espejo en pantalla sin esperar la red
      } catch { /* espejo no disponible */ }
    }

    async function fetchData() {
      setLoading(true);
      loadFromMirror();
      try {
        // apiFetch (no fetch crudo): en la APK añade el JWT de sesión y
        // resuelve la URL absoluta del backend en Vercel. Con fetch relativo
        // la petición iba al origen local de Capacitor → "Registro no encontrado".
        const res = await apiFetch(`/api/captures/by-pigeon?pigeonId=${selectedPigeonId}`);
        if (res.ok) {
          const data = await res.json();
          setPigeon(data.pigeon);
          setCaptures(data.captures);
          setStats(data.stats);
          // Mantener el espejo fresco para la próxima lectura offline
          // (mismo patrón que CapturasScreen: upsert por id, el próximo
          // pull delta siempre deja la verdad del servidor)
          if (Array.isArray(data.captures)) {
            void cacheRows('captures', data.captures).catch(() => {/* merge: fila ya existe */});
          }
        }
      } catch (error) {
        // Sin red: el espejo local (si se cargó arriba) queda en pantalla
        console.error('Error al cargar capturas:', error);
      } finally {
        setLoading(false);
      }
    }
    queueMicrotask(() => {
      void fetchData();
    });
  }, [selectedPigeonId]);

  // Editar captura: navega al formulario (cache-first, offline OK)
  const handleEdit = (capture: CaptureItem) => {
    setSelectedCaptureId(capture.id);
    navigate('capturas-edit');
  };

  // Eliminar captura (soft delete offline): syncMutate → outbox FIFO si
  // no hay red; el servidor aplica el borrado lógico y propaga la tumba
  // al resto de dispositivos en el próximo pull delta
  const handleDelete = async (capture: CaptureItem) => {
    setConfirmDeleteId(null);
    setDeletingId(capture.id);
    try {
      const result = await syncMutate('captures', 'delete', { id: capture.id });
      if (result.ok) {
        toast.success(
          result.queued
            ? 'Captura eliminada offline — se sincronizará al reconectar'
            : 'Captura eliminada'
        );
        // Reflejar la eliminación en el estado local hasta el próximo sync
        const remaining = captures.filter((c) => c.id !== capture.id);
        setCaptures(remaining);
        setStats(computeStats(remaining));
      } else {
        toast.error(result.error || 'Error al eliminar');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setDeletingId(null);
    }
  };

  const maxCount = stats ? Math.max(...stats.monthlyCounts.map((m) => m.count), 1) : 1;

  if (loading) return (
    <div className="fixed inset-0 bg-background px-6 pt-24 space-y-8 overflow-hidden no-scrollbar">
       <Skeleton className="h-48 w-full rounded-[2.5rem] bg-white/5" />
       <div className="grid grid-cols-3 gap-4">
          <Skeleton className="h-28 rounded-3xl bg-white/5" />
          <Skeleton className="h-28 rounded-3xl bg-white/5" />
          <Skeleton className="h-28 rounded-3xl bg-white/5" />
       </div>
       <div className="space-y-4">
          <Skeleton className="h-24 w-full rounded-3xl bg-white/5" />
          <Skeleton className="h-24 w-full rounded-3xl bg-white/5" />
       </div>
    </div>
  );

  if (!pigeon || !stats) return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-6">
       <div className="text-center space-y-4">
          <div className="size-20 rounded-3xl bg-neutral-900 border border-white/5 flex items-center justify-center mx-auto opacity-30">
             <Bird className="size-10" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Registro no encontrado</p>
          <Button variant="outline" onClick={goBack} className="rounded-full h-10 px-6 border-white/10 text-[10px] font-black uppercase tracking-widest">Regresar</Button>
       </div>
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative bg-background pb-32 overflow-x-hidden no-scrollbar"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
       {/* Background Visuals */}
       <div className="fixed inset-0 pointer-events-none opacity-40">
          <div className="absolute top-0 right-0 size-[500px] bg-cyan-600/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[500px] bg-teal-600/10 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Floating Navigation */}
       <div className="sticky top-0 z-50 px-6 pt-10 pb-4 bg-background/80 backdrop-blur-3xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={goBack}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10 shadow-xl"
                >
                   <ArrowLeft className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Historial de Éxitos</h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Cinegética / Capturas</p>
                      <Sparkles className="size-2.5 text-cyan-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="flex -space-x-1">
                <div className="size-2 rounded-full bg-cyan-500 shadow-[0_0_8px_rgba(6,182,212,0.6)]" />
                <div className="size-2 rounded-full bg-cyan-500/30" />
                <div className="size-2 rounded-full bg-cyan-500/10" />
             </div>
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-6 py-6 space-y-8 relative z-10"
       >
          {/* Hero Profile Card */}
          <motion.div variants={itemVariants} className="glass-card rounded-[2.5rem] p-6 shadow-2xl relative overflow-hidden group border border-white/5">
             <div className="absolute top-0 right-0 size-48 bg-cyan-500/10 rounded-full blur-[80px] -mr-24 -mt-24 group-hover:bg-cyan-500/20 transition-all duration-700" />
             
             <div className="flex items-center gap-6 relative">
                <div className="relative">
                   <div className="size-24 rounded-[2rem] bg-gradient-to-br from-cyan-600/20 to-teal-900/40 border-2 border-cyan-500/30 flex items-center justify-center p-1 shadow-2xl">
                      {pigeon.photo ? (
                         <img src={pigeon.photo} alt={pigeon.name} className="size-full rounded-[1.8rem] object-cover" />
                      ) : (
                         <div className="size-full rounded-[1.8rem] bg-neutral-900 flex items-center justify-center">
                            <Bird className="size-8 text-cyan-500/50" />
                         </div>
                      )}
                   </div>
                   <div className="absolute -bottom-2 -right-2 bg-cyan-500 text-white px-2 py-0.5 rounded-lg text-[9px] font-black uppercase tracking-widest shadow-lg border-2 border-background">
                      VIP
                   </div>
                </div>

                <div className="flex-1 min-w-0">
                   <h2 className="text-2xl font-black uppercase tracking-tighter truncate leading-none mb-2">{pigeon.name}</h2>
                   <div className="flex flex-wrap gap-2">
                      <Badge className={`text-[8px] font-black uppercase border-0 ${getRoleColor(pigeon.role)} h-5 px-2`}>
                         {conditionRoleGender(pigeon.role, pigeon.sex)}
                      </Badge>
                      <Badge variant="outline" className="text-[8px] font-black uppercase border-cyan-500/20 text-cyan-500 h-5 px-2">
                         {pigeon.color}
                      </Badge>
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Stats Grid Refined */}
          <div className="grid grid-cols-3 gap-4">
             {[
               { icon: Target, label: 'Total', value: stats.total, color: 'text-cyan-500', bg: 'bg-cyan-500/10' },
               { icon: TrendingUp, label: 'Mes', value: stats.thisMonth, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
               { icon: Calendar, label: 'Año', value: stats.thisYear, color: 'text-primary', bg: 'bg-primary/10' },
             ].map((s, i) => (
                <motion.div key={i} variants={itemVariants} className="glass-card rounded-[2rem] p-4 text-center border border-white/5 relative group hover:border-white/10 transition-colors">
                   <div className={`size-8 ${s.bg} rounded-xl flex items-center justify-center mx-auto mb-3 group-hover:scale-110 transition-transform`}>
                      <s.icon className={`size-4 ${s.color}`} />
                   </div>
                   <p className="text-xl font-black text-foreground drop-shadow-sm leading-none mb-1">{s.value}</p>
                   <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-60">{s.label}</p>
                </motion.div>
             ))}
          </div>

          {/* Chart Section - Progreso Mensual */}
          {stats.monthlyCounts.length > 0 && (
             <motion.div variants={itemVariants} className="glass-card-premium rounded-[2rem] p-5 shadow-xl border border-cyan-500/10">
                <div className="flex items-center justify-between mb-4">
                   <div className="flex items-center gap-2">
                      <Activity className="size-4 text-cyan-500" />
                      <h3 className="text-[11px] font-black uppercase tracking-widest text-foreground/80">Progreso Mensual</h3>
                   </div>
                   <Badge className="bg-cyan-500/10 text-cyan-500 border-none text-[8px] font-black h-4 px-1.5">
                      {stats.monthlyCounts.reduce((sum, m) => sum + m.count, 0)} total
                   </Badge>
                </div>

                <div className="flex items-end justify-between gap-2 h-40 px-1">
                   {stats.monthlyCounts.map((m, i) => {
                      const barHeight = Math.max(8, (m.count / maxCount) * 100);
                      return (
                         <div key={i} className="flex-1 flex flex-col items-center gap-1.5 group">
                            {/* Número de capturas (siempre visible, crece en hover) */}
                            <div className="text-center mb-0.5 transition-all duration-300">
                               <span className="text-xs font-black text-cyan-400 group-hover:text-cyan-300 group-hover:scale-125 transition-all">
                                  {m.count}
                               </span>
                            </div>
                            {/* Barra */}
                            <motion.div
                               initial={{ height: 0 }}
                               animate={{ height: `${barHeight}%` }}
                               transition={{ delay: 0.3 + i * 0.08, duration: 0.6, ease: "easeOut" }}
                               className="w-full max-w-[24px] rounded-t-lg bg-gradient-to-t from-cyan-600/30 via-cyan-500 to-teal-400 group-hover:max-w-[32px] transition-all duration-300 relative"
                               style={{ minHeight: '8px', boxShadow: '0 0 8px -2px oklch(0.78 0.18 200 / 0.4)' }}
                            >
                               {/* Glow superior */}
                               <div className="absolute top-0 left-0 right-0 h-1 rounded-t-lg bg-cyan-300 group-hover:bg-white transition-colors" />
                            </motion.div>
                            {/* Mes */}
                            <div className="flex flex-col items-center pt-1">
                               <span className="text-[9px] font-black text-muted-foreground uppercase group-hover:text-cyan-400 transition-colors">
                                  {m.month.split(' ')[0].substring(0, 3)}
                               </span>
                               {m.month.split(' ')[1] && (
                                  <span className="text-[7px] font-bold text-muted-foreground/50">
                                     {m.month.split(' ')[1].substring(2, 4)}
                                  </span>
                               )}
                            </div>
                         </div>
                      );
                   })}
                </div>

                {/* Info puntos */}
                <div className="mt-4 pt-3 border-t border-border/20 flex items-center justify-between">
                   <div className="flex items-center gap-1.5">
                      <Trophy className="size-3 text-amber-500" />
                      <span className="text-[9px] font-bold text-amber-500 uppercase tracking-widest">100 pts por captura</span>
                   </div>
                   <span className="text-[9px] font-black text-foreground">
                      {stats.monthlyCounts.reduce((sum, m) => sum + m.count, 0) * 100} pts totales
                   </span>
                </div>
             </motion.div>
          )}

          {/* Timeline Section */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                   <History className="size-4 text-primary" />
                   <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Logros Históricos</h3>
                </div>
                <Badge variant="outline" className="text-[8px] font-black uppercase opacity-50 px-2 h-5">Total {captures.length}</Badge>
             </div>

             <div className="space-y-4">
                {captures.length === 0 ? (
                   <div className="glass-card rounded-[2.5rem] p-12 text-center border border-dashed border-white/5">
                      <Target className="size-12 text-muted-foreground/10 mx-auto mb-4" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-30">Aún sin éxitos registrados</p>
                   </div>
                ) : (
                   captures.map((capture, idx) => (
                      <motion.div
                        key={capture.id}
                        initial={{ opacity: 0, x: -20 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.5 + idx * 0.1 }}
                        className="glass-card rounded-[2rem] p-6 relative group overflow-hidden group hover:border-cyan-500/20 transition-all shadow-lg"
                      >
                         <div className="flex items-start justify-between relative z-10">
                            <div className="flex items-center gap-4">
                               <div className="size-12 rounded-2xl bg-cyan-500/5 border border-cyan-500/10 flex items-center justify-center group-hover:bg-cyan-500/10 transition-colors">
                                  <Target className="size-6 text-cyan-500/80" />
                               </div>
                               <div>
                                  <h4 className="text-sm font-black uppercase tracking-tight text-foreground/90 group-hover:text-cyan-400 transition-colors">{capture.capturedName}</h4>
                                  <div className="flex items-center gap-2 mt-0.5">
                                     <span className="text-[9px] font-bold text-muted-foreground uppercase opacity-60 flex items-center gap-1">
                                        <Palette className="size-2.5" /> {capture.capturedColor}
                                     </span>
                                     <span className="text-[9px] font-bold text-cyan-500/50 uppercase tracking-widest">•</span>
                                     <span className="text-[9px] font-bold text-muted-foreground uppercase opacity-60">
                                        {getSexLabel(capture.capturedSex)}
                                     </span>
                                  </div>
                               </div>
                            </div>
                            <div className="text-right space-y-2">
                               <div>
                                  <p className="text-[11px] font-black text-foreground/80">{new Date(capture.captureDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</p>
                                  <p className="text-[8px] font-bold text-muted-foreground uppercase opacity-50">{capture.captureTime || '--:--'}</p>
                               </div>
                               {/* Acciones (edit/delete offline) */}
                               <div className="flex justify-end gap-1.5">
                                  <motion.button
                                    whileTap={{ scale: 0.9 }}
                                    onClick={() => handleEdit(capture)}
                                    className="size-8 rounded-xl bg-background/60 border border-white/5 flex items-center justify-center hover:border-cyan-500/30 transition-colors"
                                    title="Editar captura"
                                  >
                                     <Edit3 className="size-3.5 text-cyan-500/80" />
                                  </motion.button>
                                  <motion.button
                                    whileTap={{ scale: 0.9 }}
                                    onClick={() => setConfirmDeleteId(capture.id)}
                                    disabled={deletingId === capture.id}
                                    className="size-8 rounded-xl bg-background/60 border border-white/5 flex items-center justify-center hover:border-red-500/30 transition-colors"
                                    title="Eliminar captura"
                                  >
                                     {deletingId === capture.id
                                       ? <Loader2 className="size-3.5 text-red-500/80 animate-spin" />
                                       : <Trash2 className="size-3.5 text-red-500/80" />}
                                  </motion.button>
                               </div>
                            </div>
                         </div>

                         {/* Extras Chips */}
                         {(capture.ringNumber || capture.weatherConditions) && (
                            <div className="flex flex-wrap gap-2 mt-4 pt-4 border-t border-white/5">
                               {capture.ringNumber && (
                                  <div className="bg-neutral-900 border border-white/5 px-2 py-1 rounded-lg flex items-center gap-1.5">
                                     <Tag className="size-2.5 text-muted-foreground" />
                                     <span className="text-[8px] font-black uppercase tracking-widest opacity-60">{capture.ringNumber}</span>
                                  </div>
                               )}
                               {capture.weatherConditions && (
                                  <div className="bg-neutral-900 border border-white/5 px-2 py-1 rounded-lg flex items-center gap-1.5">
                                     <CloudSun className="size-2.5 text-muted-foreground" />
                                     <span className="text-[8px] font-black uppercase tracking-widest opacity-60">{capture.weatherConditions}</span>
                                  </div>
                               )}
                            </div>
                         )}

                         {/* Observations */}
                         {capture.observations && (
                            <p className="mt-4 text-[10px] leading-relaxed text-muted-foreground italic border-l-2 border-cyan-500/20 pl-3">
                               "{capture.observations}"
                            </p>
                         )}
                      </motion.div>
                   ))
                )}
             </div>
          </motion.div>
       </motion.div>

       {/* Diálogo de confirmación de borrado */}
       <AnimatePresence>
         {confirmDeleteId && (
           <motion.div
             initial={{ opacity: 0 }}
             animate={{ opacity: 1 }}
             exit={{ opacity: 0 }}
             className="fixed inset-0 z-[60] flex items-center justify-center bg-background/80 backdrop-blur-sm p-6"
             onClick={() => setConfirmDeleteId(null)}
           >
             <motion.div
               initial={{ scale: 0.9, opacity: 0 }}
               animate={{ scale: 1, opacity: 1 }}
               exit={{ scale: 0.9, opacity: 0 }}
               className="glass-card rounded-[2rem] p-6 w-full max-w-xs space-y-4"
               onClick={(e) => e.stopPropagation()}
             >
               <div className="flex items-center gap-3">
                 <div className="size-10 rounded-2xl bg-red-500/10 flex items-center justify-center shrink-0">
                   <AlertTriangle className="size-5 text-red-500" />
                 </div>
                 <div>
                   <p className="text-sm font-black uppercase tracking-tight">¿Eliminar captura?</p>
                   <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-widest">Esta acción no se puede deshacer</p>
                 </div>
               </div>
               <div className="flex gap-3">
                 <Button
                   variant="outline"
                   className="flex-1 h-12 rounded-2xl border-white/10 text-[10px] font-black uppercase tracking-widest"
                   onClick={() => setConfirmDeleteId(null)}
                 >
                   Cancelar
                 </Button>
                 <Button
                   className="flex-1 h-12 rounded-2xl bg-red-600 text-white text-[10px] font-black uppercase tracking-widest hover:bg-red-600/90"
                   onClick={() => {
                     const capture = captures.find((c) => c.id === confirmDeleteId);
                     if (capture) void handleDelete(capture);
                   }}
                 >
                   Eliminar
                 </Button>
               </div>
             </motion.div>
           </motion.div>
         )}
       </AnimatePresence>
    </motion.div>
  );
}
