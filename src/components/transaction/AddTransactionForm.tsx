// ============================================
// FORMULARIO DE AGREGAR TRANSACCIÓN - PalomaGest
// Formulario multi-paso para registrar compra o venta
// de palomas o artículos.
//
// Pasos:
//   1. Tipo de transacción (COMPRA / VENTA)
//   2. Tipo de ítem (PALOMA / ARTÍCULO)
//   3. Campos específicos según la combinación:
//      - COMPRA + PALOMA: datos de paloma + precio + contacto
//      - COMPRA + ARTÍCULO: nombre + descripción + categoría + precio + contacto
//      - VENTA + PALOMA: seleccionar paloma activa + precio + contacto
//      - VENTA + ARTÍCULO: nombre + precio + contacto
//
// Botones: Guardar, Cancelar, X (cerrar)
// Al guardar: POST a /api/transactions, cerrar, toast de éxito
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

// ============================================
// Opciones de sexo
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Sin definir' },
];

// ============================================
// Roles base
// ============================================
const BASE_ROLES = [
  { value: 'SEDUCTOR', needsGender: true },
  { value: 'REPRODUCTOR', needsGender: true },
  { value: 'CORREDOR', needsGender: true },
  { value: 'CAPTURE', needsGender: false },
  { value: 'CHICK', needsGender: false },
  { value: 'UNDEFINED', needsGender: false },
];

// ============================================
// Categorías de artículos
// ============================================
const ARTICLE_CATEGORIES = [
  'Alimento',
  'Medicamento',
  'Accesorio',
  'Otro',
];

// ============================================
// Interfaces
// ============================================
interface ExistingPigeon {
  id: string;
  name: string;
  role: string;
  sex: string;
  color: string;
  photo: string | null;
}

export function AddTransactionForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario multi-paso ---
  const [step, setStep] = useState<1 | 2>(1);
  const [txType, setTxType] = useState<'PURCHASE' | 'SALE'>('PURCHASE');
  const [itemType, setItemType] = useState<'PIGEON' | 'ARTICLE'>('PIGEON');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Campos para compra de paloma ---
  const [pigeonName, setPigeonName] = useState('');
  const [pigeonColor, setPigeonColor] = useState('');
  const [pigeonSex, setPigeonSex] = useState<string>('MALE');
  const [pigeonRole, setPigeonRole] = useState('UNDEFINED');
  const [pigeonBreed, setPigeonBreed] = useState('');
  const [purchaseDate, setPurchaseDate] = useState('');

  // --- Campos para venta de paloma ---
  const [selectedPigeonId, setSelectedPigeonId] = useState('');

  // --- Campos para artículo ---
  const [articleName, setArticleName] = useState('');
  const [articleDescription, setArticleDescription] = useState('');
  const [articleCategory, setArticleCategory] = useState('');

  // --- Campos comunes ---
  const [value, setValue] = useState('');
  const [contact, setContact] = useState('');
  const [observations, setObservations] = useState('');

  // --- Estado para listas ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [activePigeons, setActivePigeons] = useState<ExistingPigeon[]>([]);

  // --- Dropdowns ---
  const [colorSearch, setColorSearch] = useState('');
  const [breedSearch, setBreedSearch] = useState('');
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showSexDropdown, setShowSexDropdown] = useState(false);
  const [showPigeonDropdown, setShowPigeonDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);
  const [pigeonSearch, setPigeonSearch] = useState('');

  // ============================================
  // Cargar datos iniciales
  // ============================================
  useEffect(() => {
    async function loadData() {
      try {
        const [colorsRes, breedsRes, pigeonsRes] = await Promise.all([
          apiFetch('/api/configurable-lists?type=colors'),
          apiFetch('/api/configurable-lists?type=breeds'),
          apiFetch('/api/pigeons?status=ACTIVE'),
        ]);

        if (colorsRes.ok) setColorOptions(await colorsRes.json());
        if (breedsRes.ok) setBreedOptions(await breedsRes.json());
        if (pigeonsRes.ok) setActivePigeons(await pigeonsRes.json());
      } catch (error) {
        console.error('Error al cargar datos:', error);
      }
    }
    loadData();
  }, []);

  // ============================================
  // Cerrar dropdowns al hacer clic fuera
  // ============================================
  // No longer needed with Drawers

  // ============================================
  // Filtrar opciones de color y raza
  // ============================================
  const filteredColors = colorSearch
    ? colorOptions.filter((c) => c.toLowerCase().includes(colorSearch.toLowerCase()))
    : colorOptions;
  const colorSuggestions = colorSearch && !colorOptions.some((c) => c.toLowerCase() === colorSearch.toLowerCase())
    ? [colorSearch, ...filteredColors]
    : filteredColors;

  const filteredBreeds = breedSearch
    ? breedOptions.filter((b) => b.toLowerCase().includes(breedSearch.toLowerCase()))
    : breedOptions;
  const breedSuggestions = breedSearch && !breedOptions.some((b) => b.toLowerCase() === breedSearch.toLowerCase())
    ? [breedSearch, ...filteredBreeds]
    : filteredBreeds;

  // ============================================
  // Roles con acondicionamiento de género
  // ============================================
  const getRoleOptions = useCallback(() => {
    return BASE_ROLES.map((r) => {
      const displayValue = r.needsGender ? conditionRoleGender(r.value, pigeonSex) : r.value;
      return { value: r.value, label: r.value === 'UNDEFINED' ? 'Sin Definir' : displayValue };
    });
  }, [pigeonSex]);


  // ============================================
  // Manejar envío del formulario
  // ============================================
  const handleSubmit = async () => {
    // Validaciones según tipo
    if (txType === 'PURCHASE' && itemType === 'PIGEON') {
      if (!pigeonName.trim()) { toast.error('El nombre de la paloma es obligatorio'); return; }
      if (!pigeonColor.trim()) { toast.error('El color es obligatorio'); return; }
      if (!pigeonRole || pigeonRole === 'UNDEFINED') { toast.error('Selecciona un rol'); return; }
    }
    if (txType === 'PURCHASE' && itemType === 'ARTICLE') {
      if (!articleName.trim()) { toast.error('El nombre del artículo es obligatorio'); return; }
    }
    if (txType === 'SALE' && itemType === 'PIGEON') {
      if (!selectedPigeonId) { toast.error('Selecciona la paloma a vender'); return; }
    }
    if (txType === 'SALE' && itemType === 'ARTICLE') {
      if (!articleName.trim()) { toast.error('El nombre del artículo es obligatorio'); return; }
    }
    if (!value || isNaN(Number(value)) || Number(value) < 0) {
      toast.error('El valor es obligatorio y debe ser positivo');
      return;
    }

    setIsSubmitting(true);

    try {
      const payload: Record<string, unknown> = {
        type: txType,
        itemType,
        value: Number(value),
        contact: contact.trim() || null,
        observations: observations.trim() || null,
      };

      if (txType === 'PURCHASE' && itemType === 'PIGEON') {
        payload.pigeonName = pigeonName.trim();
        payload.pigeonColor = pigeonColor.trim();
        payload.pigeonSex = pigeonSex;
        payload.pigeonRole = pigeonRole;
        payload.pigeonBreed = pigeonBreed.trim() || null;
        payload.pigeonBirthDate = null; // La fecha de compra no es la fecha de nacimiento
      }
      if (txType === 'PURCHASE' && itemType === 'ARTICLE') {
        payload.articleName = articleName.trim();
        payload.articleDescription = articleDescription.trim() || null;
        payload.articleCategory = articleCategory || null;
      }
      if (txType === 'SALE' && itemType === 'PIGEON') {
        payload.pigeonId = selectedPigeonId;
      }
      if (txType === 'SALE' && itemType === 'ARTICLE') {
        payload.articleName = articleName.trim();
      }

      const res = await apiFetch('/api/transactions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Error al registrar la transacción');
        setIsSubmitting(false);
        return;
      }

      const label = txType === 'PURCHASE' ? 'Compra' : 'Venta';
      toast.success(`${label} registrada exitosamente`);
      navigate('compra-venta');
    } catch (error) {
      console.error('Error al crear transacción:', error);
      toast.error('Error de conexión al guardar');
    } finally {
      setIsSubmitting(false);
    }
  };

  // ============================================
  // Renderizar el paso actual
  // ============================================
  const renderStep1 = () => (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      className="space-y-6"
    >
      {/* Selección de tipo de transacción */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium">Tipo de Transacción</Label>
        <div className="grid grid-cols-2 gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => setTxType('PURCHASE')}
            className={`flex flex-col items-center gap-2 p-5 rounded-xl transition-all border-2 ${
              txType === 'PURCHASE'
                ? 'border-red-500 bg-red-500/5'
                : 'border-border bg-card hover:border-red-500/30'
            }`}
          >
            <ShoppingCart className={`size-8 ${txType === 'PURCHASE' ? 'text-red-500' : 'text-muted-foreground'}`} />
            <span className={`text-sm font-semibold ${txType === 'PURCHASE' ? 'text-red-500' : 'text-foreground'}`}>
              Compra
            </span>
            <span className="text-[10px] text-muted-foreground">Dinero que sale</span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => setTxType('SALE')}
            className={`flex flex-col items-center gap-2 p-5 rounded-xl transition-all border-2 ${
              txType === 'SALE'
                ? 'border-emerald-500 bg-emerald-500/5'
                : 'border-border bg-card hover:border-emerald-500/30'
            }`}
          >
            <ShoppingBag className={`size-8 ${txType === 'SALE' ? 'text-emerald-500' : 'text-muted-foreground'}`} />
            <span className={`text-sm font-semibold ${txType === 'SALE' ? 'text-emerald-500' : 'text-foreground'}`}>
              Venta
            </span>
            <span className="text-[10px] text-muted-foreground">Dinero que entra</span>
          </motion.button>
        </div>
      </div>

      {/* Selección de tipo de ítem */}
      <div className="space-y-1.5">
        <Label className="text-sm font-medium">¿Qué deseas {txType === 'PURCHASE' ? 'comprar' : 'vender'}?</Label>
        <div className="grid grid-cols-2 gap-3">
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => setItemType('PIGEON')}
            className={`flex flex-col items-center gap-2 p-5 rounded-xl transition-all border-2 ${
              itemType === 'PIGEON'
                ? 'border-primary bg-primary/5'
                : 'border-border bg-card hover:border-primary/30'
            }`}
          >
            <Bird className={`size-8 ${itemType === 'PIGEON' ? 'text-primary' : 'text-muted-foreground'}`} />
            <span className={`text-sm font-semibold ${itemType === 'PIGEON' ? 'text-primary' : 'text-foreground'}`}>
              Paloma
            </span>
          </motion.button>
          <motion.button
            type="button"
            whileTap={{ scale: 0.97 }}
            onClick={() => setItemType('ARTICLE')}
            className={`flex flex-col items-center gap-2 p-5 rounded-xl transition-all border-2 ${
              itemType === 'ARTICLE'
                ? 'border-primary bg-primary/5'
                : 'border-border bg-card hover:border-primary/30'
            }`}
          >
            <Package className={`size-8 ${itemType === 'ARTICLE' ? 'text-primary' : 'text-muted-foreground'}`} />
            <span className={`text-sm font-semibold ${itemType === 'ARTICLE' ? 'text-primary' : 'text-foreground'}`}>
              Artículo
            </span>
          </motion.button>
        </div>
      </div>
    </motion.div>
  );

  // ============================================
  // Campos específicos según la combinación tipo + ítem
  // ============================================
  const renderStep2 = () => {
    // --- COMPRA DE PALOMA ---
    if (txType === 'PURCHASE' && itemType === 'PIGEON') {
      const currentRoles = getRoleOptions();
      const filteredPigeonsSale = pigeonSearch
        ? activePigeons.filter((p) => p.name.toLowerCase().includes(pigeonSearch.toLowerCase()))
        : activePigeons;

      return (
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
          <div className="flex items-center gap-2 py-1">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Datos de la Paloma</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Nombre */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium">Nombre <span className="text-destructive">*</span></Label>
            <Input value={pigeonName} onChange={(e) => setPigeonName(e.target.value)} placeholder="Nombre de la paloma" className="rounded-lg" />
          </div>

          {/* Color */}
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Color <span className="text-destructive">*</span></Label>
            <div className="relative">
              <div className="flex items-center gap-2">
                <Palette className="size-4 text-muted-foreground flex-shrink-0" />
                <Input readOnly value={pigeonColor} onClick={() => setShowColorDropdown(true)} placeholder="Seleccionar color" className="rounded-lg cursor-pointer" />
              </div>
              <SelectionDrawer
                open={showColorDropdown}
                onOpenChange={setShowColorDropdown}
                title="Seleccionar Color"
                description="Elige un color o escribe uno nuevo"
                showSearch
                searchPlaceholder="Buscar o agregar color..."
                options={colorSuggestions.map((c) => ({ value: c, label: c }))}
                selectedValue={pigeonColor}
                onSelect={(v) => { setPigeonColor(v); setColorSearch(''); }}
                emptyMessage="Escribe un color nuevo para agregarlo"
              />
            </div>
          </div>

          {/* Sexo */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium">Sexo <span className="text-destructive">*</span></Label>
            <div className="grid grid-cols-3 gap-2">
              {SEX_OPTIONS.map((opt) => (
                <motion.button key={opt.value} type="button" whileTap={{ scale: 0.97 }} onClick={() => setPigeonSex(opt.value)} className={`py-2.5 px-2 rounded-lg text-sm font-medium transition-all border ${pigeonSex === opt.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-foreground border-border hover:border-primary/50'}`}>{opt.label}</motion.button>
              ))}
            </div>
          </div>

          {/* Rol */}
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Rol <span className="text-destructive">*</span></Label>
            <div className="relative">
              <Input readOnly value={pigeonRole === 'UNDEFINED' ? 'Sin Definir' : conditionRoleGender(pigeonRole, pigeonSex)} onClick={() => setShowRoleDropdown(true)} placeholder="Seleccionar rol" className="rounded-lg cursor-pointer" />
              <SelectionDrawer
                open={showRoleDropdown}
                onOpenChange={setShowRoleDropdown}
                title="Seleccionar Rol"
                description="Elige la función de la paloma"
                options={currentRoles}
                selectedValue={pigeonRole}
                onSelect={setPigeonRole}
              />
            </div>
          </div>

          {/* Raza */}
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Raza</Label>
            <div className="relative">
              <Input readOnly value={pigeonBreed} onClick={() => setShowBreedDropdown(true)} placeholder="Seleccionar raza" className="rounded-lg cursor-pointer" />
              <SelectionDrawer
                open={showBreedDropdown}
                onOpenChange={setShowBreedDropdown}
                title="Seleccionar Raza"
                description="Elige la raza de la paloma"
                showSearch
                searchPlaceholder="Buscar o agregar raza..."
                options={breedSuggestions.map((b) => ({ value: b, label: b }))}
                selectedValue={pigeonBreed}
                onSelect={(v) => { setPigeonBreed(v); setBreedSearch(''); }}
                emptyMessage="Escribe una raza nueva para agregarla"
              />
            </div>
          </div>

          {/* Fecha de Compra */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><Calendar className="size-3.5 inline mr-1" />Fecha de Compra</Label>
            <Input type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} className="rounded-lg" max={new Date().toISOString().split('T')[0]} />
          </div>

          {/* Valor */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><DollarSign className="size-3.5 inline mr-1" />Valor (Precio) <span className="text-destructive">*</span></Label>
            <Input type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" min="0" step="0.01" className="rounded-lg" />
          </div>

          {/* Contacto */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><Phone className="size-3.5 inline mr-1" />Contacto</Label>
            <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contacto del vendedor" className="rounded-lg" />
          </div>

          {/* Observaciones */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><FileText className="size-3.5 inline mr-1" />Observaciones</Label>
            <Textarea value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Observaciones..." className="rounded-lg resize-none min-h-[80px]" rows={3} />
          </div>
        </motion.div>
      );
    }

    // --- VENTA DE PALOMA ---
    if (txType === 'SALE' && itemType === 'PIGEON') {
      const filteredPigeonsSale = pigeonSearch
        ? activePigeons.filter((p) => p.name.toLowerCase().includes(pigeonSearch.toLowerCase()))
        : activePigeons;
      const selPigeon = activePigeons.find((p) => p.id === selectedPigeonId);

      return (
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
          <div className="flex items-center gap-2 py-1">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Seleccionar Paloma</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Select de paloma */}
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Paloma a Vender <span className="text-destructive">*</span></Label>
            <div className="relative">
              <Input readOnly value={selPigeon ? `${selPigeon.name} (${selPigeon.color})` : ''} onClick={() => setShowPigeonDropdown(true)} placeholder="Buscar paloma activa..." className="rounded-lg cursor-pointer" />
              <SelectionDrawer
                open={showPigeonDropdown}
                onOpenChange={setShowPigeonDropdown}
                title="Seleccionar Paloma a Vender"
                description="Palomas activas disponibles"
                showSearch
                options={filteredPigeonsSale.map((p) => ({ value: p.id, label: `${p.name} — ${p.role} (${p.color})` }))}
                selectedValue={selectedPigeonId}
                onSelect={(v) => { setSelectedPigeonId(v); setPigeonSearch(''); }}
              />
            </div>
          </div>

          {/* Valor */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><DollarSign className="size-3.5 inline mr-1" />Valor de Venta <span className="text-destructive">*</span></Label>
            <Input type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" min="0" step="0.01" className="rounded-lg" />
          </div>

          {/* Contacto comprador */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><User className="size-3.5 inline mr-1" />Contacto del Comprador</Label>
            <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Nombre o teléfono del comprador" className="rounded-lg" />
          </div>

          {/* Observaciones */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><FileText className="size-3.5 inline mr-1" />Observaciones</Label>
            <Textarea value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Observaciones de la venta..." className="rounded-lg resize-none min-h-[80px]" rows={3} />
          </div>
        </motion.div>
      );
    }

    // --- COMPRA DE ARTÍCULO ---
    if (txType === 'PURCHASE' && itemType === 'ARTICLE') {
      return (
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
          <div className="flex items-center gap-2 py-1">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Datos del Artículo</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          {/* Nombre */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium">Nombre del Artículo <span className="text-destructive">*</span></Label>
            <Input value={articleName} onChange={(e) => setArticleName(e.target.value)} placeholder="Nombre del artículo" className="rounded-lg" />
          </div>

          {/* Descripción */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><FileText className="size-3.5 inline mr-1" />Descripción</Label>
            <Textarea value={articleDescription} onChange={(e) => setArticleDescription(e.target.value)} placeholder="Descripción del artículo..." className="rounded-lg resize-none min-h-[70px]" rows={2} />
          </div>

          {/* Categoría */}
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium"><Box className="size-3.5 inline mr-1" />Categoría</Label>
            <div className="relative">
              <Input readOnly value={articleCategory || 'Seleccionar...'} onClick={() => setShowCategoryDropdown(true)} placeholder="Categoría" className="rounded-lg cursor-pointer" />
              <SelectionDrawer
                open={showCategoryDropdown}
                onOpenChange={setShowCategoryDropdown}
                title="Seleccionar Categoría"
                description="Elige la categoría del artículo"
                options={ARTICLE_CATEGORIES.map((c) => ({ value: c, label: c }))}
                selectedValue={articleCategory}
                onSelect={setArticleCategory}
              />
            </div>
          </div>

          {/* Valor */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><DollarSign className="size-3.5 inline mr-1" />Valor <span className="text-destructive">*</span></Label>
            <Input type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" min="0" step="0.01" className="rounded-lg" />
          </div>

          {/* Contacto */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><Phone className="size-3.5 inline mr-1" />Contacto</Label>
            <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contacto del vendedor" className="rounded-lg" />
          </div>

          {/* Observaciones */}
          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><Tag className="size-3.5 inline mr-1" />Observaciones</Label>
            <Textarea value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Observaciones..." className="rounded-lg resize-none min-h-[70px]" rows={2} />
          </div>
        </motion.div>
      );
    }

    // --- VENTA DE ARTÍCULO ---
    if (txType === 'SALE' && itemType === 'ARTICLE') {
      return (
        <motion.div initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-5">
          <div className="flex items-center gap-2 py-1">
            <div className="flex-1 h-px bg-border" />
            <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Datos del Artículo</span>
            <div className="flex-1 h-px bg-border" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-medium">Nombre del Artículo <span className="text-destructive">*</span></Label>
            <Input value={articleName} onChange={(e) => setArticleName(e.target.value)} placeholder="Nombre del artículo" className="rounded-lg" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><DollarSign className="size-3.5 inline mr-1" />Valor de Venta <span className="text-destructive">*</span></Label>
            <Input type="number" value={value} onChange={(e) => setValue(e.target.value)} placeholder="0.00" min="0" step="0.01" className="rounded-lg" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><User className="size-3.5 inline mr-1" />Contacto del Comprador</Label>
            <Input value={contact} onChange={(e) => setContact(e.target.value)} placeholder="Contacto del comprador" className="rounded-lg" />
          </div>

          <div className="space-y-1.5">
            <Label className="text-sm font-medium"><Tag className="size-3.5 inline mr-1" />Observaciones</Label>
            <Textarea value={observations} onChange={(e) => setObservations(e.target.value)} placeholder="Observaciones..." className="rounded-lg resize-none min-h-[70px]" rows={2} />
          </div>
        </motion.div>
      );
    }

    return null;
  };

  const isPurchase = txType === 'PURCHASE';

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-background overflow-y-auto"
    >
      {/* Cabecera */}
      <div className="sticky top-0 z-10 glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className={`size-8 rounded-lg flex items-center justify-center ${isPurchase ? 'bg-red-500/10' : 'bg-emerald-500/10'}`}>
              <DollarSign className={`size-4 ${isPurchase ? 'text-red-500' : 'text-emerald-500'}`} />
            </div>
            <h1 className="text-lg font-bold text-foreground">
              {step === 1 ? 'Nueva Transacción' : `${isPurchase ? 'Compra' : 'Venta'} de ${itemType === 'PIGEON' ? 'Paloma' : 'Artículo'}`}
            </h1>
          </div>
          <motion.button whileTap={{ scale: 0.9 }} onClick={() => navigate('compra-venta')} className="size-8 flex items-center justify-center rounded-lg hover:bg-muted">
            <X className="size-5 text-muted-foreground" />
          </motion.button>
        </div>

        {/* Indicador de pasos */}
        <div className="flex items-center gap-2 mt-3 px-1">
          <div className={`h-1 flex-1 rounded-full transition-colors ${step === 1 ? (isPurchase ? 'bg-red-500' : 'bg-emerald-500') : (isPurchase ? 'bg-red-500' : 'bg-emerald-500')}`} />
          <div className={`h-1 flex-1 rounded-full transition-colors ${step === 2 ? (isPurchase ? 'bg-red-500' : 'bg-emerald-500') : 'bg-border'}`} />
        </div>
      </div>

      {/* Contenido del formulario */}
      <div className="px-4 py-4 pb-32">
        <AnimatePresence mode="wait">
          {step === 1 ? renderStep1() : renderStep2()}
        </AnimatePresence>
      </div>

      {/* Barra inferior con botones */}
      <div className="fixed bottom-0 left-0 right-0 z-10">
        <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
          <div className="flex gap-3">
            {step === 1 ? (
              <>
                <Button variant="outline" className="flex-1 rounded-lg" onClick={() => navigate('compra-venta')}>
                  Cancelar
                </Button>
                <Button
                  className={`flex-1 rounded-lg text-white bg-gradient-to-r ${
                    isPurchase ? 'from-red-500 to-rose-500' : 'from-emerald-500 to-green-500'
                  }`}
                  onClick={() => setStep(2)}
                >
                  Siguiente
                  <ArrowRight className="size-4 ml-1" />
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" className="flex-1 rounded-lg" onClick={() => setStep(1)}>
                  <ArrowLeft className="size-4 mr-1" />
                  Atrás
                </Button>
                <Button
                  className={`flex-1 rounded-lg text-white bg-gradient-to-r ${
                    isPurchase ? 'from-red-500 to-rose-500' : 'from-emerald-500 to-green-500'
                  }`}
                  onClick={handleSubmit}
                  disabled={isSubmitting}
                >
                  <Save className="size-4 mr-1.5" />
                  {isSubmitting ? 'Guardando...' : 'Guardar'}
                </Button>
              </>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
}
