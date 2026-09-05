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
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender, getRoleColor, getSexLabel } from '@/lib/age-calculator';
import { apiFetch } from '@/lib/api';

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

export function CaptureDetailScreen() {
  const goBack = useAppStore((s) => s.goBack);
  const selectedPigeonId = useAppStore((s) => s.selectedPigeonId);

  const [loading, setLoading] = useState(true);
  const [pigeon, setPigeon] = useState<PigeonData | null>(null);
  const [captures, setCaptures] = useState<CaptureItem[]>([]);
  const [stats, setStats] = useState<CaptureStats | null>(null);

  useEffect(() => {
    if (!selectedPigeonId) {
      // Microtask: difiere el setLoading síncrono fuera del effect
      queueMicrotask(() => setLoading(false));
      return;
    }
    async function fetchData() {
      setLoading(true);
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
        }
      } catch (error) {
        console.error('Error al cargar capturas:', error);
      } finally {
        setLoading(false);
      }
    }
    // Microtask: difiere el setLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void fetchData();
    });
  }, [selectedPigeonId]);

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
                            <div className="text-right">
                               <p className="text-[11px] font-black text-foreground/80">{new Date(capture.captureDate).toLocaleDateString('es-ES', { day: '2-digit', month: 'short' })}</p>
                               <p className="text-[8px] font-bold text-muted-foreground uppercase opacity-50">{capture.captureTime || '--:--'}</p>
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
    </motion.div>
  );
}
