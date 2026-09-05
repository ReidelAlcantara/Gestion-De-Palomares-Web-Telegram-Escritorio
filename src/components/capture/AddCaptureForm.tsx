// ============================================
// FORMULARIO DE AGREGAR CAPTURA - PalomaGest
// Registro de éxito cinegético con diseño "Statify Alpha".
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Target,
  Palette,
  Calendar,
  Clock,
  CloudSun,
  FileText,
  Tag,
  ChevronRight,
  Sparkles,
  Search,
  Wind,
  Loader2,
  Activity,
  Box,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { SelectionDrawer } from '@/components/ui/selection-drawer';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender } from '@/lib/age-calculator';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';

// ============================================
// Opciones de configuración
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho', color: 'blue' },
  { value: 'FEMALE', label: '♀ Hembra', color: 'pink' },
  { value: 'UNDEFINED', label: '? Pendiente', color: 'neutral' },
];

const WEATHER_OPTIONS = [
  { label: 'Soleado', icon: Sparkles },
  { label: 'Nublado', icon: CloudSun },
  { label: 'Lluvioso', icon: Activity },
  { label: 'Ventoso', icon: Wind },
  { label: 'Cubierto', icon: Box },
];

// Cache simple de catálogos configurables (pequeños, localStorage)
function writeListsCache(key: 'colors' | 'breeds', value: string[]): void {
  try {
    const raw = localStorage.getItem('palomagest-lists-cache');
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[key] = value;
    localStorage.setItem('palomagest-lists-cache', JSON.stringify(parsed));
  } catch { /* sin espacio: ignorar */ }
}

interface ExistingPigeon {
  id: string;
  name: string;
  role: string;
  sex: string;
  color: string;
  photo: string | null;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0 },
};

export function AddCaptureForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [capturerPigeonId, setCapturerPigeonId] = useState('');
  const [capturedName, setCapturedName] = useState('');
  const [ringNumber, setRingNumber] = useState('');
  const [capturedColor, setCapturedColor] = useState('');
  const [capturedSex, setCapturedSex] = useState<string>('UNDEFINED');
  const [capturedBreed, setCapturedBreed] = useState('');
  const [captureDate, setCaptureDate] = useState(new Date().toISOString().split('T')[0]);
  const [captureTime, setCaptureTime] = useState(new Date().toTimeString().slice(0, 5));
  const [weatherConditions, setWeatherConditions] = useState('');
  const [observations, setObservations] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Listas ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);

  // --- Modales ---
  const [showCapturerDropdown, setShowCapturerDropdown] = useState(false);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showWeatherDropdown, setShowWeatherDropdown] = useState(false);

  useEffect(() => {
    async function loadData() {
      // Cache-first (sync offline v3.8.0): catálogos en localStorage y
      // palomas en el espejo local — permite registrar capturas sin red
      try {
        const cached = localStorage.getItem('palomagest-lists-cache');
        if (cached) {
          const parsed = JSON.parse(cached);
          if (Array.isArray(parsed.colors) && parsed.colors.length) setColorOptions(parsed.colors);
          if (Array.isArray(parsed.breeds) && parsed.breeds.length) setBreedOptions(parsed.breeds);
        }
      } catch { /* cache corrupta: ignorar */ }
      try {
        const cachedPigeons = await getCachedRows('pigeons');
        if (cachedPigeons.length > 0) {
          setExistingPigeons(
            cachedPigeons
              .filter((p) => p.status === 'ACTIVE')
              .map((p) => ({
                id: String(p.id),
                name: String(p.name ?? ''),
                role: String(p.role ?? 'UNDEFINED'),
                sex: String(p.sex ?? 'UNDEFINED'),
                color: String(p.color ?? ''),
                photo: (p.photo as string | null) ?? null,
              }))
          );
        }
      } catch { /* espejo no disponible: seguir con red */ }

      try {
        const [colorsRes, breedsRes, pigeonsRes] = await Promise.all([
          apiFetch('/api/configurable-lists?type=colors'),
          apiFetch('/api/configurable-lists?type=breeds'),
          apiFetch('/api/pigeons?status=ACTIVE'),
        ]);
        if (colorsRes.ok) {
          const v = await colorsRes.json();
          setColorOptions(v);
          writeListsCache('colors', v);
        }
        if (breedsRes.ok) {
          const v = await breedsRes.json();
          setBreedOptions(v);
          writeListsCache('breeds', v);
        }
        if (pigeonsRes.ok) {
          const rows = await pigeonsRes.json();
          setExistingPigeons(rows);
          void cacheRows('pigeons', rows);
        }
      } catch (error) {
        // Sin red: ya se cargaron los catálogos/palomas locales arriba
        console.warn('[AddCaptureForm] catálogos online no disponibles:', error);
      }
    }
    loadData();
  }, []);

  const sortedPigeons = [...existingPigeons].sort((a, b) => {
    const isSeductorA = a.role === 'SEDUCTOR' || a.role.toLowerCase().includes('seduct');
    const isSeductorB = b.role === 'SEDUCTOR' || b.role.toLowerCase().includes('seduct');
    if (isSeductorA && !isSeductorB) return -1;
    if (!isSeductorA && isSeductorB) return 1;
    return a.name.localeCompare(b.name);
  });

  const selectedPigeon = existingPigeons.find((p) => p.id === capturerPigeonId);

  const handleSubmit = async () => {
    if (!capturerPigeonId || !capturedName.trim() || !capturedColor.trim()) {
      toast.error('Completa los campos obligatorios (*)');
      return;
    }
    setIsSubmitting(true);
    try {
      // Sync offline (v3.8.0): registro en campo sin datos móviles —
      // se guarda local y se sincroniza al reconectar
      const result = await syncMutate('captures', 'create', {
        data: {
          capturerPigeonId,
          capturedName: capturedName.trim(),
          ringNumber: ringNumber.trim() || null,
          capturedColor: capturedColor.trim(),
          capturedSex,
          capturedBreed: capturedBreed.trim() || null,
          captureDate: new Date(captureDate).toISOString(),
          captureTime: captureTime || null,
          weatherConditions: weatherConditions || null,
          observations: observations.trim() || null,
        },
      });
      if (result.ok) {
        toast.success(
          result.queued
            ? `Captura de "${capturedName.trim()}" guardada offline — se sincronizará al reconectar`
            : `Captura de "${capturedName.trim()}" exitosa`
        );
        navigate('capturas');
      } else {
        toast.error(result.error || 'Error al procesar el registro');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Aura Background */}
       <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-50">
          <div className="absolute top-0 right-0 size-[400px] bg-cyan-600/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[400px] bg-teal-600/10 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Header Refinado */}
       <div className="sticky top-0 z-40 px-5 pt-8 pb-4 bg-background/80 backdrop-blur-xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('capturas')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10"
                >
                   <X className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Nueva Captura</h1>
                   <div className="flex items-center gap-2">
                       <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Módulo de Éxito</p>
                       <Target className="size-2.5 text-cyan-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="bg-cyan-500/10 px-3 py-1.5 rounded-full border border-cyan-500/20">
                <span className="text-[8px] font-black uppercase text-cyan-600 tracking-widest">Módulo 03</span>
             </div>
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-5 py-6 space-y-6 relative z-10"
       >
          {/* Section: El Seductor */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Palomo Seductor</h2>
             <div className="glass-card rounded-[2.5rem] p-6 relative overflow-hidden group">
                <div className="absolute top-0 right-0 size-32 bg-cyan-500/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-cyan-500/10 transition-colors" />
                
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Seleccionar Ejemplar Directo</Label>
                   <button 
                      onClick={() => setShowCapturerDropdown(true)}
                      className="w-full h-16 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between group hover:border-cyan-500/30 transition-all text-left"
                   >
                      <div className="flex items-center gap-4">
                         <div className="size-10 rounded-xl bg-cyan-500/10 flex items-center justify-center border border-cyan-500/20">
                            <Target className="size-5 text-cyan-500" />
                         </div>
                         <div>
                            <p className={`text-sm font-black uppercase tracking-tight ${capturerPigeonId ? 'text-foreground' : 'text-muted-foreground'}`}>
                               {capturerPigeonId ? selectedPigeon?.name : 'Vincular Seductor'}
                            </p>
                            <p className="text-[9px] font-bold text-muted-foreground uppercase">{capturerPigeonId ? conditionRoleGender(selectedPigeon?.role || '', selectedPigeon?.sex || '') : 'Requerido para el registro'}</p>
                         </div>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground/30 group-hover:translate-x-1 transition-transform" />
                   </button>
                </div>
             </div>
          </motion.div>

          {/* Section: Datos de la Captura */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Ejemplar Capturado</h2>
             <div className="glass-card rounded-[2.5rem] p-6 space-y-6">
                
                {/* Nombre y Anilla */}
                <div className="grid grid-cols-1 gap-4">
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre / Alias</Label>
                      <Input 
                        value={capturedName} 
                        onChange={e => setCapturedName(e.target.value)}
                        placeholder="Ej: La Zurita"
                        className="h-14 rounded-2xl bg-background/50 border-white/5 font-bold px-5" 
                      />
                   </div>
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Tag className="size-2.5" /> Número de Anilla (Opcional)
                      </Label>
                      <Input 
                        value={ringNumber} 
                        onChange={e => setRingNumber(e.target.value)}
                        placeholder="Ej: 2024-PG-001"
                        className="h-14 rounded-2xl bg-background/50 border-white/5 font-bold px-5" 
                      />
                   </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                   {/* Color Selector */}
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Coloración</Label>
                      <button 
                        onClick={() => setShowColorDropdown(true)}
                        className="w-full h-12 px-4 rounded-xl bg-background/50 border border-white/5 flex items-center justify-between text-xs font-bold uppercase tracking-tight"
                      >
                         <span className={capturedColor ? 'text-foreground' : 'text-muted-foreground'}>{capturedColor || 'Seleccionar'}</span>
                         <Palette className="size-3 text-muted-foreground/50" />
                      </button>
                   </div>
                   {/* Raza Selector */}
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Raza</Label>
                      <button 
                         onClick={() => setShowBreedDropdown(true)}
                         className="w-full h-12 px-4 rounded-xl bg-background/50 border border-white/5 flex items-center justify-between text-xs font-bold uppercase tracking-tight"
                      >
                         <span className={capturedBreed ? 'text-foreground' : 'text-muted-foreground'}>{capturedBreed || 'General'}</span>
                         <Box className="size-3 text-muted-foreground/50" />
                      </button>
                   </div>
                </div>

                {/* Sexo Selector */}
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Sexo del Ejemplar</Label>
                   <div className="grid grid-cols-3 gap-2">
                      {SEX_OPTIONS.map((opt) => (
                         <motion.button
                           key={opt.value}
                           whileTap={{ scale: 0.95 }}
                           onClick={() => setCapturedSex(opt.value)}
                           className={`
                             h-12 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all
                             ${capturedSex === opt.value 
                               ? 'bg-cyan-500 text-white border-cyan-400 shadow-lg shadow-cyan-500/20' 
                               : 'bg-background/50 border-white/5 text-muted-foreground hover:border-white/10'
                             }
                           `}
                         >
                            {opt.label}
                         </motion.button>
                      ))}
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Section: Contexto de la Captura */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Momento y Clima</h2>
             <div className="glass-card rounded-[2.5rem] p-6 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Calendar className="size-2.5" /> Fecha
                      </Label>
                      <Input 
                        type="date" 
                        value={captureDate} 
                        onChange={e => setCaptureDate(e.target.value)}
                        className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                      />
                   </div>
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                         <Clock className="size-2.5" /> Hora
                      </Label>
                      <Input 
                        type="time" 
                        value={captureTime} 
                        onChange={e => setCaptureTime(e.target.value)}
                        className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                      />
                   </div>
                </div>

                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Condiciones Atmosféricas</Label>
                   <button 
                      onClick={() => setShowWeatherDropdown(true)}
                      className="w-full h-14 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between group hover:border-cyan-500/30 transition-all text-left"
                   >
                      <div className="flex items-center gap-4">
                         <CloudSun className="size-5 text-cyan-500/50" />
                         <span className="text-xs font-black uppercase tracking-tight text-foreground/80">{weatherConditions || 'No especificado'}</span>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground/30" />
                   </button>
                </div>
             </div>
          </motion.div>

          {/* Section: Observaciones */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Relato de la Captura</h2>
             <div className="glass-card rounded-[2.5rem] p-6">
                <Textarea 
                   value={observations}
                   onChange={e => setObservations(e.target.value)}
                   placeholder="Describe cómo ocurrió la captura, comportamiento del seductor, etc..."
                   className="min-h-[140px] rounded-2xl bg-background/50 border-none text-xs leading-relaxed"
                />
             </div>
          </motion.div>
       </motion.div>

       {/* Footer Actions */}
       <div className="fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             <Button 
               variant="outline" 
               className="flex-1 h-16 rounded-2xl border-white/5 bg-background/50 font-black uppercase tracking-widest text-[10px]"
               onClick={() => navigate('capturas')}
             >
                Cancelar
             </Button>
             <Button 
               disabled={isSubmitting}
               onClick={handleSubmit}
               className="flex-[2] h-16 rounded-2xl bg-gradient-to-r from-cyan-600 to-teal-600 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-cyan-600/20 active:scale-[0.98] transition-all group"
             >
                {isSubmitting ? <Loader2 className="size-5 animate-spin" /> : (
                  <div className="flex items-center gap-2">
                     <Save className="size-4" />
                     <span>Registrar Éxito</span>
                  </div>
                )}
             </Button>
          </div>
       </div>

       {/* Selection Drawers */}
       <SelectionDrawer
          open={showCapturerDropdown}
          onOpenChange={setShowCapturerDropdown}
          title="Vincular Seductor"
          description="Selecciona la paloma que realizó la captura."
          showSearch
          options={sortedPigeons.map((p) => ({ 
             value: p.id, 
             label: `${p.name} (${p.color})`,
             description: conditionRoleGender(p.role, p.sex)
          }))}
          selectedValue={capturerPigeonId}
          onSelect={setCapturerPigeonId}
       />

       <SelectionDrawer
          open={showColorDropdown}
          onOpenChange={setShowColorDropdown}
          title="Coloración"
          description="Define el plumaje dominante."
          showSearch
          options={colorOptions.map(c => ({ value: c, label: c }))}
          selectedValue={capturedColor}
          onSelect={setCapturedColor}
          emptyMessage="Cualquier color es válido"
       />

       <SelectionDrawer
          open={showBreedDropdown}
          onOpenChange={setShowBreedDropdown}
          title="Raza del Ejemplar"
          showSearch
          options={breedOptions.map(b => ({ value: b, label: b }))}
          selectedValue={capturedBreed}
          onSelect={setCapturedBreed}
       />

       <SelectionDrawer
          open={showWeatherDropdown}
          onOpenChange={setShowWeatherDropdown}
          title="Climatología"
          options={WEATHER_OPTIONS.map(w => ({ value: w.label, label: w.label }))}
          selectedValue={weatherConditions}
          onSelect={setWeatherConditions}
       />
    </div>
  );
}
