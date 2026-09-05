// ============================================
// PANTALLA DE DETALLE DE REPRODUCCIÓN - PalomaGest
// Seguimiento de linaje con diseño "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Heart,
  Egg,
  Baby,
  CheckCircle2,
  XCircle,
  Calendar,
  Users,
  FileText,
  ChevronRight,
  AlertTriangle,
  Plus,
  Bird,
  Activity,
  Sparkles,
  ArrowRight,
  Clock,
  History,
  ShieldCheck,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import type { BreedingCardData } from './BreedingCard';
import { apiFetch } from '@/lib/api';
import { getCachedRow, getCachedRows, cacheRows, syncMutate } from '@/lib/sync/engine';
import { toBreedingData, breedingChicks, pigeonsByIdMap } from '@/lib/sync/adapters';
import { genId } from '@/lib/sync/types';

// ============================================
// Interfaz e Identidad Visual
// ============================================
interface BreedingDetail extends BreedingCardData {
  expectedHatchDate: string | null;
  failedReason: string | null;
  createdAt: string;
  chicks: {
    id: string;
    name: string;
    color: string;
    sex: string;
    role: string;
    birthDate: string | null;
    status: string;
    photo: string | null;
    age: { value: number; unit: string; label: string } | null;
  }[];
}

const TIMELINE_STEPS = [
  { key: 'CROSS_REGISTERED', label: 'Cruce', icon: Heart, gradient: 'from-blue-500 to-indigo-600', color: 'bg-blue-500', shadow: 'shadow-blue-500/20' },
  { key: 'EGGS_LAID', label: 'Huevos', icon: Egg, gradient: 'from-amber-400 to-orange-600', color: 'bg-amber-500', shadow: 'shadow-amber-500/20' },
  { key: 'INCUBATING', label: 'Incubación', icon: Calendar, gradient: 'from-purple-500 to-indigo-700', color: 'bg-purple-500', shadow: 'shadow-purple-500/20' },
  { key: 'CHICKS_BORN', label: 'Nacimiento', icon: Baby, gradient: 'from-green-500 to-emerald-700', color: 'bg-green-500', shadow: 'shadow-green-500/20' },
  { key: 'COMPLETED', label: 'Completada', icon: CheckCircle2, gradient: 'from-emerald-400 to-emerald-600', color: 'bg-emerald-500', shadow: 'shadow-emerald-500/20' },
];

const STATE_CONFIG: Record<string, { label: string; ring: string; text: string; bg: string }> = {
  CROSS_REGISTERED: { label: 'Cruce Activo', ring: 'ring-blue-500/50', text: 'text-blue-500', bg: 'bg-blue-500/10' },
  EGGS_LAID: { label: 'Con Huevos', ring: 'ring-amber-500/50', text: 'text-amber-500', bg: 'bg-amber-500/10' },
  INCUBATING: { label: 'Incubando', ring: 'ring-purple-500/50', text: 'text-purple-500', bg: 'bg-purple-500/10' },
  CHICKS_BORN: { label: 'Nacimiento', ring: 'ring-green-500/50', text: 'text-green-500', bg: 'bg-green-500/10' },
  COMPLETED: { label: 'Exitoso', ring: 'ring-emerald-500/50', text: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  FAILED: { label: 'Fallida', ring: 'ring-red-500/50', text: 'text-red-500', bg: 'bg-red-500/10' },
};

function getStepIndex(state: string) {
  if (state === 'COMPLETED') return TIMELINE_STEPS.length - 1;
  if (state === 'FAILED') return -1;
  return TIMELINE_STEPS.findIndex((s) => s.key === state);
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0 },
};

export function BreedingDetailScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedBreedingId = useAppStore((s) => s.selectedBreedingId);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const [breeding, setBreeding] = useState<BreedingDetail | null>(null);
  const [loading, setLoading] = useState(true);

  // Modales
  const [showChickDialog, setShowChickDialog] = useState(false);
  const [chickName, setChickName] = useState('');
  const [chickBirthDate, setChickBirthDate] = useState('');
  const [isSubmittingChick, setIsSubmittingChick] = useState(false);

  const [showFailDialog, setShowFailDialog] = useState(false);
  const [failReason, setFailReason] = useState('');
  const [isFailing, setIsFailing] = useState(false);

  const loadBreeding = useCallback(async () => {
    if (!selectedBreedingId) return;
    // 1. Espejo local al instante (offline incluido): pareja desde el espejo
    //    de palomas y pichones vía birthBreedingId
    let fromMirror = false;
    try {
      const row = await getCachedRow('breedings', selectedBreedingId);
      if (row) {
        fromMirror = true;
        const pigeonRows = await getCachedRows('pigeons');
        const byId = pigeonsByIdMap(pigeonRows);
        const chicks = breedingChicks(pigeonRows, selectedBreedingId);
        const data = toBreedingData(row, byId);
        setBreeding({
          ...data,
          chickCount: chicks.length,
          failedReason: (row.failedReason as string | null) ?? null,
          createdAt: String(row.createdAt ?? row.updatedAt ?? ''),
          chicks,
        });
      }
    } catch { /* espejo no disponible */ }

    // 2. Refresco online
    setLoading(true);
    try {
      const res = await apiFetch(`/api/breedings/${selectedBreedingId}`);
      if (res.ok) {
        const detail = await res.json();
        setBreeding(detail);
        void cacheRows('breedings', [detail]);
      } else if (!fromMirror) {
        toast.error('Sesión caducada o registro no encontrado');
        navigate('reproduccion');
      }
    } catch {
      // Sin red: el espejo local (si se cargó arriba) queda en pantalla
    } finally {
      setLoading(false);
    }
  }, [selectedBreedingId, navigate]);

  useEffect(() => {
    // Microtask: difiere el setLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void loadBreeding();
    });
  }, [loadBreeding]);

  const handleAdvanceState = async () => {
    if (!breeding) return;
    const steps = ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN', 'COMPLETED'];
    const currentIdx = steps.indexOf(breeding.state);
    if (currentIdx === -1 || currentIdx === steps.length - 1) return;

    const next = steps[currentIdx + 1];
    try {
      // Sync offline (v3.9.0): la máquina de estados se valida en el servidor
      const result = await syncMutate('breedings', 'update', {
        id: breeding.id,
        data: { state: next },
      });
      if (result.ok) {
        toast.success(
          result.queued
            ? 'Evolución guardada offline — se sincronizará al reconectar'
            : `Evolución: ${next.replace('_', ' ')}`
        );
        await loadBreeding();
      } else {
        toast.error(result.error || 'Error al actualizar fase');
      }
    } catch {
      toast.error('Fallo en la comunicación');
    }
  };

  const handleFail = async () => {
    if (!breeding) return;
    setIsFailing(true);
    try {
      // Sync offline (v3.9.0): marcar fallida = update de estado (paridad con
      // el DELETE REST, que es lógico: state FAILED + motivo)
      const result = await syncMutate('breedings', 'update', {
        id: breeding.id,
        data: { state: 'FAILED', failedReason: failReason.trim() || undefined },
      });
      if (result.ok) {
        toast.error(
          result.queued
            ? 'Marcada como fallida offline — se sincronizará al reconectar'
            : 'Reproducción marcada como fallida'
        );
        setShowFailDialog(false);
        await loadBreeding();
      } else {
        toast.error(result.error || 'Error al procesar baja');
      }
    } catch {
      toast.error('Error al procesar baja');
    } finally {
      setIsFailing(false);
    }
  };

  const handleRegisterChick = async () => {
    if (!breeding) return;
    if (breeding.chicks.length >= 3) {
      toast.error('Máximo 3 pichones por reproducción');
      return;
    }
    setIsSubmittingChick(true);
    try {
      // Sync offline (v3.9.0): 2 ops FIFO — el pichón es una paloma nueva
      // (role CHICK + birthBreedingId + padres biológicos) y después se
      // avanza el estado de la reproducción (paridad con register-chick)
      const chickId = genId();
      const birthDate = chickBirthDate
        ? new Date(chickBirthDate).toISOString()
        : new Date().toISOString();
      const name = chickName.trim() || `Pichón ${String(breeding.chicks.length + 1).padStart(2, '0')}`;

      const pigeonRes = await syncMutate('pigeons', 'create', {
        id: chickId,
        data: {
          name,
          color: 'Sin definir',
          sex: 'UNDEFINED',
          role: 'CHICK',
          birthDate,
          birthBreedingId: breeding.id,
          motherId: breeding.femaleId,
          fatherId: breeding.maleId,
        },
      });
      if (!pigeonRes.ok) {
        toast.error(pigeonRes.error || 'Error al registrar cría');
        return;
      }

      if (breeding.state !== 'CHICKS_BORN') {
        const stateRes = await syncMutate('breedings', 'update', {
          id: breeding.id,
          data: { state: 'CHICKS_BORN' },
        });
        if (!stateRes.ok) {
          // El pichón quedó registrado; el estado se ajusta al reintentar
          toast.error(stateRes.error || 'Pichón registrado, pero no se pudo avanzar la fase');
        }
      }

      toast.success(
        pigeonRes.queued
          ? 'Pichón guardado offline — se sincronizará al reconectar'
          : 'Pichón vinculado al linaje'
      );
      setShowChickDialog(false);
      setChickName('');
      setChickBirthDate('');
      await loadBreeding();
    } catch {
      toast.error('Error al registrar cría');
    } finally {
      setIsSubmittingChick(false);
    }
  };

  const goToPigeon = (id: string) => {
    setSelectedPigeonId(id);
    navigate('mi-palomar-profile');
  };

  if (loading) return (
    <div className="fixed inset-0 flex items-center justify-center bg-background">
       <div className="relative">
          <div className="size-16 rounded-full border-4 border-pink-500/10 border-t-pink-500 animate-spin" />
          <Heart className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-6 text-pink-500 animate-pulse" />
       </div>
    </div>
  );

  if (!breeding) return null;

  const currentStepIndex = getStepIndex(breeding.state);
  const isFailed = breeding.state === 'FAILED';
  const isCompleted = breeding.state === 'COMPLETED';
  const conf = STATE_CONFIG[breeding.state] || STATE_CONFIG.CROSS_REGISTERED;

  const formatDate = (d: string | null) => d ? new Date(d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : null;

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative bg-background pb-32 overflow-x-hidden"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
       {/* Hero Premium Header */}
       <div className="relative h-[45vh] w-full overflow-hidden">
          {/* Background con aurora synthwave */}
          <div className="absolute inset-0">
             <div className="absolute top-0 right-0 size-[500px] rounded-full blur-[120px] -mr-48 -mt-48"
               style={{ background: 'radial-gradient(circle, oklch(0.65 0.29 350 / 0.25), transparent 70%)' }}
             />
             <div className="absolute bottom-0 left-0 size-[500px] rounded-full blur-[120px] -ml-48 -mb-48 opacity-50"
               style={{ background: 'radial-gradient(circle, oklch(0.78 0.18 200 / 0.25), transparent 70%)' }}
             />
             <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-[400px] rounded-full blur-[100px] opacity-40"
               style={{ background: 'radial-gradient(circle, oklch(0.55 0.25 295 / 0.2), transparent 70%)' }}
             />
          </div>

          {/* Header UI */}
          <div className="absolute top-10 left-0 right-0 z-20 px-6 flex items-center justify-between">
             <motion.button 
               whileTap={{ scale: 0.9 }}
               onClick={() => navigate('reproduccion')}
               className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10"
             >
                <ArrowLeft className="size-5" />
             </motion.button>
             <div className={`px-4 py-1.5 rounded-full glass-card border border-white/5 flex items-center gap-2 ${conf.ring} ring-1 shadow-glow`}>
                <div className={`size-2 rounded-full ${conf.bg.replace('/10', '')} animate-pulse`} />
                <span className={`text-[10px] font-black uppercase tracking-widest ${conf.text}`}>{conf.label}</span>
             </div>
          </div>

          {/* Visual: The Pair */}
          <div className="absolute inset-0 flex items-center justify-center z-10 px-6 pt-12">
             <div className="flex items-center gap-4 relative">
                {/* Macho - cian neón */}
                <motion.div
                  initial={{ x: -50, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  onClick={() => goToPigeon(breeding.male.id)}
                  className="relative group cursor-pointer"
                >
                   <div className="size-32 rounded-[2.5rem] border-2 flex items-center justify-center p-1 shadow-2xl holo-border"
                     style={{
                       background: 'linear-gradient(135deg, oklch(0.78 0.18 200 / 0.25), oklch(0.13 0.025 280))',
                       borderColor: 'oklch(0.78 0.18 200 / 0.4)',
                       boxShadow: '0 0 30px -5px oklch(0.78 0.18 200 / 0.5)',
                     }}
                   >
                      <div className="size-full rounded-[2.2rem] overflow-hidden flex items-center justify-center" style={{ background: 'oklch(0.13 0.025 280)' }}>
                         <Users className="size-10" style={{ color: 'oklch(0.78 0.18 200 / 0.6)', filter: 'drop-shadow(0 0 4px oklch(0.78 0.18 200))' }} />
                      </div>
                   </div>
                   <div className="absolute -bottom-2 -left-2 size-8 rounded-xl flex items-center justify-center shadow-lg border-2 border-background"
                     style={{ background: 'oklch(0.78 0.18 200)', boxShadow: '0 0 12px oklch(0.78 0.18 200 / 0.6)' }}
                   >
                      <span className="text-[14px] font-black italic text-white">♂</span>
                   </div>
                   <div className="mt-4 text-center">
                      <p className="text-sm font-black uppercase tracking-tighter truncate w-32 text-foreground">{breeding.male.name}</p>
                      <p className="text-[9px] font-bold uppercase tracking-widest opacity-70 text-neon-cyan">Padre</p>
                   </div>
                </motion.div>

                {/* Love Connector */}
                <div className="relative">
                   <div className="size-12 rounded-full glass-card-premium border border-white/10 flex items-center justify-center shadow-2xl z-10 relative holo-border">
                      <Heart className="size-6 breathe" fill="currentColor" style={{ color: 'oklch(0.65 0.29 350)', filter: 'drop-shadow(0 0 6px oklch(0.65 0.29 350))' }} />
                   </div>
                   <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-px"
                     style={{ background: 'linear-gradient(90deg, transparent, oklch(0.65 0.29 350 / 0.4), oklch(0.78 0.18 200 / 0.4), transparent)' }}
                   />
                </div>

                {/* Hembra - magenta neón */}
                <motion.div
                  initial={{ x: 50, opacity: 0 }}
                  animate={{ x: 0, opacity: 1 }}
                  onClick={() => goToPigeon(breeding.female.id)}
                  className="relative group cursor-pointer"
                >
                   <div className="size-32 rounded-[2.5rem] border-2 flex items-center justify-center p-1 shadow-2xl holo-border"
                     style={{
                       background: 'linear-gradient(135deg, oklch(0.65 0.29 350 / 0.25), oklch(0.13 0.025 280))',
                       borderColor: 'oklch(0.65 0.29 350 / 0.4)',
                       boxShadow: '0 0 30px -5px oklch(0.65 0.29 350 / 0.5)',
                     }}
                   >
                      <div className="size-full rounded-[2.2rem] overflow-hidden flex items-center justify-center" style={{ background: 'oklch(0.13 0.025 280)' }}>
                         <Users className="size-10" style={{ color: 'oklch(0.65 0.29 350 / 0.6)', filter: 'drop-shadow(0 0 4px oklch(0.65 0.29 350))' }} />
                      </div>
                   </div>
                   <div className="absolute -bottom-2 -right-2 size-8 rounded-xl flex items-center justify-center shadow-lg border-2 border-background"
                     style={{ background: 'oklch(0.65 0.29 350)', boxShadow: '0 0 12px oklch(0.65 0.29 350 / 0.6)' }}
                   >
                      <span className="text-[14px] font-black italic text-white">♀</span>
                   </div>
                   <div className="mt-4 text-center">
                      <p className="text-sm font-black uppercase tracking-tighter truncate w-32 text-foreground">{breeding.female.name}</p>
                      <p className="text-[9px] font-bold uppercase tracking-widest opacity-70 text-neon-magenta">Madre</p>
                   </div>
                </motion.div>
             </div>
          </div>
       </div>

       {/* Content Sections */}
       <motion.div 
          variants={containerVariants}
          initial="hidden"
          animate="visible"
          className="px-6 -mt-6 relative z-30 space-y-6"
       >
          {/* Phase Tracker (Refined Timeline) */}
          <motion.div variants={itemVariants} className="glass-card rounded-[2.5rem] p-6 shadow-2xl">
             <div className="flex items-center justify-between mb-8">
                <div className="flex items-center gap-2">
                   <Activity className="size-4 text-primary" />
                   <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Fase de Evolución</h2>
                </div>
                {!isFailed && (
                   <div className="text-[10px] font-black text-primary uppercase italic">
                      {Math.round(((currentStepIndex + 1) / TIMELINE_STEPS.length) * 100)}% Completado
                   </div>
                )}
             </div>

             <div className="relative flex justify-between items-center px-2">
                {/* Connecting Line */}
                <div className="absolute top-5 left-0 right-0 h-0.5 bg-muted rounded-full overflow-hidden px-4">
                   <motion.div 
                     initial={{ width: 0 }}
                     animate={{ width: isFailed ? '0%' : `${(currentStepIndex / (TIMELINE_STEPS.length - 1)) * 100}%` }}
                     className="h-full bg-gradient-to-r from-blue-500 via-purple-500 to-emerald-500"
                   />
                </div>

                {TIMELINE_STEPS.map((step, idx) => {
                   const isReached = !isFailed && idx <= currentStepIndex;
                   const isCurrent = !isFailed && idx === currentStepIndex;
                   const Icon = step.icon;
                   return (
                      <div key={step.key} className="relative z-10 flex flex-col items-center">
                         <motion.div 
                           whileTap={{ scale: 0.9 }}
                           className={`
                              size-10 rounded-2xl flex items-center justify-center transition-all duration-500 border-2
                              ${isReached ? `bg-gradient-to-br ${step.gradient} border-white/20 shadow-lg ${step.shadow} text-white` : 'bg-background border-muted text-muted-foreground'}
                              ${isCurrent ? 'scale-125 ring-4 ring-background shadow-2xl' : ''}
                           `}
                         >
                            <Icon className={`size-5 ${isCurrent ? 'animate-pulse' : ''}`} />
                         </motion.div>
                         <span className={`text-[8px] font-black uppercase tracking-tighter mt-3 ${isReached ? 'text-foreground' : 'text-muted-foreground opacity-50'}`}>
                            {step.label}
                         </span>
                      </div>
                   );
                })}
             </div>
             
             {isFailed && (
                <div className="mt-8 p-4 bg-red-500/10 rounded-2xl border border-red-500/20 flex items-center gap-3">
                   <AlertTriangle className="size-5 text-red-500" />
                   <div>
                      <p className="text-[10px] font-black uppercase text-red-500 tracking-wider">Cruce Fallido</p>
                      <p className="text-[11px] text-red-400/80 italic">"{breeding.failedReason || 'Sin motivo especificado'}"</p>
                   </div>
                </div>
             )}
          </motion.div>

          {/* Stats & Dates Grid */}
          <div className="grid grid-cols-2 gap-4">
             <motion.div variants={itemVariants} className="glass-card rounded-3xl p-5 border border-white/5 relative overflow-hidden group">
                <div className="size-16 bg-amber-500/10 rounded-full blur-2xl absolute -top-8 -right-4 group-hover:bg-amber-500/20 transition-colors" />
                <div className="flex items-center gap-2 mb-3">
                   <Egg className="size-3 text-amber-500" />
                   <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Postura</span>
                </div>
                <div className="space-y-1">
                   <div className="flex items-center justify-between">
                      <span className="text-[8px] font-bold text-muted-foreground uppercase">1°</span>
                      <span className="text-xs font-black text-foreground">{formatDate(breeding.firstEggDate) || '—'}</span>
                   </div>
                   <div className="flex items-center justify-between">
                      <span className="text-[8px] font-bold text-muted-foreground uppercase">2°</span>
                      <span className="text-xs font-black text-foreground">{formatDate(breeding.secondEggDate) || '—'}</span>
                   </div>
                </div>
             </motion.div>

             <motion.div variants={itemVariants} className="glass-card rounded-3xl p-5 border border-white/5 relative overflow-hidden group">
                <div className="size-16 bg-purple-500/10 rounded-full blur-2xl absolute -top-8 -right-4 group-hover:bg-purple-500/20 transition-colors" />
                <div className="flex items-center gap-2 mb-3">
                   <Clock className="size-3 text-purple-500" />
                   <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Previsión</span>
                </div>
                <div className="space-y-0.5">
                   <p className="text-[8px] font-bold text-muted-foreground uppercase">Nacimiento Estimado</p>
                   <p className="text-xs font-black text-purple-500 italic tracking-tight">{formatDate(breeding.expectedHatchDate) || 'Sin huevo'}</p>
                </div>
             </motion.div>
          </div>

          {/* Nodrizas (If active) */}
          {breeding.useFosters && (breeding.fosterMale || breeding.fosterFemale) && (
             <motion.div variants={itemVariants} className="glass-card rounded-3xl p-5 border border-white/5 overflow-hidden">
                <div className="flex items-center justify-between mb-4">
                   <div className="flex items-center gap-2">
                      <Users className="size-4 text-violet-500" />
                      <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Sistema de Nodrizas</h3>
                   </div>
                   <Badge variant="outline" className="text-[8px] font-black uppercase border-violet-500/50 text-violet-500 h-4">Activo</Badge>
                </div>
                <div className="flex items-center gap-6">
                   {breeding.fosterMale && (
                      <div className="flex items-center gap-2">
                         <div className="size-8 rounded-lg bg-violet-500/5 border border-violet-500/10 flex items-center justify-center text-violet-500 font-bold text-[10px]">♂</div>
                         <p className="text-xs font-black uppercase tracking-tighter truncate w-24">{breeding.fosterMale.name}</p>
                      </div>
                   )}
                   {breeding.fosterFemale && (
                      <div className="flex items-center gap-2">
                         <div className="size-8 rounded-lg bg-violet-500/5 border border-violet-500/10 flex items-center justify-center text-violet-500 font-bold text-[10px]">♀</div>
                         <p className="text-xs font-black uppercase tracking-tighter truncate w-24">{breeding.fosterFemale.name}</p>
                      </div>
                   )}
                </div>
             </motion.div>
          )}

          {/* Pichones Vinculados */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                   <Baby className="size-4 text-green-500" />
                   <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Pichones de Camada ({breeding.chicks.length})</h3>
                </div>
                {!isFailed && !isCompleted && (
                   <motion.button 
                     whileTap={{ scale: 0.9 }}
                     onClick={() => setShowChickDialog(true)}
                     className="size-8 rounded-full bg-green-500 text-white flex items-center justify-center shadow-lg shadow-green-500/40"
                   >
                      <Plus className="size-5" />
                   </motion.button>
                )}
             </div>

             {breeding.chicks.length === 0 ? (
               <div className="glass-card rounded-[2rem] p-8 text-center border border-dashed border-white/5">
                  <div className="size-12 rounded-2xl bg-neutral-900 border border-white/5 flex items-center justify-center mx-auto mb-4 opacity-30">
                     <Bird className="size-6" />
                  </div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-40">Esperando nacimientos...</p>
               </div>
             ) : (
               <div className="space-y-3">
                  {breeding.chicks.map((chick, idx) => (
                    <motion.div
                      key={chick.id}
                      initial={{ x: -20, opacity: 0 }}
                      animate={{ x: 0, opacity: 1 }}
                      transition={{ delay: idx * 0.1 }}
                      onClick={() => goToPigeon(chick.id)}
                      className="glass-card rounded-3xl p-4 flex items-center justify-between group cursor-pointer hover:border-green-500/20 transition-all"
                    >
                       <div className="flex items-center gap-4">
                          <div className="size-12 rounded-2xl bg-green-500/10 border border-green-500/20 flex items-center justify-center shadow-inner">
                             <Baby className="size-6 text-green-500" />
                          </div>
                          <div>
                             <p className="text-sm font-black uppercase tracking-tight">{chick.name}</p>
                             <div className="flex items-center gap-2 mt-0.5">
                                <span className="text-[9px] font-bold text-muted-foreground uppercase">{chick.color}</span>
                                {chick.age && (
                                   <Badge className="bg-green-500 text-white text-[8px] h-3.5 px-1 font-black uppercase">{chick.age.label}</Badge>
                                )}
                             </div>
                          </div>
                       </div>
                       <ChevronRight className="size-5 text-muted-foreground/30 group-hover:text-green-500 transition-colors" />
                    </motion.div>
                  ))}
               </div>
             )}
          </motion.div>

          {/* Notes Section */}
          {breeding.notes && (
             <motion.div variants={itemVariants} className="glass-card rounded-3xl p-6 border border-white/5">
                <div className="flex items-center gap-2 mb-3">
                   <FileText className="size-4 text-primary" />
                   <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas de Bitácora</h3>
                </div>
                <p className="text-xs leading-relaxed text-foreground/80 italic">"{breeding.notes}"</p>
             </motion.div>
          )}
       </motion.div>

       {/* Floating Action Menu */}
       {!isFailed && !isCompleted && (
          <div className="fixed bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
             <div className="flex gap-4">
                <Button 
                   variant="outline" 
                   onClick={() => setShowFailDialog(true)}
                   className="h-16 w-16 min-w-16 rounded-2xl border-red-500/20 bg-red-500/5 text-red-500 hover:bg-red-500/10"
                >
                   <AlertTriangle className="size-5" />
                </Button>
                
                <Button 
                   onClick={handleAdvanceState}
                   className="flex-1 h-16 rounded-2xl bg-gradient-to-r from-pink-600 to-rose-600 text-white font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-pink-600/30 group"
                >
                   <div className="flex items-center justify-center gap-3">
                      <div className="text-left">
                         <p className="text-[8px] opacity-70 group-hover:opacity-100 transition-opacity">Siguiente Fase</p>
                         <p className="text-[11px] tracking-normal">Avanzar a {currentStepIndex < TIMELINE_STEPS.length - 1 ? TIMELINE_STEPS[currentStepIndex + 1].label : 'Finalizar'}</p>
                      </div>
                      <ArrowRight className="size-5 group-hover:translate-x-1 transition-transform" />
                   </div>
                </Button>
             </div>
          </div>
       )}

       {/* Register Chick Dialog */}
       <Dialog open={showChickDialog} onOpenChange={setShowChickDialog}>
          <DialogContent className="max-w-[400px] border-white/10 bg-neutral-900/95 backdrop-blur-3xl rounded-[2.5rem]">
             <DialogHeader>
                <div className="size-16 rounded-2xl bg-green-500/10 flex items-center justify-center mb-4 mx-auto border border-green-500/20">
                   <Baby className="size-8 text-green-500" />
                </div>
                <DialogTitle className="text-xl font-black uppercase tracking-tighter text-center">Registrar Pichón</DialogTitle>
                <p className="text-xs text-muted-foreground text-center">Vincula una nueva vida a este linaje.</p>
             </DialogHeader>
             <div className="space-y-4 py-4">
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest opacity-50 ml-1">Nombre / Identificador</Label>
                   <Input 
                      value={chickName} 
                      onChange={e => setChickName(e.target.value)}
                      placeholder="Se generará automáticamente si lo dejas vacío"
                      className="h-14 rounded-2xl bg-white/5 border-none font-bold"
                   />
                </div>
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest opacity-50 ml-1">Fecha Nacimiento</Label>
                   <Input 
                      type="date" 
                      value={chickBirthDate} 
                      onChange={e => setChickBirthDate(e.target.value)}
                      className="h-14 rounded-2xl bg-white/5 border-none font-bold"
                   />
                </div>
             </div>
             <DialogFooter className="flex-row gap-3">
                <Button variant="outline" className="flex-1 h-14 rounded-2xl border-white/5" onClick={() => setShowChickDialog(false)}>Cancelar</Button>
                <Button 
                   onClick={handleRegisterChick}
                   disabled={isSubmittingChick}
                   className="flex-1 h-14 rounded-2xl bg-green-600 text-white font-black uppercase tracking-widest text-[10px]"
                >
                   {isSubmittingChick ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar'}
                </Button>
             </DialogFooter>
          </DialogContent>
       </Dialog>

       {/* Fail Dialog */}
       <Dialog open={showFailDialog} onOpenChange={setShowFailDialog}>
          <DialogContent className="max-w-[400px] border-white/10 bg-neutral-900/95 backdrop-blur-3xl rounded-[2.5rem]">
             <DialogHeader>
                <div className="size-16 rounded-2xl bg-red-500/10 flex items-center justify-center mb-4 mx-auto border border-red-500/20">
                   <AlertTriangle className="size-8 text-red-500" />
                </div>
                <DialogTitle className="text-xl font-black uppercase tracking-tighter text-center text-red-500">¿Cruce Fallido?</DialogTitle>
                <p className="text-xs text-muted-foreground text-center">Esta acción marcará el registro como fallido permanentemente.</p>
             </DialogHeader>
             <div className="py-4">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50 ml-1">Motivo / Causa</Label>
                <Input 
                   value={failReason} 
                   onChange={e => setFailReason(e.target.value)}
                   placeholder="Ej: Huevo infértil, abandono, etc."
                   className="h-14 rounded-2xl bg-white/5 border-none font-bold mt-2"
                />
             </div>
             <DialogFooter className="flex-row gap-3">
                <Button variant="outline" className="flex-1 h-14 rounded-2xl border-white/5" onClick={() => setShowFailDialog(false)}>Cerrar</Button>
                <Button 
                   onClick={handleFail}
                   disabled={isFailing}
                   className="flex-1 h-14 rounded-2xl bg-red-600 text-white font-black uppercase tracking-widest text-[10px]"
                >
                   {isFailing ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar Baja'}
                </Button>
             </DialogFooter>
          </DialogContent>
       </Dialog>
    </motion.div>
  );
}
