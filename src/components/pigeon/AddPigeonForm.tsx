// ============================================
// FORMULARIO DE AGREGAR PALOMA - PalomaGest
// Registro de identidad colombófila "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Bird,
  Palette,
  Calendar,
  Eye,
  FileText,
  Camera,
  Loader2,
  Sparkles,
  ChevronRight,
  User,
  Heart,
  Activity,
  Dna,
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
import { prepareImageForUpload } from '@/lib/image-resize';
import { fetchAllPages } from '@/lib/list-pages';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';
import { loadCatalogOptions } from '@/lib/sync/catalog';
import { SafeImage } from '@/components/ui/SafeImage';

// ============================================
// Opciones y Constantes
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Pendiente' },
];

const BASE_ROLES = [
  { value: 'SEDUCTOR', needsGender: true },
  { value: 'REPRODUCTOR', needsGender: true },
  { value: 'CORREDOR', needsGender: true },
  { value: 'CAPTURE', needsGender: false },
  { value: 'CHICK', needsGender: false },
  { value: 'UNDEFINED', needsGender: false },
];

interface ExistingPigeon {
  id: string;
  name: string;
  sex: string;
  color: string;
}

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1 } },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0 },
};

export function AddPigeonForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [name, setName] = useState('');
  // v4.3.15: No. de anilla (opcional, pedido del usuario 25/11/2026) —
  // identificación federada del anillo; se guarda tal cual o NULL.
  const [ringNumber, setRingNumber] = useState('');
  // V5 Fase H (P7-4): chip/RFID del ejemplar (opcional) — telemetría:
  // el criador que chipea sus palomas las busca por chip desde hoy.
  const [chipCode, setChipCode] = useState('');
  const [color, setColor] = useState('');
  const [breed, setBreed] = useState('');
  const [sex, setSex] = useState<string>('MALE');
  const [birthDate, setBirthDate] = useState('');
  const [role, setRole] = useState('UNDEFINED');
  const [motherId, setMotherId] = useState('');
  const [fatherId, setFatherId] = useState('');
  const [observations, setObservations] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- Catálogos ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);

  // --- Modales ---
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showMotherDropdown, setShowMotherDropdown] = useState(false);
  const [showFatherDropdown, setShowFatherDropdown] = useState(false);

  useEffect(() => {
    async function loadData() {
      // Cache-first (Fase C1): catálogos desde el espejo del sync
      // (offline OK tras el primer pull) + palomas del espejo local
      try {
        const [colorsV, breedsV, cachedPigeons] = await Promise.all([
          loadCatalogOptions('colors'),
          loadCatalogOptions('breeds'),
          getCachedRows('pigeons'),
        ]);
        if (colorsV.length > 0) setColorOptions(colorsV);
        if (breedsV.length > 0) setBreedOptions(breedsV);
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

      // Refresco online
      try {
        // Fase 3 (PG-21): selector completo por páginas acotadas (cursor)
        const rows = await fetchAllPages<ExistingPigeon>('/api/pigeons?status=ACTIVE');
        setExistingPigeons(rows);
        void cacheRows('pigeons', rows);
      } catch (error) {
        // Sin red: catálogos y palomas locales ya cargados arriba
        console.warn('[AddPigeonForm] datos online no disponibles:', error);
      }
    }
    loadData();
  }, []);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);
    setIsUploading(true);

    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        const res = await apiFetch('/api/upload', {
          // P0-I3: subida de imagen (base64) — fuera del timeout de 30 s
          // por defecto; redes móviles lentas necesitan margen
          signal: AbortSignal.timeout(120_000),
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: base64, filename: `pigeon-${Date.now()}` }),
        });
        if (res.ok) {
          const data = await res.json();
          setPhotoUrl(data.url);
          toast.success('Retrato guardado');
        } else {
          setPreviewUrl(null);
          toast.error('Error al procesar imagen');
        }
        setIsUploading(false);
      };
      // Fase 3 (PG-23): procesar la imagen ANTES de subir — reduce
      // fotos de cámara (12 MP / 5 MB → ~0,3-0,4 MB) en el cliente;
      // ante cualquier fallo devuelve el archivo original intacto
      const prepared = await prepareImageForUpload(file);
      reader.readAsDataURL(prepared.blob);
    } catch {
      setIsUploading(false);
      setPreviewUrl(null);
    }
  };

  const getRoleOptions = useCallback(() => {
    return BASE_ROLES.map((r) => ({
      value: r.value,
      label: r.value === 'UNDEFINED' ? 'Sin Definir' : (r.needsGender ? conditionRoleGender(r.value, sex) : r.value)
    }));
  }, [sex]);

  const handleSubmit = async () => {
    if (!name.trim() || !color.trim() || role === 'UNDEFINED') {
      toast.error('Completa los campos vitales (*)'); return;
    }
    setIsSubmitting(true);
    try {
      // Sync offline (v3.8.0): un solo camino — se aplica local y se envía
      // por /api/sync/push (idempotente); sin red queda en el outbox
      const result = await syncMutate('pigeons', 'create', {
        data: {
          name: name.trim(),
          ringNumber: ringNumber.trim() || null,
          chipCode: chipCode.trim() || null,
          color: color.trim(),
          breed: breed.trim() || null,
          sex,
          role,
          birthDate: birthDate || null,
          motherId: motherId || null,
          fatherId: fatherId || null,
          photo: photoUrl || null,
          observations: observations.trim() || null,
        },
      });
      if (result.ok) {
        toast.success(
          result.queued
            ? `"${name.trim()}" guardada offline — se sincronizará al reconectar`
            : `"${name.trim()}" ya es parte del Palomar`
        );
        navigate('mi-palomar');
      } else {
        toast.error(result.error || 'Error al registrar ejemplar');
      }
    } catch {
      toast.error('Error de red');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    // Rediseño web (sesión 22): form-fullscreen — en escritorio fluye en 2
    // columnas dentro del contenedor centrado (ver globals.css). En móvil
    // sigue siendo el full-screen con scroll de siempre.
    <div className="form-fullscreen fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Aura Background */}
       <div className="fixed inset-0 pointer-events-none opacity-40 overflow-hidden">
          <div className="absolute top-0 right-0 size-[400px] bg-primary/10 rounded-full blur-[120px] -mr-48 -mt-48" />
          <div className="absolute bottom-0 left-0 size-[400px] bg-primary/5 rounded-full blur-[120px] -ml-48 -mb-48" />
       </div>

       {/* Header Statify */}
       <div className="sticky top-0 z-40 px-6 pt-10 pb-4 bg-background/80 backdrop-blur-3xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => navigate('mi-palomar')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10 shadow-xl"
                >
                   <X className="size-5" />
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">Nuevo Registro</h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Módulo 01: Palomar Activo</p>
                      <Sparkles className="size-2.5 text-primary animate-pulse" />
                   </div>
                </div>
             </div>
             <div className="bg-primary/10 px-3 py-1.5 rounded-full border border-primary/20">
                <span className="text-[8px] font-black uppercase text-primary tracking-widest">Protocolo PG</span>
             </div>
          </div>
       </div>

       <motion.div
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-6 py-8 space-y-8 relative z-10"
       >
          {/* Retrato: arriba y centrado (ambos anchos) */}
          <motion.div variants={itemVariants} className="flex justify-center">
             <div 
               onClick={() => fileInputRef.current?.click()}
               className="relative group cursor-pointer"
             >
                <div className="size-32 rounded-[2.8rem] bg-gradient-to-br from-primary/20 to-primary/5 p-1 border-2 border-dashed border-primary/30 group-hover:border-primary/60 transition-all flex items-center justify-center overflow-hidden">
                   {previewUrl ? (
                      <SafeImage src={previewUrl} alt="Preview" className="size-full rounded-[2.5rem] object-cover" />
                   ) : (
                      <div className="text-center space-y-1">
                         <Camera className="size-8 text-primary/40 mx-auto" />
                         <span className="text-[8px] font-black uppercase tracking-widest text-primary/60">Retrato</span>
                      </div>
                   )}
                   {isUploading && (
                      <div className="absolute inset-0 bg-background/60 backdrop-blur-sm flex items-center justify-center">
                         <Loader2 className="size-6 text-primary animate-spin" />
                      </div>
                   )}
                </div>
                <div className="absolute -bottom-1 -right-1 size-10 rounded-2xl bg-primary text-white shadow-xl flex items-center justify-center border-4 border-background">
                   <Plus className="size-5" />
                </div>
                <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="image/*" className="hidden" />
             </div>
          </motion.div>

          {/* Rediseño web (sesión 22): 2 columnas en escritorio — identidad
              y genealogía lado a lado; observaciones debajo a lo ancho */}
          <div className="form-two-col">
          {/* Section: Identity */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center gap-2 px-1">
                <User className="size-4 text-primary" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Identidad Vital</h2>
             </div>
             
             <div className="glass-card rounded-[2.5rem] p-6 space-y-6 shadow-xl">
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre / Alias Distintivo</Label>
                   <Input value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Centella Blanca" className="h-14 rounded-2xl bg-background/50 border-white/5 px-5 font-bold" />
                </div>

                {/* v4.3.15: No. de anilla — OPCIONAL (pedido del usuario
                    25/11/2026). Identificación federada del anillo. */}
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">
                      No. de Anilla <span className="normal-case font-bold opacity-60">(opcional)</span>
                   </Label>
                   <Input
                      value={ringNumber}
                      onChange={e => setRingNumber(e.target.value)}
                      placeholder="Ej: CU-2026-0345"
                      maxLength={40}
                      className="h-14 rounded-2xl bg-background/50 border-white/5 px-5 font-bold tracking-wide"
                   />
                </div>

                {/* V5 Fase H (P7-4): chip/RFID — OPCIONAL. Identifica al
                    ejemplar con el lector de chips de la telemetría. */}
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">
                      Chip / RFID <span className="normal-case font-bold opacity-60">(opcional)</span>
                   </Label>
                   <Input
                      value={chipCode}
                      onChange={e => setChipCode(e.target.value)}
                      placeholder="Ej: 985100012345678"
                      maxLength={64}
                      className="h-14 rounded-2xl bg-background/50 border-white/5 px-5 font-bold tracking-wide"
                   />
                </div>

                <div className="grid grid-cols-2 gap-4">
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Plumaje</Label>
                      <button onClick={() => setShowColorDropdown(true)} className="w-full h-12 px-4 rounded-xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-bold uppercase truncate italic">
                         <span className={color ? 'text-foreground' : 'text-muted-foreground opacity-40'}>{color || 'Elegir...'}</span>
                         <Palette className="size-3 opacity-20" />
                      </button>
                   </div>
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Línea de Sangre</Label>
                      <button onClick={() => setShowBreedDropdown(true)} className="w-full h-12 px-4 rounded-xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-bold uppercase truncate italic">
                         <span className={breed ? 'text-foreground' : 'text-muted-foreground opacity-40'}>{breed || 'General'}</span>
                         <Activity className="size-3 opacity-20" />
                      </button>
                   </div>
                </div>

                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Sexo Biológico</Label>
                   <div className="grid grid-cols-3 gap-2">
                      {SEX_OPTIONS.map(opt => (
                         <motion.button key={opt.value} whileTap={{ scale: 0.95 }} onClick={() => setSex(opt.value)} 
                           className={`h-11 rounded-xl text-[9px] font-black uppercase border transition-all ${sex === opt.value ? 'bg-primary text-white border-primary shadow-lg shadow-primary/20' : 'bg-background/20 border-white/5 text-muted-foreground opacity-60'}`}>
                            {opt.label}
                         </motion.button>
                      ))}
                   </div>
                </div>

                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Función en el Palomar</Label>
                   <button onClick={() => setShowRoleDropdown(true)} className="w-full h-14 px-5 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-black uppercase tracking-widest">
                      <span className={role !== 'UNDEFINED' ? 'text-primary' : 'text-muted-foreground opacity-40'}>
                         {role === 'UNDEFINED' ? 'Definir Rol...' : conditionRoleGender(role, sex)}
                      </span>
                      <ChevronRight className="size-4 opacity-20" />
                   </button>
                </div>
             </div>
          </motion.div>

          {/* Section: Pedigree */}
          <motion.div variants={itemVariants} className="space-y-4">
             <div className="flex items-center gap-2 px-1">
                <Dna className="size-4 text-primary" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Genealogía & Origen</h2>
             </div>

             <div className="glass-card rounded-[2.5rem] p-6 space-y-6 shadow-xl">
                <div className="space-y-2">
                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Fecha de Nacimiento</Label>
                   <div className="relative">
                      <Calendar className="absolute left-5 top-1/2 -translate-y-1/2 size-4 opacity-20" />
                      <Input type="date" value={birthDate} onChange={e => setBirthDate(e.target.value)} max={new Date().toISOString().split('T')[0]} className="h-14 pl-14 rounded-2xl bg-background/50 border-none font-bold" />
                   </div>
                </div>

                <div className="grid grid-cols-1 gap-4">
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Ascendencia Materna</Label>
                      <button onClick={() => setShowMotherDropdown(true)} className="w-full h-14 px-5 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between text-[11px] font-bold uppercase truncate italic">
                         <span className={motherId ? 'text-foreground' : 'text-muted-foreground opacity-40'}>
                            {motherId ? existingPigeons.find(p => p.id === motherId)?.name : 'Vincular Madre...'}
                         </span>
                         <Heart className="size-4 opacity-20" />
                      </button>
                   </div>
                   <div className="space-y-2">
                      <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Ascendencia Paterna</Label>
                      <button onClick={() => setShowFatherDropdown(true)} className="w-full h-14 px-5 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between text-[11px] font-bold uppercase truncate italic">
                         <span className={fatherId ? 'text-foreground' : 'text-muted-foreground opacity-40'}>
                            {fatherId ? existingPigeons.find(p => p.id === fatherId)?.name : 'Vincular Padre...'}
                         </span>
                         <ChevronRight className="size-4 opacity-20" />
                      </button>
                   </div>
                </div>
             </div>
          </motion.div>

          {/* Section: Observations (a lo ancho en escritorio) */}
          <motion.div variants={itemVariants} className="space-y-4 form-col-span-2">
             <div className="flex items-center gap-2 px-1">
                <FileText className="size-4 text-primary" />
                <h2 className="text-[10px] font-black uppercase tracking-[0.2em] text-muted-foreground">Notas Adicionales</h2>
             </div>
             <div className="glass-card rounded-[2.5rem] p-6 shadow-xl">
                <Textarea value={observations} onChange={e => setObservations(e.target.value)} placeholder="Historial previo, premios, o detalles de crianza..." className="min-h-[140px] rounded-2xl bg-background/20 border-none text-[11px] leading-relaxed" />
             </div>
          </motion.div>
          </div>
       </motion.div>

       {/* Footer Actions */}
       <div className="form-actions fixed bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             <Button variant="outline" onClick={() => navigate('mi-palomar')} className="btn-form-secondary flex-1 h-16 rounded-2xl border-white/5 bg-background/50 font-black uppercase tracking-widest text-[10px]">Cerrar</Button>
             <Button
                disabled={isSubmitting}
                onClick={handleSubmit}
                className="btn-form-primary flex-[2] h-16 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase tracking-widest text-[10px] shadow-2xl shadow-primary/20 active:scale-[0.98] transition-all"
             >
                {isSubmitting ? <Loader2 className="size-5 animate-spin" /> : (
                   <div className="flex items-center gap-2">
                      <Save className="size-4" />
                      <span>Almacenar Ejemplar</span>
                   </div>
                )}
             </Button>
          </div>
       </div>

       {/* Selection Drawers */}
       <SelectionDrawer
          open={showColorDropdown}
          onOpenChange={setShowColorDropdown}
          title="Coloración de Plumaje"
          showSearch
          options={colorOptions.map(c => ({ value: c, label: c }))}
          selectedValue={color}
          onSelect={setColor}
       />
       <SelectionDrawer
          open={showBreedDropdown}
          onOpenChange={setShowBreedDropdown}
          title="Línea de Sangre"
          showSearch
          options={breedOptions.map(b => ({ value: b, label: b }))}
          selectedValue={breed}
          onSelect={setBreed}
       />
       <SelectionDrawer
          open={showRoleDropdown}
          onOpenChange={setShowRoleDropdown}
          title="Rol Designado"
          options={getRoleOptions()}
          selectedValue={role}
          onSelect={setRole}
       />
       <SelectionDrawer
          open={showMotherDropdown}
          onOpenChange={setShowMotherDropdown}
          title="Vincular Madre"
          showSearch
          options={existingPigeons.filter(p => p.sex === 'FEMALE').map(p => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={motherId}
          onSelect={setMotherId}
       />
       <SelectionDrawer
          open={showFatherDropdown}
          onOpenChange={setShowFatherDropdown}
          title="Vincular Padre"
          showSearch
          options={existingPigeons.filter(p => p.sex === 'MALE').map(p => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={fatherId}
          onSelect={setFatherId}
       />
    </div>
  );
}

function Plus(props: any) {
   return (
     <svg {...props} xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>
   )
}
