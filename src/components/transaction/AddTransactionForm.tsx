// ============================================
// FORMULARIO DE AGREGAR TRANSACCIÓN - PalomaGest
// Registro financiero multi-paso con diseño "Statify Alpha Prime".
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  ArrowLeft,
  ArrowRight,
  DollarSign,
  Bird,
  Package,
  ShoppingCart,
  Tag,
  ShoppingBag,
  Palette,
  Calendar,
  FileText,
  User,
  Phone,
  Box,
  ChevronRight,
  Activity,
  Sparkles,
  Loader2,
  ListFilter,
  CreditCard,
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
import { genId } from '@/lib/sync/types';

// ============================================
// Constantes y Configuración
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Sin definir' },
];

const BASE_ROLES = [
  { value: 'SEDUCTOR', needsGender: true },
  { value: 'REPRODUCTOR', needsGender: true },
  { value: 'CORREDOR', needsGender: true },
  { value: 'CAPTURE', needsGender: false },
  { value: 'CHICK', needsGender: false },
  { value: 'UNDEFINED', needsGender: false },
];

const ARTICLE_CATEGORIES = [
  'Alimento',
  'Medicamento',
  'Accesorio',
  'Otro',
];

interface ExistingPigeon {
  id: string;
  name: string;
  role: string;
  sex: string;
  color: string;
  photo: string | null;
}

// Cache simple de catálogos configurables (pequeños, localStorage)
function writeListsCache(key: 'colors' | 'breeds', value: string[]): void {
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
  hidden: { opacity: 0, y: 15 },
  visible: { opacity: 1, y: 0 },
};

export function AddTransactionForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [step, setStep] = useState<1 | 2>(1);
  const [txType, setTxType] = useState<'PURCHASE' | 'SALE'>('PURCHASE');
  const [itemType, setItemType] = useState<'PIGEON' | 'ARTICLE'>('PIGEON');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Campos ---
  const [pigeonName, setPigeonName] = useState('');
  const [pigeonColor, setPigeonColor] = useState('');
  const [pigeonSex, setPigeonSex] = useState<string>('MALE');
  const [pigeonRole, setPigeonRole] = useState('UNDEFINED');
  const [pigeonBreed, setPigeonBreed] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');
  const [selectedPigeonId, setSelectedPigeonId] = useState('');
  const [articleName, setArticleName] = useState('');
  const [articleDescription, setArticleDescription] = useState('');
  const [articleCategory, setArticleCategory] = useState('');
  const [value, setValue] = useState('');
  const [contact, setContact] = useState('');
  const [observations, setObservations] = useState('');

  // --- Catálogos ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [activePigeons, setActivePigeons] = useState<ExistingPigeon[]>([]);

  // --- Drawer States ---
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showPigeonDropdown, setShowPigeonDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);

  useEffect(() => {
    async function loadData() {
      // Cache-first (sync offline v3.9.0): catálogos en localStorage y
      // palomas en el espejo local — permite registrar compras/ventas sin red
      try {
        const raw = localStorage.getItem('palomagest-lists-cache');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed.colors) && parsed.colors.length) setColorOptions(parsed.colors);
          if (Array.isArray(parsed.breeds) && parsed.breeds.length) setBreedOptions(parsed.breeds);
        }
      } catch { /* cache corrupta: ignorar */ }
      try {
        const cachedPigeons = await getCachedRows('pigeons');
        if (cachedPigeons.length > 0) {
          setActivePigeons(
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
          setActivePigeons(rows);
          void cacheRows('pigeons', rows);
        }
      } catch (error) {
        // Sin red: catálogos/palomas locales ya cargados arriba
        console.warn('[AddTransactionForm] catálogos online no disponibles:', error);
      }
    }
    loadData();
  }, []);

  const getRoleOptions = useCallback(() => {
    return BASE_ROLES.map((r) => ({
      value: r.value,
      label: r.value === 'UNDEFINED' ? 'Sin Definir' : (r.needsGender ? conditionRoleGender(r.value, pigeonSex) : r.value)
    }));
  }, [pigeonSex]);

  const handleSubmit = async () => {
    // Validaciones simplificadas
    const isPigeon = itemType === 'PIGEON';
    const isPurchase = txType === 'PURCHASE';

    if (isPurchase && isPigeon && (!pigeonName.trim() || !pigeonColor.trim() || pigeonRole === 'UNDEFINED')) {
      toast.error('Faltan datos de la paloma'); return;
    }
    if (!isPigeon && !articleName.trim()) {
      toast.error('Nombre del artículo requerido'); return;
    }
    if (!isPurchase && isPigeon && !selectedPigeonId) {
      toast.error('Selecciona la paloma a vender'); return;
    }
    if (!value || isNaN(Number(value))) {
      toast.error('Valor monetario inválido'); return;
    }

    setIsSubmitting(true);
    try {
      // Sync offline (v3.9.0): un solo camino de mutación.
      // COMPRA de paloma = 2 ops FIFO: crear la paloma (id del cliente) y
      // luego la transacción que la referencia. VENTA de paloma = 2 ops:
      // baja de la paloma (paridad con el REST: INACTIVE + bajaType SALE) y
      // luego la transacción. Artículo = 1 op.
      let pigeonId: string | undefined;

      if (isPurchase && isPigeon) {
        const newId = genId();
        const pigeonRes = await syncMutate('pigeons', 'create', {
          id: newId,
          data: {
            name: pigeonName.trim(),
            color: pigeonColor.trim(),
            breed: pigeonBreed.trim() || null,
            sex: pigeonSex,
            role: pigeonRole,
            observations: observations.trim() || null,
          },
        });
        if (!pigeonRes.ok) {
          toast.error(pigeonRes.error || 'Error al registrar la paloma');
          return;
        }
        pigeonId = newId;
      } else if (!isPurchase && isPigeon) {
        const bajaRes = await syncMutate('pigeons', 'update', {
          id: selectedPigeonId,
          data: {
            status: 'INACTIVE',
            bajaType: 'SALE',
            bajaDate: new Date().toISOString(),
            bajaReason: observations.trim() || 'Venta registrada',
          },
        });
        if (!bajaRes.ok) {
          toast.error(bajaRes.error || 'Error al dar de baja la paloma');
          return;
        }
        pigeonId = selectedPigeonId;
      }

      const txData: Record<string, unknown> = {
        type: txType,
        itemType,
        value: Number(value),
        contact: contact.trim() || null,
        observations: observations.trim() || null,
      };
      if (isPurchase && isPigeon) {
        txData.pigeonId = pigeonId;
        txData.pigeonName = pigeonName.trim();
        txData.pigeonColor = pigeonColor.trim();
        txData.pigeonSex = pigeonSex;
        txData.pigeonRole = pigeonRole;
        txData.pigeonObservations = observations.trim() || null;
      } else if (isPurchase && !isPigeon) {
        txData.articleName = articleName.trim();
        txData.articleDescription = articleDescription.trim() || null;
        txData.articleCategory = articleCategory || null;
      } else if (!isPurchase && isPigeon) {
        txData.pigeonId = pigeonId;
      } else if (!isPurchase && !isPigeon) {
        txData.articleName = articleName.trim();
      }

      const result = await syncMutate('transactions', 'create', { data: txData });

      if (result.ok) {
        const kind = isPurchase ? 'compra' : 'venta';
        toast.success(
          result.queued
            ? `Registro de ${kind} guardado offline — se sincronizará al reconectar`
            : `Registro de ${kind} guardado`
        );
        navigate('compra-venta');
      } else {
        // La paloma ya quedó registrada/dada de baja: la transacción se
        // reintenta manualmente; avisar con claridad
        toast.error(result.error || 'Error al guardar transacción');
      }
    } catch {
      toast.error('Error de red');
    } finally {
      setIsSubmitting(false);
    }
  };

  const isPurchase = txType === 'PURCHASE';

  return (
    <div className="fixed inset-0 z-50 bg-background overflow-y-auto no-scrollbar pb-32">
       {/* Adaptive Aura Background */}
       <div className="fixed inset-0 pointer-events-none opacity-40 overflow-hidden">
          <AnimatePresence mode="wait">
             <motion.div 
               key={txType}
               initial={{ opacity: 0 }}
               animate={{ opacity: 1 }}
               exit={{ opacity: 0 }}
               className={`absolute inset-0 bg-gradient-to-br ${isPurchase ? 'from-red-600/5 via-transparent to-rose-900/10' : 'from-emerald-600/5 via-transparent to-green-900/10'}`}
             />
          </AnimatePresence>
          <div className="absolute top-0 right-0 size-[400px] bg-primary/5 rounded-full blur-[120px] -mr-48 -mt-48" />
       </div>

       {/* Header Refinado */}
       <div className="sticky top-0 z-40 px-6 pt-10 pb-4 bg-background/80 backdrop-blur-3xl border-b border-white/5">
          <div className="flex items-center justify-between">
             <div className="flex items-center gap-3">
                <motion.button 
                  whileTap={{ scale: 0.9 }}
                  onClick={() => step === 2 ? setStep(1) : navigate('compra-venta')}
                  className="size-10 rounded-2xl glass-card flex items-center justify-center border border-white/10 shadow-xl"
                >
                   {step === 2 ? <ArrowLeft className="size-5" /> : <X className="size-5" />}
                </motion.button>
                <div>
                   <h1 className="text-xl font-black uppercase tracking-tighter">
                      {step === 1 ? 'Iniciar Operación' : (isPurchase ? 'Registrar Compra' : 'Registrar Venta')}
                   </h1>
                   <div className="flex items-center gap-2">
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground opacity-50">
                         {step === 1 ? 'Paso 01: Identificación' : 'Paso 02: Detalles Finales'}
                      </p>
                      <Sparkles className="size-2.5 text-primary animate-pulse" />
                   </div>
                </div>
             </div>
             <div className={`px-3 py-1.5 rounded-full border ${isPurchase ? 'bg-red-500/10 border-red-500/20 text-red-500' : 'bg-emerald-500/10 border-emerald-500/20 text-emerald-500'}`}>
                <span className="text-[8px] font-black uppercase tracking-widest">{isPurchase ? 'Gasto (-)' : 'Ingreso (+)'}</span>
             </div>
          </div>

          {/* Progress Bar Statify */}
          <div className="mt-6 flex gap-2">
             <div className={`h-1 flex-1 rounded-full bg-primary shadow-[0_0_8px_rgba(var(--primary),0.4)]`} />
             <motion.div 
               animate={{ backgroundColor: step === 2 ? 'var(--primary)' : 'rgba(255,255,255,0.05)' }}
               className="h-1 flex-1 rounded-full transition-colors" 
             />
          </div>
       </div>

       <motion.div 
         variants={containerVariants}
         initial="hidden"
         animate="visible"
         className="px-6 py-8 space-y-8 relative z-10"
       >
          <AnimatePresence mode="wait">
             {step === 1 ? (
                <motion.div 
                  key="step1"
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  className="space-y-8"
                >
                   {/* Tx Type Selector */}
                   <div className="space-y-4">
                      <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">Tipo de Movimiento</h2>
                      <div className="grid grid-cols-2 gap-4">
                         <motion.button
                           whileTap={{ scale: 0.95 }}
                           onClick={() => setTxType('PURCHASE')}
                           className={`h-32 rounded-[2.5rem] border-2 flex flex-col items-center justify-center gap-3 transition-all ${isPurchase ? 'bg-red-500/10 border-red-500 shadow-2xl shadow-red-500/20' : 'bg-white/5 border-transparent opacity-60'}`}
                         >
                            <ShoppingCart className={`size-8 ${isPurchase ? 'text-red-500' : 'text-muted-foreground'}`} />
                            <span className={`text-[10px] font-black uppercase tracking-widest ${isPurchase ? 'text-red-500' : 'text-muted-foreground'}`}>Compra</span>
                         </motion.button>
                         <motion.button
                           whileTap={{ scale: 0.95 }}
                           onClick={() => setTxType('SALE')}
                           className={`h-32 rounded-[2.5rem] border-2 flex flex-col items-center justify-center gap-3 transition-all ${!isPurchase ? 'bg-emerald-500/10 border-emerald-500 shadow-2xl shadow-emerald-500/20' : 'bg-white/5 border-transparent opacity-60'}`}
                         >
                            <ShoppingBag className={`size-8 ${!isPurchase ? 'text-emerald-500' : 'text-muted-foreground'}`} />
                            <span className={`text-[10px] font-black uppercase tracking-widest ${!isPurchase ? 'text-emerald-500' : 'text-muted-foreground'}`}>Venta</span>
                         </motion.button>
                      </div>
                   </div>

                   {/* Item Type Selector */}
                   <div className="space-y-4">
                      <h2 className="text-[10px] font-black uppercase tracking-[0.3em] text-muted-foreground ml-1">¿Qué vamos a {isPurchase ? 'adquirir' : 'entregar'}?</h2>
                      <div className="glass-card rounded-[2.5rem] p-4 flex gap-2 border border-white/5 shadow-2xl">
                         <motion.button
                           whileTap={{ scale: 0.98 }}
                           onClick={() => setItemType('PIGEON')}
                           className={`flex-1 h-20 rounded-[1.8rem] flex flex-col items-center justify-center gap-1 transition-all ${itemType === 'PIGEON' ? 'bg-primary text-white shadow-lg' : 'text-muted-foreground hover:bg-white/5'}`}
                         >
                            <Bird className="size-5" />
                            <span className="text-[9px] font-black uppercase tracking-widest">Paloma</span>
                         </motion.button>
                         <motion.button
                           whileTap={{ scale: 0.98 }}
                           onClick={() => setItemType('ARTICLE')}
                           className={`flex-1 h-20 rounded-[1.8rem] flex flex-col items-center justify-center gap-1 transition-all ${itemType === 'ARTICLE' ? 'bg-primary text-white shadow-lg' : 'text-muted-foreground hover:bg-white/5'}`}
                         >
                            <Package className="size-5" />
                            <span className="text-[9px] font-black uppercase tracking-widest">Artículo</span>
                         </motion.button>
                      </div>
                   </div>
                </motion.div>
             ) : (
                <motion.div 
                   key="step2"
                   initial={{ opacity: 0, x: 20 }}
                   animate={{ opacity: 1, x: 0 }}
                   exit={{ opacity: 0, x: -20 }}
                   className="space-y-8"
                >
                   {/* Specific Fields Section */}
                   <div className="space-y-6">
                      <div className="flex items-center gap-3">
                         <div className="size-8 rounded-xl bg-primary/10 flex items-center justify-center border border-primary/20">
                            {itemType === 'PIGEON' ? <Bird className="size-4 text-primary" /> : <Package className="size-4 text-primary" />}
                         </div>
                         <h2 className="text-[12px] font-black uppercase tracking-widest">Información del Ejemplar</h2>
                      </div>

                      <div className="glass-card rounded-[2.5rem] p-6 space-y-6 shadow-xl relative overflow-hidden">
                         <div className={`absolute top-0 right-0 size-32 opacity-10 rounded-full blur-3xl -mr-16 -mt-16 ${isPurchase ? 'bg-red-500' : 'bg-emerald-500'}`} />
                         
                         {/* Form Strategy based on Type */}
                         {isPurchase && itemType === 'PIGEON' && (
                            <div className="space-y-5">
                               <div className="space-y-2">
                                  <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre / Alias</Label>
                                  <Input value={pigeonName} onChange={e => setPigeonName(e.target.value)} placeholder="Ej: Rayo Plateado" className="h-14 rounded-2xl bg-background/50 border-white/5 px-5 font-bold" />
                               </div>
                               <div className="grid grid-cols-2 gap-4">
                                  <div className="space-y-2">
                                     <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Coloración</Label>
                                     <button onClick={() => setShowColorDropdown(true)} className="w-full h-12 px-4 rounded-xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-bold uppercase truncate">
                                        <span className={pigeonColor ? 'text-foreground' : 'text-muted-foreground'}>{pigeonColor || 'Elegir...'}</span>
                                        <Palette className="size-3 opacity-30" />
                                     </button>
                                  </div>
                                  <div className="space-y-2">
                                     <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Raza / Línea</Label>
                                     <button onClick={() => setShowBreedDropdown(true)} className="w-full h-12 px-4 rounded-xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-bold uppercase truncate">
                                        <span className={pigeonBreed ? 'text-foreground' : 'text-muted-foreground'}>{pigeonBreed || 'Cruzado'}</span>
                                        <Box className="size-3 opacity-30" />
                                     </button>
                                  </div>
                               </div>
                               <div className="space-y-2">
                                  <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Sexo</Label>
                                  <div className="flex gap-2">
                                     {SEX_OPTIONS.map(opt => (
                                        <motion.button key={opt.value} whileTap={{ scale: 0.95 }} onClick={() => setPigeonSex(opt.value)} 
                                          className={`flex-1 h-11 rounded-xl text-[10px] font-black uppercase border transition-all ${pigeonSex === opt.value ? 'bg-primary text-white border-primary shadow-lg' : 'bg-background/20 border-white/5 text-muted-foreground opacity-60'}`}>
                                           {opt.label}
                                        </motion.button>
                                     ))}
                                  </div>
                               </div>
                               <div className="space-y-2">
                                  <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Rol en el Palomar</Label>
                                  <button onClick={() => setShowRoleDropdown(true)} className="w-full h-14 px-5 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-black uppercase tracking-widest italic text-primary">
                                     {pigeonRole === 'UNDEFINED' ? 'Definir Rol...' : conditionRoleGender(pigeonRole, pigeonSex)}
                                     <ChevronRight className="size-4 opacity-30" />
                                  </button>
                               </div>
                            </div>
                         )}

                         {!isPurchase && itemType === 'PIGEON' && (
                            <div className="space-y-4">
                               <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Seleccionar Ejemplar para Venta</Label>
                               <button onClick={() => setShowPigeonDropdown(true)} className="w-full h-20 px-6 rounded-3xl bg-background/30 border border-emerald-500/20 flex items-center justify-between group shadow-inner">
                                  <div className="flex items-center gap-4 text-left">
                                     <div className="size-10 rounded-xl bg-emerald-500/10 flex items-center justify-center border border-emerald-500/20 text-emerald-500">
                                        <Bird className="size-5" />
                                     </div>
                                     <div>
                                        <p className={`text-sm font-black uppercase tracking-tight ${selectedPigeonId ? 'text-foreground' : 'text-muted-foreground opacity-50'}`}>
                                           {selectedPigeonId ? activePigeons.find(p => p.id === selectedPigeonId)?.name : 'Vincular Paloma...'}
                                        </p>
                                        <p className="text-[10px] font-bold text-emerald-500/60 uppercase">Catálogo Activo</p>
                                     </div>
                                  </div>
                                  <ListFilter className="size-5 opacity-20" />
                               </button>
                            </div>
                         )}

                         {itemType === 'ARTICLE' && (
                            <div className="space-y-5">
                               <div className="space-y-2">
                                  <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre del Bien / Insumo</Label>
                                  <Input value={articleName} onChange={e => setArticleName(e.target.value)} placeholder="Ej: Saco de Mixtura 20kg" className="h-14 rounded-2xl bg-background/50 border-white/5 px-5 font-bold" />
                               </div>
                               {isPurchase && (
                                  <>
                                     <div className="space-y-2">
                                        <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Categoría</Label>
                                        <button onClick={() => setShowCategoryDropdown(true)} className="w-full h-14 px-5 rounded-2xl bg-background/30 border border-white/5 flex items-center justify-between text-xs font-black uppercase tracking-widest">
                                           {articleCategory || 'Clasificar...'}
                                           <ChevronRight className="size-4 opacity-30" />
                                        </button>
                                     </div>
                                     <Textarea value={articleDescription} onChange={e => setArticleDescription(e.target.value)} placeholder="Detalles, marca o especificaciones..." className="min-h-[80px] rounded-2xl bg-background/20 border-none text-xs" />
                                  </>
                               )}
                            </div>
                         )}
                      </div>
                   </div>

                   {/* Pricing & Contact Section */}
                   <div className="space-y-6">
                      <div className="flex items-center gap-3">
                         <div className="size-8 rounded-xl bg-primary/10 flex items-center justify-center border border-primary/20">
                            <CreditCard className="size-4 text-primary" />
                         </div>
                         <h2 className="text-[12px] font-black uppercase tracking-widest">Liquidación y Contacto</h2>
                      </div>

                      <div className="glass-card rounded-[2.5rem] p-6 space-y-6 shadow-xl">
                         <div className="grid grid-cols-1 gap-5">
                            <div className="space-y-2">
                               <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Importe Total ($)</Label>
                               <div className="relative">
                                  <DollarSign className={`absolute left-5 top-1/2 -translate-y-1/2 size-5 ${isPurchase ? 'text-red-500' : 'text-emerald-500'}`} />
                                  <Input type="number" value={value} onChange={e => setValue(e.target.value)} placeholder="0.00" className={`h-16 pl-14 rounded-2xl bg-background/50 border-2 text-xl font-black ${isPurchase ? 'border-red-500/20' : 'border-emerald-500/20'}`} />
                               </div>
                            </div>
                            <div className="space-y-2">
                               <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Vínculo con Tercero (Nombre / Tel)</Label>
                               <div className="relative">
                                  <User className="absolute left-5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-30" />
                                  <Input value={contact} onChange={e => setContact(e.target.value)} placeholder="Ej: Juan de la Cruz" className="h-14 pl-14 rounded-2xl bg-background/50 border-white/5 font-bold" />
                               </div>
                            </div>
                         </div>
                         <div className="space-y-2">
                            <Label className="text-[9px] font-black uppercase tracking-widest ml-1 opacity-50">Observaciones de la Operación</Label>
                            <Textarea value={observations} onChange={e => setObservations(e.target.value)} placeholder="Notas adicionales..." className="min-h-[100px] rounded-2xl bg-background/20 border-none text-xs" />
                         </div>
                      </div>
                   </div>
                </motion.div>
             )}
          </AnimatePresence>
       </motion.div>

       {/* Floating Action Menu */}
       <div className="fixed bottom-0 left-0 right-0 p-6 bg-gradient-to-t from-background via-background/90 to-transparent z-50">
          <div className="flex gap-4">
             {step === 1 ? (
                <>
                   <Button variant="outline" onClick={() => navigate('compra-venta')} className="flex-1 h-16 rounded-2xl border-white/5 font-black uppercase tracking-widest text-[10px] bg-background/50">Cerrar</Button>
                   <Button 
                      onClick={() => setStep(2)}
                      className="flex-[2] h-16 rounded-2xl bg-gradient-to-r from-primary to-primary/80 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-primary/20 group"
                   >
                      <div className="flex items-center gap-2">
                         <span>Continuar</span>
                         <ArrowRight className="size-4 group-hover:translate-x-1 transition-transform" />
                      </div>
                   </Button>
                </>
             ) : (
                <>
                   <Button variant="outline" onClick={() => setStep(1)} className="flex-1 h-16 rounded-2xl border-white/5 font-black uppercase tracking-widest text-[10px] bg-background/50">Vueltas</Button>
                   <Button 
                      disabled={isSubmitting}
                      onClick={handleSubmit}
                      className={`flex-[3] h-16 rounded-2xl text-white font-black uppercase tracking-widest text-[10px] shadow-2xl transition-all active:scale-[0.98] ${isPurchase ? 'bg-gradient-to-r from-red-600 to-rose-600 shadow-red-600/30' : 'bg-gradient-to-r from-emerald-600 to-green-600 shadow-emerald-600/30'}`}
                   >
                      {isSubmitting ? <Loader2 className="size-5 animate-spin mx-auto" /> : (
                         <div className="flex items-center justify-center gap-2">
                            <Save className="size-4" />
                            <span>Confirmar {isPurchase ? 'Gasto' : 'Ingreso'}</span>
                         </div>
                      )}
                   </Button>
                </>
             )}
          </div>
       </div>

       {/* Selection Drawers */}
       <SelectionDrawer
          open={showColorDropdown}
          onOpenChange={setShowColorDropdown}
          title="Coloración"
          showSearch
          options={colorOptions.map(c => ({ value: c, label: c }))}
          selectedValue={pigeonColor}
          onSelect={setPigeonColor}
       />
       <SelectionDrawer
          open={showBreedDropdown}
          onOpenChange={setShowBreedDropdown}
          title="Raza / Línea"
          showSearch
          options={breedOptions.map(b => ({ value: b, label: b }))}
          selectedValue={pigeonBreed}
          onSelect={setPigeonBreed}
       />
       <SelectionDrawer
          open={showRoleDropdown}
          onOpenChange={setShowRoleDropdown}
          title="Rol de Palomar"
          options={getRoleOptions()}
          selectedValue={pigeonRole}
          onSelect={setPigeonRole}
       />
       <SelectionDrawer
          open={showCategoryDropdown}
          onOpenChange={setShowCategoryDropdown}
          title="Categoría del Bien"
          options={ARTICLE_CATEGORIES.map(c => ({ value: c, label: c }))}
          selectedValue={articleCategory}
          onSelect={setArticleCategory}
       />
       <SelectionDrawer
          open={showPigeonDropdown}
          onOpenChange={setShowPigeonDropdown}
          title="Vincular Paloma"
          showSearch
          options={activePigeons.map(p => ({ 
             value: p.id, 
             label: `${p.name} (${p.color})`,
             description: conditionRoleGender(p.role, p.sex)
          }))}
          selectedValue={selectedPigeonId}
          onSelect={setSelectedPigeonId}
       />
    </div>
  );
}
