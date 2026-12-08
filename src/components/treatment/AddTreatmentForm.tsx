// ============================================
// FORMULARIO DE AGREGAR TRATAMIENTO - PalomaGest
// Gestión de protocolos médicos "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Pill,
  Calendar,
  FileText,
  Bird,
  Users,
  Stethoscope,
  ChevronRight,
  ShieldCheck,
  Activity,
  Sparkles,
  Loader2,
  Syringe,
  History,
  Timer,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { SelectionDrawer } from '@/components/ui/selection-drawer';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { fetchAllPages } from '@/lib/list-pages';
import { isOnline } from '@/lib/platform';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';
import { loadCatalogOptions } from '@/lib/sync/catalog';
// Plan fase 4 §B2 (v4.22.0): disclaimer veterinario de FUENTE ÚNICA — el
// texto del contrato de /api/treatments/medical-knowledge (medical-disclaimer.ts);
// respaldo local cuando el endpoint no está disponible.
import { MEDICAL_DISCLAIMER, resolveMedicalDisclaimer } from '@/lib/medical-disclaimer';
// V5 Fase C (P2-2): retirada — prefill del vademécum al elegir
// medicamento (match tolerante, misma lib del servidor).
import { findMedicationFicha } from '@/lib/vademecum';

// ============================================
// Interfaces y Tipado
// ============================================
interface PigeonOption {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
}

interface DiseaseOption {
  name: string;
  symptoms: string;
  treatment: string;
  cause: string;
}

// Cache de frecuencias clínicas (localStorage — offline v3.9.0; las
// frecuencias provienen del endpoint medical-knowledge, no del catálogo
// configurable). diseases/medications usan loadCatalogOptions (Fase C1).
function readFrequenciesCache(): string[] {
  try {
    const raw = localStorage.getItem('palomagest-lists-cache');
    const parsed = raw ? JSON.parse(raw) : {};
    return Array.isArray(parsed.frequencies) ? parsed.frequencies : [];
  } catch {
    return [];
  }
}

function writeListsCache(key: 'diseases' | 'medications' | 'frequencies', value: string[]): void {
  try {
    const raw = localStorage.getItem('palomagest-lists-cache');
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[key] = value;
    localStorage.setItem('palomagest-lists-cache', JSON.stringify(parsed));
  } catch { /* sin espacio: ignorar */ }
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, scale: 0.98, y: 15 },
  visible: { opacity: 1, scale: 1, y: 0 },
};

export function AddTreatmentForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [pigeonIds, setPigeonIds] = useState<string[]>([]);
  const [isAllLoft, setIsAllLoft] = useState(false);
  const [disease, setDisease] = useState('');
  const [medication, setMedication] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [veterinarian, setVeterinarian] = useState('');
  const [observations, setObservations] = useState('');
  // V5 Fase C (P2-2): días de retirada tras el tratamiento. Prefill
  // automático del vademécum al elegir medicamento; editable por el
  // criador (su federación manda — el valor es orientativo).
  const [withdrawalDays, setWithdrawalDays] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Catálogos ---
  const [pigeons, setPigeons] = useState<PigeonOption[]>([]);
  const [diseasesList, setDiseasesList] = useState<string[]>([]);
  const [medicationsList, setMedicationsList] = useState<string[]>([]);
  const [frequenciesList, setFrequenciesList] = useState<string[]>([]);
  const [isLoadingData, setIsLoadingData] = useState(true);
  // Plan fase 4 §B2 (v4.22.0): texto del aviso veterinario — fuente única
  // el SERVIDOR (contrato del catálogo); respaldo local = la MISMA
  // constante mientras el endpoint no responda (offline/arranque).
  const [disclaimerText, setDisclaimerText] = useState(MEDICAL_DISCLAIMER);

  // --- Dropdowns ---
  const [showDiseaseDropdown, setShowDiseaseDropdown] = useState(false);
  const [showMedicationDropdown, setShowMedicationDropdown] = useState(false);
  const [showFrequencyDropdown, setShowFrequencyDropdown] = useState(false);

  useEffect(() => {
    async function loadData() {
      // Cache-first (Fase C1 v4.1.0): enfermedades/medicamentos desde el
      // espejo del sync (→ localStorage → REST) y pacientes en el espejo
      // local — permite registrar tratamientos sin red desde el primer uso
      try {
        const [diseasesV, medicationsV, cachedPigeons] = await Promise.all([
          loadCatalogOptions('diseases'),
          loadCatalogOptions('medications'),
          getCachedRows('pigeons'),
        ]);
        if (diseasesV.length) setDiseasesList(diseasesV);
        if (medicationsV.length) setMedicationsList(medicationsV);
        const cached = readFrequenciesCache();
        if (cached.length) setFrequenciesList(cached);
        if (cachedPigeons.length > 0) {
          setPigeons(
            cachedPigeons
              .filter((p) => p.status === 'ACTIVE')
              .map((p) => ({
                id: String(p.id),
                name: String(p.name ?? ''),
                color: String(p.color ?? ''),
                sex: String(p.sex ?? 'UNDEFINED'),
                role: String(p.role ?? 'UNDEFINED'),
              }))
          );
        }
      } catch { /* espejo no disponible: seguir con red */ }

      try {
        // Fase 3 (PG-21): pacientes por páginas acotadas (cursor); el
        // vademécum sigue por apiFetch (respuesta única de catálogo)
        const [rows, knowledgeRes] = await Promise.all([
          fetchAllPages<PigeonOption>('/api/pigeons?status=ACTIVE'),
          apiFetch('/api/treatments/medical-knowledge'),
        ]);

        setPigeons(rows);
        void cacheRows('pigeons', rows);
        if (knowledgeRes.ok) {
          const k = await knowledgeRes.json();
          setFrequenciesList(k.frequencies);
          writeListsCache('frequencies', k.frequencies);
          setDiseasesList(prev => {
            const merged = [...new Set([...k.diseases.map((d: DiseaseOption) => d.name), ...prev])];
            return merged;
          });
          setMedicationsList(prev => [...new Set([...k.medications, ...prev])]);
          // Plan fase 4 §B2: el aviso llega por CONTRATO (k.disclaimer);
          // si no viniera válido, el respaldo local se mantiene.
          setDisclaimerText(resolveMedicalDisclaimer(k.disclaimer));
        }
      } catch (error) {
        // Sin red: catálogos/pacientes locales ya cargados arriba
        if (isOnline()) toast.error('Error al sincronizar vademécum');
        else console.warn('[AddTreatmentForm] vademécum online no disponible:', error);
      } finally {
        setIsLoadingData(false);
      }
    }
    loadData();
  }, []);

  const duration = useMemo(() => {
    if (!startDate || !endDate) return null;
    const start = new Date(startDate);
    const end = new Date(endDate);
    return Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
  }, [startDate, endDate]);

  const togglePigeon = (id: string) => {
    setPigeonIds(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
  };

  const handleSubmit = async () => {
    if (!isAllLoft && pigeonIds.length === 0) { toast.error('Sujeto del tratamiento requerido'); return; }
    if (!disease.trim() || !medication.trim() || !dosage.trim() || !frequency || !startDate || !endDate) {
      toast.error('Completa los campos clínicos (*)'); return;
    }

    setIsSubmitting(true);
    try {
      // Sync offline (v3.9.0): protocolo sanitario registrable sin red —
      // se aplica local y se sincroniza al reconectar (pigeonIds incluidos)
      // V5 Fase C (P2-2): withdrawalDays viaja al outbox — el servidor lo
      // resuelve a ventana (withdrawalUntil) al confirmar la op.
      const parsedWithdrawalDays = withdrawalDays.trim() === '' ? undefined : Number(withdrawalDays);
      const result = await syncMutate('treatments', 'create', {
        data: {
          disease: disease.trim(),
          medication: medication.trim(),
          dosage: dosage.trim(),
          frequency,
          startDate: new Date(startDate).toISOString(),
          endDate: new Date(endDate).toISOString(),
          isAllLoft,
          pigeonIds: isAllLoft ? undefined : pigeonIds,
          veterinarian: veterinarian.trim() || null,
          observations: observations.trim() || null,
          withdrawalDays:
            parsedWithdrawalDays !== undefined && Number.isFinite(parsedWithdrawalDays)
              ? Math.min(Math.max(Math.floor(parsedWithdrawalDays), 0), 90)
              : undefined,
        },
      });

      if (result.ok) {
        toast.success(
          result.queued
            ? 'Protocolo guardado offline — se sincronizará al reconectar'
            : 'Protocolo iniciado correctamente'
        );
        navigate('tratamientos');
      } else {
        toast.error(result.error || 'Error al validar protocolo');
      }
    } catch {
      toast.error('Error de red clínica');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isLoadingData) return (
     <div className="fixed inset-0 flex items-center justify-center bg-background">
        <div className="relative">
           <div className="size-16 rounded-full border-4 border-orange-500/10 border-t-orange-500 animate-spin" />
           <Pill className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 size-6 text-orange-500" />
        </div>
     </div>
  );

  return (
    <div className="form-fullscreen fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Aura Clinical Background */}
       <div className="fixed inset-0 pointer-events-none opacity-40 overflow-hidden">
          <div className="absolute top-0 right-0 size-[400px] bg-orange-600/5 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[400px] bg-amber-600/5 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Header Refinado */}
       <div className="sticky top-0 z-40 px-6 pt-10 pb-4 bg-background/80 backdrop-blur-3xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('tratamientos')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10 shadow-xl"
                >
                   <X className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Nuevo Protocolo</h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Módulo 04: Salud & Bienestar</p>
                      <Sparkles className="size-2.5 text-orange-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="flex items-center gap-1.5 bg-orange-500/10 px-3 py-1.5 rounded-full border border-orange-500/20">
                <Syringe className="size-3 text-orange-500" />
                <span className="text-[8px] font-black uppercase text-orange-600 tracking-widest text-center">Inmunidad</span>
             </div>
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-6 py-8 space-y-8 relative z-10"
       >
          {/* Rediseño web (sesión 22): 2 columnas en escritorio */}
          <div className="form-two-col">
          {/* Section: Sujetos */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                   <Users className="size-4 text-orange-500" />
                   <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Pacientes Seleccionados</h2>
                </div>
                <div className="flex items-center gap-3 bg-white/5 px-2 py-1 rounded-xl border border-white/5">
                   <span className="text-[8px] font-black uppercase tracking-tighter opacity-50">General</span>
                   <Switch 
                     checked={isAllLoft} 
                     onCheckedChange={(checked) => { setIsAllLoft(checked); if (checked) setPigeonIds([]); }} 
                   />
                </div>
             </div>

             <div className="glass-card rounded-[2.5rem] p-6 shadow-xl relative overflow-hidden group">
                <div className="absolute top-0 right-0 size-32 bg-orange-500/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-orange-500/10 transition-colors" />
                
                {isAllLoft ? (
                   <div className="py-2 text-center space-y-1">
                      <ShieldCheck className="size-10 text-orange-500/50 mx-auto mb-2" />
                      <p className="text-[10px] font-black uppercase tracking-widest text-orange-500">Todo el Palomar</p>
                      <p className="text-[11px] text-muted-foreground opacity-60">Tratamiento masivo preventivo o curativo.</p>
                   </div>
                ) : (
                   <div className="space-y-4">
                      {pigeons.length === 0 ? (
                         <div className="py-4 text-center">
                            <p className="text-[10px] font-bold text-muted-foreground">No hay ejemplares activos.</p>
                         </div>
                      ) : (
                         <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto no-scrollbar pr-1">
                            {pigeons.map((p) => {
                               const selected = pigeonIds.includes(p.id);
                               return (
                                  <motion.button
                                    key={p.id}
                                    whileTap={{ scale: 0.98 }}
                                    onClick={() => togglePigeon(p.id)}
                                    className={`
                                       h-12 px-3 rounded-xl border flex items-center gap-3 transition-all text-left
                                       ${selected ? 'bg-orange-500/10 border-orange-500/30' : 'bg-background/30 border-white/5'}
                                    `}
                                  >
                                     <div className={`size-6 rounded-lg flex items-center justify-center shrink-0 ${selected ? 'bg-orange-500 text-white' : 'bg-white/5 text-muted-foreground'}`}>
                                        <Bird className="size-3.5" />
                                     </div>
                                     <div className="min-w-0">
                                        <p className={`text-[10px] font-black uppercase tracking-tight truncate ${selected ? 'text-foreground' : 'text-muted-foreground opacity-60'}`}>{p.name}</p>
                                        <p className="text-[8px] font-bold text-muted-foreground/40 uppercase">{p.color}</p>
                                     </div>
                                  </motion.button>
                               );
                            })}
                         </div>
                      )}
                      {pigeonIds.length > 0 && (
                         <div className="pt-2 text-center">
                            <span className="text-[9px] font-black uppercase tracking-widest text-primary italic">{pigeonIds.length} Ejemplares en Tratamiento</span>
                         </div>
                      )}
                   </div>
                )}
             </div>
          </motion.div>

          {/* Section: Clínica */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center gap-2 px-1">
                <Stethoscope className="size-4 text-orange-500" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Diagnóstico y Terapia</h2>
             </div>

             {/* v4.22.0 (plan fase 4 §B2, ítem 4): aviso de alcance
                 veterinario junto al catálogo médico. El texto viene del
                 SERVIDOR (contrato de /api/treatments/medical-knowledge,
                 fuente única en medical-disclaimer.ts) — sustituye el texto
                 quemado de v4.9.0 (PG-26): el respaldo local es la MISMA
                 constante, nunca una redacción divergente. */}
             <p className="text-[9px] leading-snug font-bold text-muted-foreground/60 bg-orange-500/5 border border-orange-500/20 rounded-xl px-3 py-2">
                ℹ️ {disclaimerText}
             </p>
             
             <div className="glass-card rounded-[2.5rem] p-6 space-y-6 shadow-xl">
                {/* Diagnóstico */}
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Enfermedad / Sintomatología</Label>
                   <button 
                      onClick={() => setShowDiseaseDropdown(true)}
                      className="w-full h-14 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between text-xs font-black uppercase tracking-widest italic"
                   >
                      <span className={disease ? 'text-foreground' : 'text-muted-foreground opacity-40'}>{disease || 'Clasificar Cuadro...'}</span>
                      <Activity className="size-4 opacity-20" />
                   </button>
                </div>

                {/* Medicamento y Dosis */}
                <div className="grid grid-cols-1 gap-4">
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Medicamento Administrado</Label>
                      <button 
                         onClick={() => setShowMedicationDropdown(true)}
                         className="w-full h-14 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between text-xs font-black uppercase tracking-widest"
                      >
                         <span className={medication ? 'text-foreground' : 'text-muted-foreground opacity-40'}>{medication || 'Elegir Fármaco...'}</span>
                         <Pill className="size-4 opacity-20" />
                      </button>
                   </div>
                   <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                         <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Dosis Precise</Label>
                         <Input value={dosage} onChange={e => setDosage(e.target.value)} placeholder="Ej: 5ml / Litro" className="h-12 rounded-xl bg-background/50 border-white/5 px-4 font-bold" />
                      </div>
                      <div className="space-y-2">
                         <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Frecuencia</Label>
                         <button onClick={() => setShowFrequencyDropdown(true)} className="w-full h-12 px-4 rounded-xl bg-background/50 border border-white/5 flex items-center justify-between text-[10px] font-black uppercase">
                            <span className={frequency ? 'text-foreground' : 'text-muted-foreground opacity-40'}>{frequency || 'Elegir...'}</span>
                         </button>
                      </div>
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Section: Calendario */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center gap-2 px-1">
                <Timer className="size-4 text-orange-500" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Ciclo del Tratamiento</h2>
             </div>

             <div className="glass-card rounded-[2.5rem] p-6 shadow-xl relative overflow-hidden">
                <div className="grid grid-cols-2 gap-4 relative z-10">
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Inicio</Label>
                      <Input type="date" value={startDate} onChange={e => setStartDate(e.target.value)} className="h-14 rounded-2xl bg-background/50 border-none font-bold" />
                   </div>
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Finalización</Label>
                      <Input type="date" value={endDate} onChange={e => setEndDate(e.target.value)} min={startDate} className="h-14 rounded-2xl bg-background/50 border-none font-bold" />
                   </div>
                </div>

                {duration && (
                   <motion.div 
                     initial={{ opacity: 0, scale: 0.9 }}
                     animate={{ opacity: 1, scale: 1 }}
                     className="mt-6 p-4 rounded-3xl bg-orange-500/5 border border-orange-500/10 flex items-center justify-between"
                   >
                      <div className="flex items-center gap-3">
                         <div className="size-8 rounded-xl bg-orange-500/10 flex items-center justify-center">
                            <History className="size-4 text-orange-500" />
                         </div>
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Duración Total</p>
                      </div>
                      <div className="text-right">
                         <span className="text-2xl font-black text-orange-500 italic leading-none">{duration}</span>
                         <span className="text-[9px] font-black uppercase tracking-tighter ml-1 opacity-50 text-orange-500">Días</span>
                      </div>
                   </motion.div>
                )}

                {/* V5 Fase C (P2-2): período de retirada — días que el
                    ejemplar no puede competir tras la última dosis. Prefill
                    del vademécum (orientativo, ajustable a la federación).
                    La ventana endDate + días la calcula el servidor. */}
                <div className="mt-6 space-y-2">
                   <div className="flex items-center justify-between">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">
                         Período de Retirada (Días)
                      </Label>
                      {withdrawalDays !== '' && Number(withdrawalDays) > 0 && endDate && (
                         <span className="text-[8px] font-black uppercase tracking-wider text-orange-600 dark:text-orange-400">
                            ⛔ No compite hasta ~+{withdrawalDays}d tras el fin
                         </span>
                      )}
                   </div>
                   <Input
                      type="number"
                      min={0}
                      max={90}
                      value={withdrawalDays}
                      onChange={(e) => setWithdrawalDays(e.target.value)}
                      placeholder="0 — sin retirada (prefill del vademécum)"
                      className="h-12 rounded-xl bg-background/50 border-white/5 px-4 font-bold"
                   />
                   <p className="text-[9px] text-muted-foreground leading-relaxed px-1">
                      {disclaimerText}
                   </p>
                </div>
             </div>
          </motion.div>

          {/* Section: Notas (a lo ancho en escritorio) */}
          <motion.div variants={itemVariants} className="space-y-4 form-col-span-2">
             <div className="space-y-2">
                <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Veterinario / Consultor (Opcional)</Label>
                <div className="relative">
                   <Stethoscope className="absolute left-5 top-1/2 -translate-y-1/2 size-4 opacity-20" />
                   <Input value={veterinarian} onChange={e => setVeterinarian(e.target.value)} placeholder="Ej: Dr. Manuel García" className="h-14 pl-14 rounded-2xl glass-card border-none font-bold" />
                </div>
             </div>
             
             <div className="space-y-2">
                <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Observaciones y Comentarios</Label>
                <div className="glass-card rounded-[2.5rem] p-6 shadow-xl">
                   <Textarea 
                      value={observations} 
                      onChange={e => setObservations(e.target.value)} 
                      placeholder="Notas adicionales sobre la evolución o reacciones..." 
                      className="min-h-[140px] rounded-2xl bg-background/30 border-none text-xs leading-relaxed" 
                   />
                </div>
             </div>
          </motion.div>
          </div>
       </motion.div>

       {/* Footer Actions */}
       <div className="form-actions fixed bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             <Button variant="outline" onClick={() => navigate('tratamientos')} className="btn-form-secondary flex-1 h-16 rounded-2xl border-white/5 bg-background/50 font-black uppercase tracking-widest text-[10px]">Cerrar</Button>
             <Button 
                disabled={isSubmitting}
                onClick={handleSubmit}
                className="btn-form-primary flex-[2] h-16 rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 text-white font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-orange-600/30 active:scale-[0.98] transition-all"
             >
                {isSubmitting ? <Loader2 className="size-5 animate-spin" /> : (
                   <div className="flex items-center gap-2">
                      <Save className="size-4" />
                      <span>Iniciar Tratamiento</span>
                   </div>
                )}
             </Button>
          </div>
       </div>

       {/* Selection Drawers */}
       <SelectionDrawer
          open={showDiseaseDropdown}
          onOpenChange={setShowDiseaseDropdown}
          title="Diagnóstico Clínico"
          description="Especialidades veterinarias colombófilas."
          showSearch
          options={diseasesList.map(d => ({ value: d, label: d }))}
          selectedValue={disease}
          onSelect={setDisease}
       />
       <SelectionDrawer
          open={showMedicationDropdown}
          onOpenChange={setShowMedicationDropdown}
          title="Vademécum"
          description="Fármacos y vitaminas registradas."
          showSearch
          options={medicationsList.map(m => ({ value: m, label: m }))}
          selectedValue={medication}
          onSelect={(value: string) => {
            setMedication(value);
            // V5 Fase C (P2-2): prefill de retirada del vademécum al elegir
            // medicamento — el criador puede ajustarlo (federación manda).
            // Solo si el campo está vacío o era el prefill anterior: no
            // pisa una cifra que el usuario ya escribió a mano.
            const ficha = findMedicationFicha(value);
            const previous = findMedicationFicha(medication);
            if (ficha && (withdrawalDays === '' || previous?.withdrawalDays === Number(withdrawalDays))) {
              setWithdrawalDays(String(ficha.withdrawalDays));
            }
          }}
       />
       <SelectionDrawer
          open={showFrequencyDropdown}
          onOpenChange={setShowFrequencyDropdown}
          title="Frecuencia de Administración"
          options={frequenciesList.map(f => ({ value: f, label: f }))}
          selectedValue={frequency}
          onSelect={setFrequency}
       />
    </div>
  );
}
