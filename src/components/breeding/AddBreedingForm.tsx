// ============================================
// FORMULARIO DE AGREGAR REPRODUCCIÓN - PalomaGest
// El inicio de un nuevo linaje con diseño "Statify Alpha".
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Heart,
  Egg,
  Users,
  FileText,
  Calendar,
  ChevronRight,
  Sparkles,
  ArrowRight,
  Activity,
  Loader2,
  ShieldAlert,
  Dna,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { SelectionDrawer } from '@/components/ui/selection-drawer';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { fetchAllPages } from '@/lib/list-pages';
import { isOnline } from '@/lib/platform';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';

// ============================================
// Interfaz para paloma elegible
// ============================================
interface EligiblePigeon {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
  birthDate: string | null;
}

const containerVariants = {
  hidden: { opacity: 0, y: 20 },
  visible: { opacity: 1, y: 0, transition: { staggerChildren: 0.1, delayChildren: 0.2 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: { opacity: 1, y: 0 },
};

export function AddBreedingForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [maleId, setMaleId] = useState('');
  const [femaleId, setFemaleId] = useState('');
  const [firstEggDate, setFirstEggDate] = useState('');
  const [secondEggDate, setSecondEggDate] = useState('');
  const [useFosters, setUseFosters] = useState(false);
  const [fosterMaleId, setFosterMaleId] = useState('');
  const [fosterFemaleId, setFosterFemaleId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Selección de palomas ---
  const [eligibleMales, setEligibleMales] = useState<EligiblePigeon[]>([]);
  const [eligibleFemales, setEligibleFemales] = useState<EligiblePigeon[]>([]);
  const [allPigeons, setAllPigeons] = useState<EligiblePigeon[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // --- Modales de Selección ---
  const [showMaleDropdown, setShowMaleDropdown] = useState(false);
  const [showFemaleDropdown, setShowFemaleDropdown] = useState(false);
  const [showFosterMaleDropdown, setShowFosterMaleDropdown] = useState(false);
  const [showFosterFemaleDropdown, setShowFosterFemaleDropdown] = useState(false);

  // ============================================
  // Carga de datos iniciales (sync offline v3.9.0: cache-first)
  // ============================================
  useEffect(() => {
    async function loadEligible() {
      // 1. Espejo local al instante (offline incluido): elegibles = espejo
      //    de palomas activas filtrado por sexo
      try {
        const cachedPigeons = await getCachedRows('pigeons');
        if (cachedPigeons.length > 0) {
          const active = cachedPigeons
            .filter((p) => p.status === 'ACTIVE')
            .map((p) => ({
              id: String(p.id),
              name: String(p.name ?? ''),
              color: String(p.color ?? ''),
              sex: String(p.sex ?? 'UNDEFINED'),
              role: String(p.role ?? 'UNDEFINED'),
              birthDate: (p.birthDate as string | null) ?? null,
            }));
          setEligibleMales(active.filter((p) => p.sex === 'MALE'));
          setEligibleFemales(active.filter((p) => p.sex === 'FEMALE'));
          setAllPigeons(active);
        }
      } catch { /* espejo no disponible: seguir con red */ }

      // 2. Refresco online
      try {
        const [malesRes, femalesRes, allRows] = await Promise.all([
          apiFetch('/api/pigeons/eligible?sex=MALE'),
          apiFetch('/api/pigeons/eligible?sex=FEMALE'),
          // Fase 3 (PG-21): todas las activas por páginas acotadas (cursor)
          fetchAllPages<EligiblePigeon>('/api/pigeons?status=ACTIVE'),
        ]);

        if (malesRes.ok) setEligibleMales(await malesRes.json());
        if (femalesRes.ok) setEligibleFemales(await femalesRes.json());
        setAllPigeons(allRows);
        void cacheRows('pigeons', allRows);
      } catch (error) {
        // Sin red: los elegibles del espejo ya están cargados arriba
        if (isOnline()) toast.error('Error al sincronizar ejemplares disponibles');
        else console.warn('[AddBreedingForm] ejemplares online no disponibles:', error);
      } finally {
        setIsLoading(false);
      }
    }
    loadEligible();
  }, []);

  // v4.3.1 (auditoría): los selectores de nodrizas filtran por SEXO (antes
  // listaban todas las activas) y excluyen a los progenitores biológicos
  // actuales — además la validación del submit impide la misma ave como
  // padre y madre adoptiva
  const fosterMaleOptions = allPigeons.filter((p) => p.sex === 'MALE' && p.id !== maleId && p.id !== femaleId);
  const fosterFemaleOptions = allPigeons.filter((p) => p.sex === 'FEMALE' && p.id !== maleId && p.id !== femaleId);

  const getPigeonName = useCallback((id: string) => {
    const p = [...eligibleMales, ...eligibleFemales, ...allPigeons].find((x) => x.id === id);
    return p ? p.name : '';
  }, [eligibleMales, eligibleFemales, allPigeons]);

  const getPigeonSub = useCallback((id: string) => {
    const p = [...eligibleMales, ...eligibleFemales, ...allPigeons].find((x) => x.id === id);
    return p ? p.color : '';
  }, [eligibleMales, eligibleFemales, allPigeons]);

  // ============================================
  // v4.4.0: detector de consanguinidad (mejora 4)
  // Cuando la pareja biológica está completa, consulta el parentesco
  // al servidor (3 generaciones). NO bloquea el registro: la decisión
  // de cruzar parientes es del criador — la app informa antes.
  // Sin red se omite silenciosamente (el aviso es solo online).
  // Sin setState síncrono en el effect: el resultado guarda la pareja
  // que lo produjo y la vista lo deriva (kinship válido solo si la
  // pareja actual coincide).
  // ============================================
  const [kinship, setKinship] = useState<{
    a: string;
    b: string;
    result: {
      related: boolean;
      relationship: string | null;
      commonAncestors: { id: string; name: string; viaA: string; viaB: string }[];
    };
  } | null>(null);
  // V5 Fase B (P1): COI esperado de la camada de esta pareja — mismo
  // debounce que el parentesco (comparte el trigger de pareja), guarda
  // la pareja que lo produjo y la vista lo deriva (nunca el aviso
  // de una pareja anterior). Online: cálculo de servidor sobre el
  // pedigrí de 5 generaciones; sin red se omite silenciosamente.
  const [pairCoi, setPairCoi] = useState<{
    a: string;
    b: string;
    expectedCoi: number;
    commonAncestors: { id: string; name: string }[];
  } | null>(null);

  useEffect(() => {
    if (!maleId || !femaleId) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await apiFetch(
          `/api/pigeons/kinship?a=${encodeURIComponent(maleId)}&b=${encodeURIComponent(femaleId)}`
        );
        if (res.ok && !cancelled) {
          setKinship({ a: maleId, b: femaleId, result: await res.json() });
        }
      } catch {
        // sin red: sin aviso (el cruce offline se valida contra el espejo)
      }
      // V5 Fase B (P1): COI de la camada — la misma llamada de pareja
      // dispara ambas consultas (mismo debounce, misma cancelación)
      try {
        const coiRes = await apiFetch(
          `/api/genetics/pair?a=${encodeURIComponent(maleId)}&b=${encodeURIComponent(femaleId)}`
        );
        if (coiRes.ok && !cancelled) {
          const json = await coiRes.json();
          setPairCoi({
            a: maleId,
            b: femaleId,
            expectedCoi: json.expectedCoi ?? 0,
            commonAncestors: json.commonAncestors ?? [],
          });
        }
      } catch {
        // sin red: sin número (el aviso de parentesco basta offline)
      }
    }, 400); // debounce: evita ráfagas mientras el usuario cambia la pareja
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [maleId, femaleId]);

  // Derivación: el COI mostrado corresponde SIEMPRE a la pareja actual
  const currentPairCoi =
    pairCoi && pairCoi.a === maleId && pairCoi.b === femaleId ? pairCoi : null;

  // Derivación: el parenteso mostrado corresponde SIEMPRE a la pareja
  // actual (cambiar el macho/hembra no muestra el aviso viejo)
  const currentKinship =
    kinship && kinship.a === maleId && kinship.b === femaleId && kinship.result.related
      ? kinship.result
      : null;


  // ============================================
  // Acción de Guardado
  // ============================================
  const handleSubmit = async () => {
    if (!maleId || !femaleId) {
      toast.error('Selecciona la pareja biológica');
      return;
    }
    if (useFosters && !fosterMaleId && !fosterFemaleId) {
      toast.error('Define al menos un corredor nodriza');
      return;
    }
    // v4.3.1 (auditoría): la misma ave no puede ser padre Y madre adoptiva
    if (useFosters && fosterMaleId && fosterMaleId === fosterFemaleId) {
      toast.error('El padre y la madre adoptiva no pueden ser la misma paloma');
      return;
    }

    setIsSubmitting(true);
    try {
      // Sync offline (v3.9.0): cruce registrable sin red — se aplica local
      // (la pareja se valida contra el espejo) y se sincroniza al reconectar
      const result = await syncMutate('breedings', 'create', {
        data: {
          maleId,
          femaleId,
          firstEggDate: firstEggDate ? new Date(firstEggDate).toISOString() : null,
          secondEggDate: secondEggDate ? new Date(secondEggDate).toISOString() : null,
          useFosters,
          fosterMaleId: useFosters ? (fosterMaleId || null) : null,
          fosterFemaleId: useFosters ? (fosterFemaleId || null) : null,
          notes: notes.trim() || null,
        },
      });

      if (result.ok) {
        toast.success(
          result.queued
            ? 'Linaje guardado offline — se sincronizará al reconectar'
            : 'Linaje registrado exitosamente'
        );
        navigate('reproduccion');
      } else {
        toast.error(result.error || 'Fallo en el registro');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="form-fullscreen fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Background Effects */}
       <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute top-0 right-0 size-[400px] bg-pink-500/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[400px] bg-blue-500/10 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Header Premium */}
       <div className="sticky top-0 z-40 px-5 pt-8 pb-4 bg-background/80 backdrop-blur-xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('reproduccion')}
                  className="size-10 rounded-xl glass-card flex items-center justify-center border border-white/10"
                >
                   <X className="size-5 text-muted-foreground" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Nueva Cría</h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Registro de Linaje</p>
                      <Sparkles className="size-2.5 text-pink-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="flex items-center gap-2 bg-pink-500/10 px-3 py-1.5 rounded-full border border-pink-500/20">
                <Heart className="size-3 text-pink-500 shadow-glow shadow-pink-500" />
                <span className="text-[8px] font-black uppercase text-pink-600 tracking-widest">Módulo 02</span>
             </div>
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-5 py-6 space-y-6 relative z-10"
       >
          {/* Rediseño web (sesión 22): 2 columnas en escritorio */}
          <div className="form-two-col">
          {/* Section: Los Progenitores */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Pareja Biológica</h2>
             <div className="glass-card rounded-[2rem] p-6 space-y-6 relative overflow-hidden group">
                <div className="absolute top-0 right-0 size-32 bg-pink-500/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-pink-500/10 transition-colors" />
                
                <div className="grid grid-cols-1 gap-4">
                   {/* Seleccionar Macho */}
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">♂ Macho Seleccionado</Label>
                      <button 
                         onClick={() => setShowMaleDropdown(true)}
                         className="w-full h-16 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between group hover:border-blue-500/30 transition-all text-left"
                      >
                         <div className="flex items-center gap-4">
                            <div className="size-10 rounded-xl bg-blue-500/10 flex items-center justify-center border border-blue-500/20">
                               <Users className="size-5 text-blue-500" />
                            </div>
                            <div>
                               <p className={`text-sm font-black uppercase tracking-tight ${maleId ? 'text-foreground' : 'text-muted-foreground'}`}>
                                  {maleId ? getPigeonName(maleId) : 'Vincular Macho'}
                               </p>
                               <p className="text-[9px] font-bold text-muted-foreground uppercase">{maleId ? getPigeonSub(maleId) : 'Selección requerida'}</p>
                            </div>
                         </div>
                         <ChevronRight className="size-4 text-muted-foreground/30 group-hover:translate-x-1 transition-transform" />
                      </button>
                   </div>

                   <div className="flex justify-center -my-2 relative z-10">
                      <div className="size-8 rounded-full bg-background border border-white/5 flex items-center justify-center text-pink-500/30">
                         <Heart className="size-4" />
                      </div>
                   </div>

                   {/* Seleccionar Hembra */}
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">♀ Hembra Seleccionada</Label>
                      <button
                         onClick={() => setShowFemaleDropdown(true)}
                         className="w-full h-16 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between group hover:border-pink-500/30 transition-all text-left"
                      >
                         <div className="flex items-center gap-4">
                            <div className="size-10 rounded-xl bg-pink-500/10 flex items-center justify-center border border-pink-500/20">
                               <Users className="size-5 text-pink-500" />
                            </div>
                            <div>
                               <p className={`text-sm font-black uppercase tracking-tight ${femaleId ? 'text-foreground' : 'text-muted-foreground'}`}>
                                  {femaleId ? getPigeonName(femaleId) : 'Vincular Hembra'}
                               </p>
                               <p className="text-[9px] font-bold text-muted-foreground uppercase">{femaleId ? getPigeonSub(femaleId) : 'Selección requerida'}</p>
                            </div>
                         </div>
                         <ChevronRight className="size-4 text-muted-foreground/30 group-hover:translate-x-1 transition-transform" />
                      </button>
                   </div>
                </div>

                {/* v4.4.0: aviso de consanguinidad — informa, no bloquea.
                    V5 Fase B: además del parentesco, el COI esperado de
                    la camada (dato cuantificado sobre 5 generaciones). */}
                {currentKinship && (
                  <div className="rounded-2xl bg-amber-500/10 border border-amber-500/25 p-4 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-500 flex items-center gap-2">
                      <ShieldAlert className="size-3.5" /> Parentesco detectado
                    </p>
                    <p className="text-xs font-bold text-foreground/90">
                      {getPigeonName(maleId)} y {getPigeonName(femaleId)} son {currentKinship.relationship}.
                    </p>
                    {currentKinship.commonAncestors.length > 0 && (
                      <div className="space-y-1">
                        {currentKinship.commonAncestors.slice(0, 3).map((a) => (
                          <p key={a.id} className="text-[10px] text-muted-foreground leading-snug">
                            · <span className="font-bold text-foreground/80">{a.name}</span> — {a.viaA} de uno y {a.viaB} del otro
                          </p>
                        ))}
                        {currentKinship.commonAncestors.length > 3 && (
                          <p className="text-[10px] text-muted-foreground">
                            y {currentKinship.commonAncestors.length - 3} más…
                          </p>
                        )}
                      </div>
                    )}
                    <p className="text-[9px] text-muted-foreground/70 leading-relaxed">
                      Puedes registrar el cruce igual: el aviso te permite decidir con la
                      genealogía a la vista. La consanguinidad controlada es práctica común
                      en colombicultura.
                    </p>
                  </div>
                )}

                {/* V5 Fase B (P1): COI esperado de la camada — número
                    cuantificado junto al aviso de parentesco. Online
                    (cálculo de servidor); silencioso sin red. */}
                {currentPairCoi && currentPairCoi.a === maleId && currentPairCoi.b === femaleId && (
                  <div className="rounded-2xl bg-pink-500/10 border border-pink-500/25 p-4 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-pink-500 flex items-center gap-2">
                      <Dna className="size-3.5" /> COI esperado de la camada
                    </p>
                    <div className="flex items-baseline gap-2">
                      <span className={`text-xl font-black leading-none ${
                        currentPairCoi.expectedCoi >= 0.125
                          ? 'text-red-500'
                          : currentPairCoi.expectedCoi >= 0.0625
                          ? 'text-amber-500'
                          : 'text-green-500'
                      }`}>
                        {(currentPairCoi.expectedCoi * 100).toFixed(2)}%
                      </span>
                      <span className="text-[9px] font-bold uppercase text-muted-foreground">
                        sobre el pedigrí de 5 generaciones
                      </span>
                    </div>
                    {currentPairCoi.expectedCoi > 0 && currentPairCoi.commonAncestors.length === 0 && (
                      <p className="text-[10px] text-muted-foreground leading-snug">
                        Parentesco por ascendiente directo (uno es ancestro del otro).
                      </p>
                    )}
                    <p className="text-[9px] text-muted-foreground/70 leading-relaxed">
                      Orientación: &lt; 6.25 % abierto · 6.25–12.5 % línea de cría · &gt; 12.5 % alto.
                      El planificador de cruces ordena todas las parejas por este número.
                    </p>
                  </div>
                )}
             </div>
          </motion.div>

          {/* Section: Ciclo de Incubación */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Ciclo de Incubación</h2>
             <div className="glass-card rounded-[2rem] p-6 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Egg className="size-2.5 text-amber-500" /> 1er Huevo
                      </Label>
                      <Input 
                        type="date" 
                        value={firstEggDate} 
                        onChange={e => setFirstEggDate(e.target.value)}
                        className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                      />
                   </div>
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Egg className="size-2.5 text-amber-500" /> 2do Huevo
                      </Label>
                      <Input 
                        type="date" 
                        value={secondEggDate} 
                        onChange={e => setSecondEggDate(e.target.value)}
                        className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                      />
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Section: Nodrizas (Optional) */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center justify-between px-1">
                <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground">Sistema de Nodrizas</h2>
                <Switch checked={useFosters} onCheckedChange={setUseFosters} />
             </div>
             
             <AnimatePresence>
                {useFosters && (
                  <motion.div 
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="glass-card rounded-[2rem] p-6 space-y-4 overflow-hidden"
                  >
                     <div className="p-3 bg-violet-500/5 rounded-xl border border-violet-500/10 mb-2">
                        <p className="text-[8px] font-black uppercase text-violet-500 leading-relaxed italic">
                           Los huevos serán incubados por otra pareja, liberando a los padres biológicos.
                        </p>
                     </div>

                     <div className="grid grid-cols-1 gap-3">
                        <button 
                           onClick={() => setShowFosterMaleDropdown(true)}
                           className="w-full h-14 px-4 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between group hover:border-violet-500/20 transition-all text-left"
                        >
                           <div className="flex items-center gap-3">
                              <Users className="size-4 text-violet-400" />
                              <p className="text-[11px] font-black uppercase truncate tracking-tight text-foreground/80">
                                 {fosterMaleId ? getPigeonName(fosterMaleId) : 'Macho Corredor'}
                              </p>
                           </div>
                           <ChevronRight className="size-3 text-muted-foreground/30" />
                        </button>

                        <button 
                           onClick={() => setShowFosterFemaleDropdown(true)}
                           className="w-full h-14 px-4 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between group hover:border-violet-500/20 transition-all text-left"
                        >
                           <div className="flex items-center gap-3">
                              <Users className="size-4 text-violet-400" />
                              <p className="text-[11px] font-black uppercase truncate tracking-tight text-foreground/80">
                                 {fosterFemaleId ? getPigeonName(fosterFemaleId) : 'Hembra Corredora'}
                              </p>
                           </div>
                           <ChevronRight className="size-3 text-muted-foreground/30" />
                        </button>
                     </div>
                  </motion.div>
                )}
             </AnimatePresence>
          </motion.div>

          {/* Section: Observaciones (a lo ancho en escritorio) */}
          <motion.div variants={itemVariants} className="space-y-4 form-col-span-2">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Bitácora de Linaje</h2>
             <div className="glass-card rounded-[2rem] p-6">
                <Textarea 
                   value={notes}
                   onChange={e => setNotes(e.target.value)}
                   placeholder="Anota detalles especiales sobre este cruce o el estado de los huevos..."
                   className="min-h-[120px] rounded-2xl bg-background/50 border-none text-xs leading-relaxed"
                />
             </div>
          </motion.div>
          </div>
       </motion.div>

       {/* Footer Actions */}
       <div className="form-actions fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             <Button 
               variant="outline" 
               className="btn-form-secondary flex-1 h-16 rounded-2xl border-white/5 bg-background/50 font-black uppercase tracking-widest text-[10px]"
               onClick={() => navigate('reproduccion')}
             >
                Descartar
             </Button>
             <Button 
               disabled={isSubmitting || isLoading}
               onClick={handleSubmit}
               className="btn-form-primary flex-[2] h-16 rounded-2xl bg-gradient-to-r from-pink-600 to-rose-600 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-pink-600/20 active:scale-[0.98] transition-all group"
             >
                {isSubmitting ? <Loader2 className="size-5 animate-spin" /> : (
                  <div className="flex items-center gap-2">
                     <Save className="size-4" />
                     <span>Registrar Linaje</span>
                  </div>
                )}
             </Button>
          </div>
       </div>

       {/* Selection Drawers */}
       <SelectionDrawer
          open={showMaleDropdown}
          onOpenChange={setShowMaleDropdown}
          title="Vincular Macho"
          description="Selecciona el padre biológico para este nuevo cruce."
          showSearch
          options={eligibleMales.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={maleId}
          onSelect={setMaleId}
       />
       <SelectionDrawer
          open={showFemaleDropdown}
          onOpenChange={setShowFemaleDropdown}
          title="Vincular Hembra"
          description="Selecciona la madre biológica para este nuevo cruce."
          showSearch
          options={eligibleFemales.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={femaleId}
          onSelect={setFemaleId}
       />
       <SelectionDrawer
          open={showFosterMaleDropdown}
          onOpenChange={setShowFosterMaleDropdown}
          title="Macho Corredor"
          description="Palomo que se encargará de la incubación."
          showSearch
          options={fosterMaleOptions.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={fosterMaleId}
          onSelect={setFosterMaleId}
       />
       <SelectionDrawer
          open={showFosterFemaleDropdown}
          onOpenChange={setShowFosterFemaleDropdown}
          title="Hembra Corredora"
          description="Paloma que se encargará de la incubación."
          showSearch
          options={fosterFemaleOptions.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={fosterFemaleId}
          onSelect={setFosterFemaleId}
       />
    </div>
  );
}
