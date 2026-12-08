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
  Flag,
  Wind,
  Users,
  Tag,
  ChevronRight,
  Sparkles,
  Search,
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
import { fetchAllPages } from '@/lib/list-pages';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';
// V5 Fase D (P3): la lista cerrada de direcciones del viento viene del
// motor de velocidad (misma fuente que la validación del servidor)
import { WIND_DIRECTIONS } from '@/lib/speed';
// V5 Fase A (P8-1): modo cuidador — registro DIRECTO online contra el
// palomar del dueño (loftFetch inyecta el header de contexto). El
// outbox offline NO se usa en este modo: syncMutate encolaría la captura
// a nombre del propio cuidador (el sync no conoce el contexto).
import { useLoftContextStore, loftFetch } from '@/lib/loft-context-store';
import { loadCatalogOptions } from '@/lib/sync/catalog';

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

// (v4.1.0 Fase C1) la caché de catálogos vive en el módulo central
// src/lib/sync/catalog.ts (espejo → localStorage → REST)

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
  // V5 Fase A (P8-1): contexto de cuidador activo (registro a nombre
  // del palomar del dueño, online declarado)
  const activeLoft = useLoftContextStore((s) => s.activeLoft);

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

  // --- V5 Fase D (P3): jornada, rival y clima pro ---
  const [roundId, setRoundId] = useState('');
  const [rival, setRival] = useState('');
  const [windDirection, setWindDirection] = useState('');
  const [windSpeedKmh, setWindSpeedKmh] = useState('');
  const [temperatureC, setTemperatureC] = useState('');

  // --- Listas ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);
  // Jornadas ABIERTAS del usuario (mirror + REST — la captura se anota a
  // su jornada y la velocidad nace sola con distancia y hora de suelta)
  const [openRounds, setOpenRounds] = useState<Array<{
    id: string;
    number: number;
    date: string;
    releasePoint: string | null;
    distanceKm: number | null;
  }>>([]);

  // --- Modales ---
  const [showCapturerDropdown, setShowCapturerDropdown] = useState(false);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showWeatherDropdown, setShowWeatherDropdown] = useState(false);
  const [showRoundDropdown, setShowRoundDropdown] = useState(false);
  const [showWindDropdown, setShowWindDropdown] = useState(false);

  useEffect(() => {
    async function loadData() {
      // Catálogos cache-first (Fase C1 v4.1.0): colores/razas siguen
      // siendo los del propio usuario (solo sugerencias de texto).
      try {
        const [colorsV, breedsV] = await Promise.all([
          loadCatalogOptions('colors'),
          loadCatalogOptions('breeds'),
        ]);
        if (colorsV.length > 0) setColorOptions(colorsV);
        if (breedsV.length > 0) setBreedOptions(breedsV);
      } catch { /* catálogos no disponibles: seguir con red */ }

      // V5 Fase D (P3): jornadas ABIERTAS para anotar la captura —
      // espejo local primero (offline: la lista ya sincronizada) y
      // refresco online del selector. En modo cuidador el selector
      // queda deshabilitado (la jornada es del dueño, gestión de gabinete).
      if (!useLoftContextStore.getState().activeLoft) {
        try {
          const roundRows = await getCachedRows('rounds');
          const open = roundRows.filter((r) => String(r.status ?? 'OPEN') === 'OPEN');
          if (open.length > 0) {
            setOpenRounds(open.map((r) => ({
              id: String(r.id),
              number: Number(r.number ?? 1),
              date: String(r.date ?? ''),
              releasePoint: (r.releasePoint as string | null) ?? null,
              distanceKm: (r.distanceKm as number | null) ?? null,
            })));
          }
        } catch { /* espejo no disponible */ }
        try {
          const rows = await fetchAllPages<{
            id: string;
            number: number;
            date: string;
            releasePoint: string | null;
            distanceKm: number | null;
          }>('/api/rounds?status=OPEN');
          setOpenRounds(rows);
        } catch { /* sin red: espejo */ }
      }

      // V5 Fase A (P8-1): MODO CUIDADOR — las captoras son las palomas
      // ACTIVAS del palomar del DUEÑO (GET /api/pigeons con header de
      // contexto, online). NO se cachean en el espejo Dexie del cuidador
      // (privacy: los datos del dueño no se mezclan con los suyos) y no
      // se lee su espejo propio: el selector refleja solo el palomar
      // del dueño mientras colabora.
      if (useLoftContextStore.getState().activeLoft) {
        try {
          const rows = await fetchAllPages<ExistingPigeon>('/api/pigeons?status=ACTIVE', {
            fetcher: loftFetch,
          });
          setExistingPigeons(rows);
        } catch (error) {
          console.warn('[AddCaptureForm] palomas del dueño no disponibles:', error);
          toast.error('Sin conexión: como cuidador necesitas red para registrar');
        }
        return;
      }

      // Cache-first (Fase C1 v4.1.0): palomas del espejo local — permite
      // registrar capturas sin red desde el primer uso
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
        // Fase 3 (PG-21): selector completo por páginas acotadas (cursor)
        const rows = await fetchAllPages<ExistingPigeon>('/api/pigeons?status=ACTIVE');
        setExistingPigeons(rows);
        void cacheRows('pigeons', rows);
      } catch (error) {
        // Sin red: ya se cargaron los catálogos/palomas locales arriba
        console.warn('[AddCaptureForm] datos online no disponibles:', error);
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
      // ============================================
      // V5 Fase A (P8-1): MODO CUIDADOR — POST directo online contra el
      // palomar del dueño. NO pasa por syncMutate (el outbox offline no
      // conoce el contexto de cuidador y encolaría a nombre propio).
      // Requiere conexión y la UI lo declara (plan V5 §7.5).
      // ============================================
      if (activeLoft) {
        const res = await loftFetch('/api/captures', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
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
          }),
        });
        if (res.ok) {
          toast.success(`Captura de "${capturedName.trim()}" registrada en el palomar de ${activeLoft.ownerUsername}`);
          navigate('capturas');
        } else {
          const data = await res.json().catch(() => ({}));
          toast.error(data.error || 'Error al registrar en el palomar del dueño');
        }
        return;
      }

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
          // V5 Fase D (P3): jornada + rival + clima pro (aditivos — el
          // push del sync los valida igual que el POST REST)
          roundId: roundId || null,
          rival: rival.trim() || null,
          windDirection: windDirection || null,
          windSpeedKmh: windSpeedKmh ? Number(windSpeedKmh) : null,
          temperatureC: temperatureC ? Number(temperatureC) : null,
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
    <div className="form-fullscreen fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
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
          {/* Rediseño web (sesión 22): 2 columnas en escritorio */}
          <div className="form-two-col">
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

          {/* Section: V5 Fase D (P3) — Jornada, Rival y Clima Pro */}
          <motion.div variants={itemVariants} className="space-y-4">
             <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Jornada y Clima Pro</h2>
             <div className="glass-card rounded-[2.5rem] p-6 space-y-6">
                {/* Jornada abierta: al anotar la captura a una jornada con
                    distancia y hora de suelta, su velocidad (m/min) nace sola */}
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50 flex items-center gap-2">
                      <Flag className="size-2.5" /> Jornada (velocidad)
                   </Label>
                   <button 
                      onClick={() => openRounds.length > 0 && setShowRoundDropdown(true)}
                      disabled={openRounds.length === 0 || !!activeLoft}
                      className="w-full h-14 px-5 rounded-2xl bg-background/50 border border-white/5 flex items-center justify-between disabled:opacity-40 hover:border-cyan-500/30 transition-all text-left"
                   >
                      <div className="flex items-center gap-4 min-w-0">
                         <Flag className="size-5 text-cyan-500/50 shrink-0" />
                         <span className="text-xs font-black uppercase tracking-tight text-foreground/80 truncate">
                          {(() => {
                            const r = openRounds.find((x) => x.id === roundId);
                            return r
                              ? `Jornada ${r.number}${r.distanceKm != null ? ` · ${r.distanceKm} km` : ''}`
                              : openRounds.length === 0 ? 'Sin jornadas abiertas' : 'Captura suelta (sin jornada)';
                          })()}
                         </span>
                      </div>
                      <ChevronRight className="size-4 text-muted-foreground/30" />
                   </button>
                   {roundId && (
                     <button
                       onClick={() => setRoundId('')}
                       className="text-[9px] font-black uppercase tracking-widest text-cyan-400/70"
                     >
                       Quitar de la jornada
                     </button>
                   )}
                </div>

                {/* Rival (opt-in — texto libre, jamás sale de la cuenta) */}
                <div className="space-y-1.5">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Rival presente (opcional)</Label>
                   <Input 
                      value={rival} 
                      onChange={e => setRival(e.target.value)}
                      placeholder="Ej: Palomo del rival «El Ruso»"
                      maxLength={80}
                      className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                   />
                   <p className="text-[9px] text-muted-foreground ml-1">Marca la captura frente a un rival — tus rivalidades quedan en tu cuenta (privadas).</p>
                </div>

                {/* Clima pro: dirección del viento + velocidad + temperatura */}
                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Viento</Label>
                      <button 
                         onClick={() => setShowWindDropdown(true)}
                         className="w-full h-12 px-4 rounded-xl bg-background/50 border border-white/5 flex items-center justify-between hover:border-cyan-500/30 transition-all text-left"
                      >
                         <div className="flex items-center gap-3 min-w-0">
                            <Wind className="size-4 text-cyan-500/50 shrink-0" />
                            <span className="text-[11px] font-black uppercase tracking-tight text-foreground/80 truncate">{windDirection || 'Dir. no anotada'}</span>
                         </div>
                         <ChevronRight className="size-4 text-muted-foreground/30" />
                      </button>
                   </div>
                   <div className="space-y-1.5">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Vel. viento (km/h)</Label>
                      <Input 
                         type="number" inputMode="numeric"
                         value={windSpeedKmh} 
                         onChange={e => setWindSpeedKmh(e.target.value)}
                         placeholder="Ej: 18"
                         className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                      />
                   </div>
                </div>
                <div className="space-y-1.5">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Temperatura (°C)</Label>
                   <Input 
                      type="number" inputMode="decimal"
                      value={temperatureC} 
                      onChange={e => setTemperatureC(e.target.value)}
                      placeholder="Ej: 27"
                      className="h-12 rounded-xl bg-background/50 border-none font-bold" 
                   />
                </div>
             </div>
          </motion.div>

          {/* Section: Observaciones (a lo ancho en escritorio) */}
          <motion.div variants={itemVariants} className="space-y-4 form-col-span-2">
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
          </div>
       </motion.div>

       {/* Footer Actions */}
       <div className="form-actions fixed bottom-0 left-0 right-0 p-5 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             <Button 
               variant="outline" 
               className="btn-form-secondary flex-1 h-16 rounded-2xl border-white/5 bg-background/50 font-black uppercase tracking-widest text-[10px]"
               onClick={() => navigate('capturas')}
             >
                Cancelar
             </Button>
             <Button 
               disabled={isSubmitting}
               onClick={handleSubmit}
               className="btn-form-primary flex-[2] h-16 rounded-2xl bg-gradient-to-r from-cyan-600 to-teal-600 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-cyan-600/20 active:scale-[0.98] transition-all group"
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

       {/* V5 Fase D (P3): selectores de jornada abierta y dirección del viento */}
       <SelectionDrawer
          open={showRoundDropdown}
          onOpenChange={setShowRoundDropdown}
          title="Jornada abierta"
          description="La captura se anota a la jornada — su velocidad nace con la distancia y hora de suelta."
          options={openRounds.map(r => ({
             value: r.id,
             label: `Jornada ${r.number}${r.distanceKm != null ? ` · ${r.distanceKm} km` : ''}`,
             description: r.releasePoint ?? undefined,
          }))}
          selectedValue={roundId}
          onSelect={setRoundId}
       />

       <SelectionDrawer
          open={showWindDropdown}
          onOpenChange={setShowWindDropdown}
          title="Dirección del viento"
          options={WIND_DIRECTIONS.map(d => ({ value: d, label: d }))}
          selectedValue={windDirection}
          onSelect={setWindDirection}
       />
    </div>
  );
}
