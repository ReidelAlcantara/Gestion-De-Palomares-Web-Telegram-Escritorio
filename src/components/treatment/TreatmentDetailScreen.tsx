// ============================================
// PANTALLA DE DETALLE DE TRATAMIENTO - PalomaGest
// Análisis clínico y monitoreo "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Pill,
  Calendar,
  Clock,
  FileText,
  Stethoscope,
  Bird,
  Users,
  ChevronRight,
  CheckCircle2,
  AlertCircle,
  Activity,
  History,
  Timer,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Loader2,
  UserMinus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { getCachedRow, getCachedRows, cacheRows, syncMutate } from '@/lib/sync/engine';
import { toTreatmentData, pigeonsByIdMap } from '@/lib/sync/adapters';
import type { TreatmentCardData } from './TreatmentCard';

// ============================================
// Tipado e Interfaces
// ============================================
interface TreatmentDetail extends TreatmentCardData {
  pigeons: {
    id: string;
    name: string;
    color: string;
    sex: string;
    role: string;
    status: string;
    photo: string | null;
  }[];
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, scale: 0.98, y: 15 },
  visible: { opacity: 1, scale: 1, y: 0 },
};

export function TreatmentDetailScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedTreatmentId = useAppStore((s) => s.selectedTreatmentId);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);

  const [treatment, setTreatment] = useState<TreatmentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [showCompleteDialog, setShowCompleteDialog] = useState(false);
  const [isCompleting, setIsCompleting] = useState(false);
  // Fase C3 (v4.1.0): baja de paciente individual (offline OK)
  const [removeTarget, setRemoveTarget] = useState<{ id: string; name: string } | null>(null);
  const [isRemoving, setIsRemoving] = useState(false);

  const loadTreatment = useCallback(async () => {
    if (!selectedTreatmentId) return;
    // 1. Espejo local al instante (offline incluido): pacientes desde el
    //    propio espejo (pigeonIds o los cacheados del GET)
    let fromMirror = false;
    try {
      const row = await getCachedRow('treatments', selectedTreatmentId);
      if (row) {
        fromMirror = true;
        const pigeonRows = await getCachedRows('pigeons');
        const byId = pigeonsByIdMap(pigeonRows);
        const data = toTreatmentData(row, byId);
        setTreatment({
          ...data,
          pigeons: data.pigeons.map((p) => ({
            ...p,
            status: p.status ?? 'ACTIVE',
            photo: p.photo ?? null,
          })),
        });
      }
    } catch { /* espejo no disponible */ }

    // 2. Refresco online
    setLoading(true);
    try {
      // apiFetch: JWT + URL absoluta del backend en la APK (fetch crudo fallaba en Android)
      const res = await apiFetch(`/api/treatments/${selectedTreatmentId}`);
      if (res.ok) {
        const detail = await res.json();
        setTreatment(detail);
        void cacheRows('treatments', [detail]);
      } else if (!fromMirror) {
        toast.error('Sesión clínica expirada');
        navigate('tratamientos');
      }
    } catch {
      // Sin red: el espejo local (si se cargó arriba) queda en pantalla
    } finally {
      setLoading(false);
    }
  }, [selectedTreatmentId, navigate]);

  useEffect(() => {
    // Microtask: difiere el setLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void loadTreatment();
    });
  }, [loadTreatment]);

  const handleComplete = async () => {
    if (!treatment) return;
    setIsCompleting(true);
    try {
      // Sync offline (v3.9.0): cerrar ciclo = adelantar endDate a hoy; el
      // servidor recalcula duration, cancela planes y escribe historial
      const today = new Date();
      const duration = Math.max(1, Math.ceil((today.getTime() - new Date(treatment.startDate).getTime()) / (1000 * 60 * 60 * 24)));
      const result = await syncMutate('treatments', 'update', {
        id: treatment.id,
        data: { endDate: today.toISOString(), duration },
      });
      if (result.ok) {
        toast.success(
          result.queued
            ? 'Protocolo cerrado offline — se sincronizará al reconectar'
            : 'Protocolo cerrado exitosamente'
        );
        setShowCompleteDialog(false);
        await loadTreatment();
      } else {
        toast.error(result.error || 'No se pudo cerrar el protocolo');
      }
    } catch {
      toast.error('Error de sincronización');
    } finally {
      setIsCompleting(false);
    }
  };

  const goToPigeon = (pigeonId: string) => {
    setSelectedPigeonId(pigeonId);
    navigate('mi-palomar-profile');
  };

  // Fase C3 (v4.1.0): retirar una paloma del tratamiento activo sin red.
  // Paridad con DELETE /api/treatments/[id]/pigeons (la op viaja por el
  // push del sync con action remove_patient).
  const handleRemovePatient = async () => {
    if (!treatment || !removeTarget) return;
    setIsRemoving(true);
    try {
      const result = await syncMutate('treatments', 'remove_patient', {
        id: treatment.id,
        data: { pigeonId: removeTarget.id },
      });
      if (result.ok) {
        toast.success(
          result.queued
            ? 'Paciente retirado offline — se sincronizará al reconectar'
            : 'Paciente retirado del tratamiento'
        );
        setRemoveTarget(null);
        await loadTreatment();
      } else {
        toast.error(result.error || 'No se pudo retirar el paciente');
      }
    } catch {
      toast.error('Error de sincronización');
    } finally {
      setIsRemoving(false);
    }
  };

  const formatDate = (dateStr: string) => 
     new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });

  if (loading) return (
     <div className="fixed inset-0 bg-background px-6 pt-24 space-y-8 no-scrollbar">
        <div className="size-16 rounded-full border-4 border-orange-500/10 border-t-orange-500 animate-spin mx-auto" />
        <div className="space-y-4">
           <div className="h-40 glass-card bg-white/5 rounded-[2.5rem]" />
           <div className="grid grid-cols-2 gap-4">
              <div className="h-28 glass-card bg-white/5 rounded-[2rem]" />
              <div className="h-28 glass-card bg-white/5 rounded-[2rem]" />
           </div>
        </div>
     </div>
  );

  if (!treatment) return (
     <div className="fixed inset-0 flex items-center justify-center bg-background">
        <p className="text-[10px] font-black uppercase tracking-widest opacity-30">Información no disponible</p>
     </div>
  );

  return (
    <div className="min-h-screen relative bg-background pb-32 overflow-x-hidden no-scrollbar">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
       {/* Background Aesthetics */}
       <div className="fixed inset-0 pointer-events-none opacity-40">
          <div className="absolute top-0 right-0 size-[500px] bg-orange-600/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[500px] bg-amber-600/10 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Floating Navigation */}
       <div className="sticky top-0 z-50 px-6 pt-10 pb-4 bg-background/80 backdrop-blur-3xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('tratamientos')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10 shadow-xl"
                >
                   <ArrowLeft className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Ficha Médica</h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Protocolo Sanitario</p>
                      <Sparkles className="size-2.5 text-orange-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <Badge className={`h-8 rounded-xl px-3 font-black uppercase tracking-widest text-[9px] border-0 transition-colors ${treatment.isActive ? 'bg-orange-500 text-white shadow-lg shadow-orange-500/20' : 'bg-emerald-500/10 text-emerald-600'}`}>
                {treatment.isActive ? 'En Curso' : 'Finalizado'}
             </Badge>
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-6 py-6 space-y-8 relative z-10"
       >
          {/* Hero Treatment Card */}
          <motion.div variants={itemVariants} className="glass-card rounded-[2.5rem] p-6 shadow-2xl relative overflow-hidden group border border-white/5">
             <div className="absolute top-0 right-0 size-48 bg-orange-500/10 rounded-full blur-[80px] -mr-24 -mt-24" />
             
             <div className="flex items-start justify-between relative z-10">
                <div className="space-y-4 flex-1">
                   <div className="size-12 rounded-2xl bg-orange-500/10 flex items-center justify-center border border-orange-500/20 shadow-inner">
                      <Pill className="size-6 text-orange-500" />
                   </div>
                   <div>
                      <h2 className="text-2xl font-black uppercase tracking-tight leading-none mb-1 text-foreground/90">{treatment.disease}</h2>
                      <p className="text-xs font-bold text-muted-foreground uppercase italic opacity-60">{treatment.medication}</p>
                   </div>
                </div>

                <div className="text-right">
                   <div className="relative size-16 flex items-center justify-center">
                      <svg className="size-full -rotate-90">
                         <circle cx="32" cy="32" r="28" fill="transparent" stroke="currentColor" strokeWidth="4" className="text-white/5" />
                         <motion.circle 
                           cx="32" cy="32" r="28" fill="transparent" stroke="currentColor" strokeWidth="4" 
                           strokeDasharray="175"
                           strokeDashoffset={175 - (175 * treatment.progress) / 100}
                           className="text-orange-500 drop-shadow-[0_0_4px_rgba(249,115,22,0.5)]"
                         />
                      </svg>
                      <span className="absolute text-[10px] font-black uppercase">{treatment.progress}%</span>
                   </div>
                </div>
             </div>

             <div className="mt-8 grid grid-cols-2 gap-3 pt-6 border-t border-white/5 relative z-10">
                <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl">
                   <Timer className="size-4 text-orange-400 opacity-50" />
                   <div>
                      <p className="text-[8px] font-black uppercase text-muted-foreground opacity-50">Dosis Diaria</p>
                      <p className="text-[10px] font-black uppercase">{treatment.dosage}</p>
                   </div>
                </div>
                <div className="flex items-center gap-3 bg-white/5 p-3 rounded-2xl">
                   <Activity className="size-4 text-orange-400 opacity-50" />
                   <div>
                      <p className="text-[8px] font-black uppercase text-muted-foreground opacity-50">Frecuencia</p>
                      <p className="text-[10px] font-black uppercase">{treatment.frequency}</p>
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Timeline & Duracion */}
          <div className="grid grid-cols-2 gap-4">
             <motion.div variants={itemVariants} className="glass-card rounded-[2rem] p-5 border border-white/5 relative overflow-hidden group">
                <Calendar className="size-4 text-primary opacity-30 mb-3" />
                <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Ciclo Clínico</p>
                <div className="mt-2 space-y-1">
                   <p className="text-[10px] font-black uppercase flex items-center gap-2">
                      <span className="opacity-30">Desde</span> {formatDate(treatment.startDate)}
                   </p>
                   <p className="text-[10px] font-black uppercase flex items-center gap-2">
                      <span className="opacity-30">Hasta</span> {formatDate(treatment.endDate)}
                   </p>
                </div>
                <div className="absolute bottom-0 right-0 size-16 bg-primary/5 rounded-full blur-2xl -mr-8 -mb-8 transition-colors group-hover:bg-primary/10" />
             </motion.div>

             <motion.div variants={itemVariants} className="glass-card rounded-[2rem] p-5 border border-white/5 flex flex-col justify-between">
                <History className="size-4 text-orange-500 opacity-30 mb-auto" />
                <div>
                   <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Estancia Total</p>
                   <p className="text-xl font-black italic text-orange-500">
                      {treatment.duration} <span className="text-[10px] not-italic">Días</span>
                   </p>
                </div>
             </motion.div>
          </div>

          {/* V5 Fase C (P2-2): período de retirada — ventana en que los
              ejemplares tratados no pueden competir (días + fecha de
              liberación; la compuerta de inscripción usa esta ventana). */}
          {(treatment.withdrawalDays ?? 0) > 0 && (
            <motion.div variants={itemVariants} className="glass-card rounded-[2rem] p-5 border border-orange-500/20 relative overflow-hidden">
               <div className="absolute bottom-0 left-0 size-24 bg-orange-500/10 rounded-full blur-3xl -ml-8 -mb-8" />
               <div className="flex items-center justify-between relative z-10">
                  <div className="space-y-1">
                     <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Período de Retirada</p>
                     <p className="text-xs font-black uppercase tracking-wide text-foreground">
                        {treatment.withdrawalDays} días tras la última dosis
                     </p>
                     {treatment.withdrawalUntil && (
                        <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                           Liberación: {formatDate(treatment.withdrawalUntil)}
                        </p>
                     )}
                  </div>
                  <div className="text-right space-y-1">
                     {treatment.inWithdrawal ? (
                       <Badge className="h-6 rounded-lg px-2.5 font-black uppercase tracking-widest text-[9px] border-0 bg-orange-500 text-white">
                          ⛔ En Retirada
                       </Badge>
                     ) : (
                       <Badge className="h-6 rounded-lg px-2.5 font-black uppercase tracking-widest text-[9px] border-0 bg-emerald-500/10 text-emerald-600">
                          Retirada Cumplida
                       </Badge>
                     )}
                     <p className="text-[8px] font-bold uppercase tracking-wider text-muted-foreground/60">
                        Valor orientativo — ajustable a tu federación
                     </p>
                  </div>
               </div>
            </motion.div>
          )}

          {/* Alcance / Pacientes */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                   <Users className="size-4 text-primary" />
                   <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Pacientes Asignados</h3>
                </div>
                <Badge variant="outline" className="text-[8px] font-black uppercase h-5 px-2 border-white/5 opacity-50">
                   {treatment.isAllLoft ? 'Población Total' : `${treatment.pigeons.length} Sujetos`}
                </Badge>
             </div>

             <div className="space-y-3">
                {treatment.isAllLoft ? (
                   <div className="glass-card rounded-[2.5rem] p-8 text-center border border-dashed border-white/10 group">
                      <ShieldCheck className="size-12 text-orange-500/20 mx-auto mb-3 group-hover:text-orange-500/40 transition-colors" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-60">Tratamiento de Población General</p>
                   </div>
                ) : (
                   treatment.pigeons.map((p, idx) => (
                      <motion.div
                        key={p.id}
                        initial={{ opacity: 0, x: -10 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: 0.5 + idx * 0.05 }}
                        className="w-full glass-card rounded-2xl p-4 flex items-center justify-between group hover:border-primary/20 transition-all border border-white/5"
                      >
                         <button
                           onClick={() => goToPigeon(p.id)}
                           className="flex items-center gap-4 flex-1 min-w-0 text-left"
                         >
                            <div className="size-10 rounded-xl bg-primary/5 border border-primary/10 flex items-center justify-center p-0.5 shrink-0">
                               {p.photo ? (
                                  <img src={p.photo} alt={p.name} className="size-full rounded-lg object-cover" />
                               ) : (
                                  <Bird className="size-5 text-primary/40" />
                               )}
                            </div>
                            <div className="text-left min-w-0">
                               <p className="text-[11px] font-black uppercase tracking-tight text-foreground/80 group-hover:text-primary transition-colors truncate">{p.name}</p>
                               <p className="text-[8px] font-bold text-muted-foreground uppercase opacity-40 truncate">{p.role} • {p.color}</p>
                            </div>
                         </button>
                         <div className="flex items-center gap-2 shrink-0 pl-2">
                            {/* Fase C3: retirar paciente (solo tratamientos activos) */}
                            {treatment.isActive && (
                               <button
                                 onClick={() => setRemoveTarget({ id: p.id, name: p.name })}
                                 aria-label={`Retirar ${p.name} del tratamiento`}
                                 className="size-8 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center hover:bg-destructive/20 transition-colors"
                               >
                                  <UserMinus className="size-4" />
                               </button>
                            )}
                            <ChevronRight className="size-4 text-muted-foreground/20 group-hover:translate-x-1 group-hover:text-primary transition-all" />
                         </div>
                      </motion.div>
                   ))
                )}
             </div>
          </motion.div>

          {/* Observations & Vet */}
          {(treatment.veterinarian || treatment.observations) && (
             <motion.div variants={itemVariants} className="space-y-6">
                {treatment.veterinarian && (
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Stethoscope className="size-3 text-orange-500" /> Veterinario a Cargo
                      </Label>
                      <div className="glass-card rounded-2xl p-4 border border-white/5 shadow-lg">
                         <p className="text-[11px] font-black uppercase tracking-widest italic text-foreground/80">{treatment.veterinarian}</p>
                      </div>
                   </div>
                )}
                {treatment.observations && (
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <FileText className="size-3 text-orange-500" /> Bitácora Médica
                      </Label>
                      <div className="glass-card rounded-[2rem] p-6 border border-white/5 shadow-lg italic leading-relaxed text-muted-foreground text-[11px]">
                         "{treatment.observations}"
                      </div>
                   </div>
                )}
             </motion.div>
          )}
       </motion.div>

       {/* Floating Action Menu */}
       {treatment.isActive && (
          <div className="fixed bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
             <Button 
                onClick={() => setShowCompleteDialog(true)}
                className="w-full h-16 rounded-2xl bg-gradient-to-r from-emerald-600 to-green-600 text-white font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-emerald-500/30 group active:scale-[0.98] transition-all"
             >
                <div className="flex items-center gap-2">
                   <CheckCircle2 className="size-4" />
                   <span>Cerrar Ciclo Clínico</span>
                </div>
             </Button>
          </div>
       )}

       {/* Confirm Completion Dialog */}
       <Dialog open={showCompleteDialog} onOpenChange={setShowCompleteDialog}>
          <DialogContent className="max-w-[360px] mx-auto rounded-[2.5rem] glass-card border border-white/10 p-8 shadow-2xl">
             <DialogHeader className="items-center text-center space-y-4">
                <div className="size-16 rounded-[1.8rem] bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20">
                   <AlertCircle className="size-8 text-emerald-500" />
                </div>
                <DialogTitle className="text-xl font-black uppercase tracking-tighter">Finalizar Tratamiento</DialogTitle>
             </DialogHeader>
             
             <p className="text-[11px] text-center font-bold text-muted-foreground leading-relaxed py-2">
                ¿Confirmas la recuperación total o el cierre del protocolo para hoy? Este cambio es irreversible.
             </p>

             <DialogFooter className="flex-row gap-3 mt-6">
                <Button variant="outline" className="flex-1 h-12 rounded-xl text-[10px] font-black uppercase border-white/5" onClick={() => setShowCompleteDialog(false)}>
                   Posponer
                </Button>
                <Button 
                   disabled={isCompleting}
                   onClick={handleComplete}
                   className="flex-[2] h-12 rounded-xl bg-emerald-500 text-white text-[10px] font-black uppercase shadow-lg shadow-emerald-500/20"
                >
                   {isCompleting ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar Cierre'}
                </Button>
             </DialogFooter>
          </DialogContent>
       </Dialog>
      {/* Remove Patient Dialog (Fase C3) */}
      <Dialog open={!!removeTarget} onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}>
         <DialogContent className="max-w-[360px] mx-auto rounded-[2.5rem] glass-card border border-white/10 p-8 shadow-2xl">
            <DialogHeader className="items-center text-center space-y-4">
               <div className="size-16 rounded-[1.8rem] bg-destructive/10 flex items-center justify-center border border-destructive/20">
                  <UserMinus className="size-8 text-destructive" />
               </div>
               <DialogTitle className="text-xl font-black uppercase tracking-tighter">Retirar Paciente</DialogTitle>
            </DialogHeader>

            <p className="text-[11px] text-center font-bold text-muted-foreground leading-relaxed py-2">
               ¿Retirar a <span className="text-foreground uppercase">{removeTarget?.name}</span> de este tratamiento?
               La paloma no vuelve a recibir dosis y el cambio se registra en su historial.
            </p>

            <DialogFooter className="flex-row gap-3 mt-6">
               <Button variant="outline" className="flex-1 h-12 rounded-xl text-[10px] font-black uppercase border-white/5" onClick={() => setRemoveTarget(null)}>
                  Cancelar
               </Button>
               <Button
                  disabled={isRemoving}
                  onClick={handleRemovePatient}
                  className="flex-[2] h-12 rounded-xl bg-destructive text-white text-[10px] font-black uppercase shadow-lg shadow-destructive/20"
               >
                  {isRemoving ? <Loader2 className="size-4 animate-spin" /> : 'Retirar del Protocolo'}
               </Button>
            </DialogFooter>
         </DialogContent>
      </Dialog>
    </div>
  );
}
