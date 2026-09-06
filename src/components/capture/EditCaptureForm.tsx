// ============================================
// FORMULARIO DE EDITAR CAPTURA - PalomaGest
// Edición de un registro de captura con diseño "Statify Alpha".
//
// Sync offline (v3.10.0): misma mecánica que AddCaptureForm —
// syncMutate('captures', 'update') escribe en el espejo local y,
// si no hay red, deja la operación en el outbox (FIFO) para el
// próximo reintento de sincronización. El servidor valida la
// whitelist de edición (idéntica a la del REST) al aplicar la op.
//
// La captura se carga desde el espejo local (getCachedRows): la
// edición abre instantáneo y sin datos móviles.
// ============================================
'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  X,
  Save,
  Target,
  Palette,
  Calendar,
  Clock,
  CloudSun,
  Tag,
  ChevronRight,
  Sparkles,
  Loader2,
  Activity,
  Box,
  Wind,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { SelectionDrawer } from '@/components/ui/selection-drawer';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender } from '@/lib/age-calculator';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { syncMutate, getCachedRows, getCachedRow, cacheRows } from '@/lib/sync/engine';

// ============================================
// Opciones de configuración (mismas que AddCaptureForm)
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
function readListsCache(key: 'colors' | 'breeds'): string[] {
  try {
    const raw = localStorage.getItem('palomagest-lists-cache');
    const parsed = raw ? JSON.parse(raw) : {};
    return Array.isArray(parsed[key]) ? parsed[key] : [];
  } catch {
    return [];
  }
}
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

export function EditCaptureForm() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedCaptureId = useAppStore((s) => s.selectedCaptureId);
  const goBack = useAppStore((s) => s.goBack);

  // --- Estado del formulario (se hidrata desde el espejo local) ---
  const [captureNotFound, setCaptureNotFound] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [capturerPigeonId, setCapturerPigeonId] = useState('');
  const [capturedName, setCapturedName] = useState('');
  const [ringNumber, setRingNumber] = useState('');
  const [capturedColor, setCapturedColor] = useState('');
  const [capturedSex, setCapturedSex] = useState<string>('UNDEFINED');
  const [capturedBreed, setCapturedBreed] = useState('');
  const [captureDate, setCaptureDate] = useState(new Date().toISOString().split('T')[0]);
  const [captureTime, setCaptureTime] = useState('');
  const [weatherConditions, setWeatherConditions] = useState('');
  const [observations, setObservations] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Listas ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);

  // --- Modales ---
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showWeatherDropdown, setShowWeatherDropdown] = useState(false);

  // Carga inicial: captura desde el espejo local (instantáneo, offline OK)
  // + catálogos en localStorage + palomas del espejo
  useEffect(() => {
    async function loadData() {
      if (!selectedCaptureId) {
        setCaptureNotFound(true);
        return;
      }

      setColorOptions(readListsCache('colors'));
      setBreedOptions(readListsCache('breeds'));

      try {
        const [capture, pigeonRows] = await Promise.all([
          getCachedRow('captures', selectedCaptureId),
          getCachedRows('pigeons'),
        ]);

        if (!capture) {
          setCaptureNotFound(true);
          return;
        }

        // Hidratar el formulario con los datos actuales (fecha ISO → YYYY-MM-DD)
        setCapturerPigeonId(String(capture.capturerPigeonId ?? ''));
        setCapturedName(String(capture.capturedName ?? ''));
        setRingNumber((capture.ringNumber as string | null) ?? '');
        setCapturedColor(String(capture.capturedColor ?? ''));
        setCapturedSex(String(capture.capturedSex ?? 'UNDEFINED'));
        setCapturedBreed((capture.capturedBreed as string | null) ?? '');
        const dateStr = String(capture.captureDate ?? '');
        setCaptureDate(dateStr ? new Date(dateStr).toISOString().split('T')[0] : new Date().toISOString().split('T')[0]);
        setCaptureTime((capture.captureTime as string | null) ?? '');
        setWeatherConditions((capture.weatherConditions as string | null) ?? '');
        setObservations((capture.observations as string | null) ?? '');

        if (pigeonRows.length > 0) {
          setExistingPigeons(
            pigeonRows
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
      } catch {
        setCaptureNotFound(true);
        return;
      }
      setHydrated(true);

      // Refresco online de catálogos y palomas (best effort)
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
      } catch { /* sin red: los catálogos locales ya están arriba */ }
    }
    loadData();
  }, [selectedCaptureId]);

  const selectedPigeon = existingPigeons.find((p) => p.id === capturerPigeonId);

  const handleSubmit = async () => {
    if (!selectedCaptureId) return;
    if (!capturedName.trim() || !capturedColor.trim()) {
      toast.error('Completa los campos obligatorios (*)');
      return;
    }
    setIsSubmitting(true);
    try {
      // Sync offline (v3.10.0): edición sin red → outbox FIFO; con red →
      // espejo local + push inmediato. Whitelist de update en el servidor
      // (mismos campos editables que el REST PUT: sin reasignar captora).
      const result = await syncMutate('captures', 'update', {
        id: selectedCaptureId,
        data: {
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
            ? 'Cambios guardados offline — se sincronizarán al reconectar'
            : 'Captura actualizada'
        );
        navigate('capturas-detail');
      } else {
        toast.error(result.error || 'Error al guardar los cambios');
      }
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Captura no encontrada en el espejo local
  if (captureNotFound) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-background p-6">
        <div className="text-center space-y-4">
          <div className="size-20 rounded-3xl bg-neutral-900 border border-white/5 flex items-center justify-center mx-auto opacity-30">
            <Target className="size-10" />
          </div>
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">
            Registro no encontrado
          </p>
          <Button variant="outline" onClick={goBack} className="rounded-full h-10 px-6 border-white/10 text-[10px] font-black uppercase tracking-widest">
            Regresar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Aura Background */}
       <div className="fixed inset-0 pointer-events-none overflow-hidden opacity-50">
          <div className="absolute top-0 right-0 size-[400px] bg-cyan-600/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[400px] bg-teal-600/10 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Header */}
       <div className="sticky top-0 z-40 px-5 pt-8 pb-4 bg-background/80 backdrop-blur-xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('capturas-detail')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10"
                >
                   <X className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Editar Captura</h1>
                   <div className="flex items-center gap-2">
                       <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Módulo de Éxito</p>
                       <Target className="size-2.5 text-cyan-500 animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="bg-cyan-500/10 px-3 py-1.5 rounded-full border border-cyan-500/20">
                <span className="text-[8px] font-black uppercase text-cyan-600 tracking-widest">Editar</span>
             </div>
          </div>
       </div>

       <motion.div
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-5 py-6 space-y-6 relative z-10"
       >
          {/* Section: El Seductor (solo lectura: la paloma captora no se
              reasigna tras crear — misma regla que el REST PUT) */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Palomo Seductor</h2>
             <div className="glass-card rounded-[2.5rem] p-6 relative overflow-hidden group">
                <div className="absolute top-0 right-0 size-32 bg-cyan-500/5 rounded-full blur-3xl -mr-16 -mt-16 group-hover:bg-cyan-500/10 transition-colors" />

                <div className="flex items-center gap-4">
                   <div className="size-12 rounded-xl bg-cyan-500/10 flex items-center justify-center border border-cyan-500/20 shrink-0">
                      <Target className="size-5 text-cyan-500" />
                   </div>
                   <div className="min-w-0">
                      <p className="text-sm font-black uppercase tracking-tight text-foreground truncate">
                         {capturerPigeonId ? selectedPigeon?.name || '—' : '—'}
                      </p>
                      <p className="text-[9px] font-bold text-muted-foreground uppercase">
                         {capturerPigeonId ? conditionRoleGender(selectedPigeon?.role || '', selectedPigeon?.sex || '') : 'No asignado'}
                      </p>
                   </div>
                   <Badge className="ml-auto bg-cyan-500/10 text-cyan-500 border-none text-[8px] font-black uppercase shrink-0">Fijo</Badge>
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
               onClick={() => navigate('capturas-detail')}
             >
                Cancelar
             </Button>
             <Button
               disabled={isSubmitting || !hydrated}
               onClick={handleSubmit}
               className="flex-[2] h-16 rounded-2xl bg-gradient-to-r from-cyan-600 to-teal-600 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-cyan-600/20 active:scale-[0.98] transition-all group"
             >
                {isSubmitting ? <Loader2 className="size-5 animate-spin" /> : (
                  <div className="flex items-center gap-2">
                     <Save className="size-4" />
                     <span>Guardar Cambios</span>
                  </div>
                )}
             </Button>
          </div>
       </div>

       {/* Selection Drawers (el seductor NO se reasigna: regla REST) */}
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
