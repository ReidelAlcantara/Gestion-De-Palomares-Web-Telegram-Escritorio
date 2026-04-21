// ============================================
// FORMULARIO DE AGREGAR PALOMA - PalomaGest
// Modal/Sheet para registrar una nueva paloma en el palomar.
//
// Campos del formulario:
//   - Nombre (requerido)
//   - Color (requerido, combobox con opciones configuradas + historial)
//   - Raza (opcional, combobox)
//   - Sexo (requerido, select)
//   - Fecha de Nacimiento (opcional, date input)
//   - Rol (requerido, select con acondicionamiento de género)
//   - Madre (opcional, select de palomas existentes)
//   - Padre (opcional, select de palomas existentes)
//   - Foto (opcional, placeholder)
//   - Observaciones (opcional, textarea)
//
// Comportamiento dinámico:
//   - Al cambiar el sexo, las etiquetas de roles se actualizan
//     (Seductor/Seductora, Reproductor/Reproductora, etc.)
//   - Color/Raza: se obtienen de la API de listas configurables
//     y también se incluyen valores usados previamente
//
// Botones: Guardar (abajo derecha), Cancelar (abajo izquierda), X (arriba derecha)
// Al guardar: POST a /api/pigeons, cerrar, refrescar lista, toast de éxito
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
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
} from 'lucide-react';
import { useRef } from 'react';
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

// ============================================
// Opciones de sexo disponibles
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Sin definir' },
];

// ============================================
// Roles base (sin condicionamiento de género)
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
// Datos de una paloma existente (para selects de padre/madre)
// ============================================
interface ExistingPigeon {
  id: string;
  name: string;
  sex: string;
  color: string;
}

export function AddPigeonForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [name, setName] = useState('');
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

  // --- Estado para listas configurables ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);

  // --- Estado para filtros de colores/razas personalizados ---
  const [colorSearch, setColorSearch] = useState('');
  const [breedSearch, setBreedSearch] = useState('');

  // --- Estado para mostrar selects desplegados ---
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [showMotherDropdown, setShowMotherDropdown] = useState(false);
  const [showFatherDropdown, setShowFatherDropdown] = useState(false);

  // ============================================
  // Cargar datos iniciales: listas configurables y palomas existentes
  // ============================================
  useEffect(() => {
    async function loadData() {
      try {
        // Cargar colores configurados
        const colorsRes = await apiFetch('/api/configurable-lists?type=colors');
        if (colorsRes.ok) {
          const colors: string[] = await colorsRes.json();
          setColorOptions(colors);
        }

        // Cargar razas configuradas
        const breedsRes = await apiFetch('/api/configurable-lists?type=breeds');
        if (breedsRes.ok) {
          const breeds: string[] = await breedsRes.json();
          setBreedOptions(breeds);
        }

        // Cargar palomas existentes para selects de madre/padre
        const pigeonsRes = await apiFetch('/api/pigeons?status=ACTIVE');
        if (pigeonsRes.ok) {
          const pigeons: ExistingPigeon[] = await pigeonsRes.json();
          setExistingPigeons(pigeons);
        }
      } catch (error) {
        console.error('Error al cargar datos iniciales:', error);
      }
    }
    loadData();
  }, []);

  // ============================================
  // Manejar selección de foto y subida
  // ============================================
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // 1. Mostrar preview local
    const localUrl = URL.createObjectURL(file);
    setPreviewUrl(localUrl);
    setIsUploading(true);

    try {
      // 2. Convertir a Base64 para el API de upload
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        
        // 3. Subir a Cloudinary vía nuestra API
        const res = await apiFetch('/api/upload', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            image: base64,
            filename: `pigeon-${Date.now()}`
          }),
        });

        if (res.ok) {
          const data = await res.json();
          setPhotoUrl(data.url);
          toast.success('Foto lista');
        } else {
          toast.error('Error al subir la foto');
          setPreviewUrl(null);
        }
        setIsUploading(false);
      };
      reader.readAsDataURL(file);
    } catch (error) {
      console.error('Error uploading photo:', error);
      toast.error('Error de conexión al subir foto');
      setIsUploading(false);
      setPreviewUrl(null);
    }
  };

  const removePhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    setPhotoUrl(null);
    setPreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  // ============================================
  // Obtener roles con acondicionamiento de género aplicado
  // ============================================
  const getRoleOptions = useCallback(() => {
    return BASE_ROLES.map((r) => {
      const displayValue = r.needsGender
        ? conditionRoleGender(r.value, sex)
        : r.value;
      const displayLabel =
        r.value === 'UNDEFINED' ? 'Sin Definir' : displayValue;
      return { value: r.value, label: displayLabel };
    });
  }, [sex]);

  // ============================================
  // Cerrar dropdowns al hacer clic fuera
  // ============================================
  // No longer needed with Drawers
  /*
  useEffect(() => {
    function handleClickOutside() {
      setShowColorDropdown(false);
      setShowBreedDropdown(false);
      setShowRoleDropdown(false);
      setShowMotherDropdown(false);
      setShowFatherDropdown(false);
    }
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);
  */

  // ============================================
  // Filtrar opciones de color según búsqueda
  // ============================================
  const filteredColors = colorSearch
    ? colorOptions.filter((c) =>
        c.toLowerCase().includes(colorSearch.toLowerCase())
      )
    : colorOptions;

  // Si el usuario escribió algo que no está en la lista, mostrarlo como opción
  const colorSuggestions =
    colorSearch && !colorOptions.some((c) => c.toLowerCase() === colorSearch.toLowerCase())
      ? [colorSearch, ...filteredColors]
      : filteredColors;

  // ============================================
  // Filtrar opciones de raza según búsqueda
  // ============================================
  const filteredBreeds = breedSearch
    ? breedOptions.filter((b) =>
        b.toLowerCase().includes(breedSearch.toLowerCase())
      )
    : breedOptions;

  const breedSuggestions =
    breedSearch && !breedOptions.some((b) => b.toLowerCase() === breedSearch.toLowerCase())
      ? [breedSearch, ...filteredBreeds]
      : filteredBreeds;

  // ============================================
  // Filtrar palomas para select de madre (solo hembras)
  // ============================================
  const femalePigeons = existingPigeons.filter((p) => p.sex === 'FEMALE');

  // ============================================
  // Filtrar palomas para select de padre (solo machos)
  // ============================================
  const malePigeons = existingPigeons.filter((p) => p.sex === 'MALE');

  // ============================================
  // Manejar guardado de la nueva paloma
  // ============================================
  const handleSubmit = async () => {
    // Validaciones de campos requeridos
    if (!name.trim()) {
      toast.error('El nombre es obligatorio');
      return;
    }
    if (!color.trim()) {
      toast.error('El color es obligatorio');
      return;
    }
    if (!role || role === 'UNDEFINED') {
      toast.error('Selecciona un rol para la paloma');
      return;
    }

    setIsSubmitting(true);

    try {
      // Construir el payload para la API
      const payload: Record<string, unknown> = {
        name: name.trim(),
        color: color.trim(),
        breed: breed.trim() || null,
        sex,
        role,
        birthDate: birthDate || null,
        motherId: motherId || null,
        fatherId: fatherId || null,
        photo: photoUrl || null,
        observations: observations.trim() || null,
      };

      // Enviar petición POST para crear la paloma
      const res = await apiFetch('/api/pigeons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Error al guardar la paloma');
        setIsSubmitting(false);
        return;
      }

      // Éxito: cerrar formulario y mostrar toast
      toast.success(`"${name.trim()}" registrada exitosamente`);
      navigate('mi-palomar');
    } catch (error) {
      console.error('Error al crear paloma:', error);
      toast.error('Error de conexión al guardar');
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentRoles = getRoleOptions();

  // Helper para manejar selección y cierre automático
  const handleSelection = (setter: (v: string) => void, drawerSetter: (v: boolean) => void) => (val: string) => {
    setter(val);
    drawerSetter(false);
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-background overflow-y-auto"
    >
      {/* Cabecera del formulario */}
      <div className="sticky top-0 z-10 glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="size-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Bird className="size-4 text-primary" />
            </div>
            <h1 className="text-lg font-bold text-foreground">Nueva Paloma</h1>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('mi-palomar')}
            className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <X className="size-5 text-muted-foreground" />
          </motion.button>
        </div>
      </div>

      {/* Contenido del formulario */}
      <div className="px-4 py-4 space-y-5 pb-32">
        {/* Campo: Nombre (obligatorio) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            Nombre <span className="text-destructive">*</span>
          </Label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Nombre de la paloma"
            className="rounded-lg"
          />
        </div>

        {/* Campo: Color (obligatorio, combobox → Drawer) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Color <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <div className="flex items-center gap-2">
              <Palette className="size-4 text-muted-foreground flex-shrink-0" />
              <Input
                readOnly
                value={color}
                onClick={() => setShowColorDropdown(true)}
                placeholder="Seleccionar color"
                className="rounded-lg cursor-pointer"
              />
            </div>
            <SelectionDrawer
              open={showColorDropdown}
              onOpenChange={setShowColorDropdown}
              title="Seleccionar Color"
              description="Elige un color o escribe uno nuevo"
              showSearch
              searchPlaceholder="Buscar o agregar color..."
              options={colorSuggestions.map((c) => ({ value: c, label: c }))}
              selectedValue={color}
              onSelect={(v) => {
                setColor(v);
                setColorSearch('');
              }}
              emptyMessage="Escribe un color nuevo para agregarlo"
            />
          </div>
        </div>

        {/* Campo: Raza (opcional, combobox → Drawer) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">Raza</Label>
          <div className="relative">
            <Input
              readOnly
              value={breed}
              onClick={() => setShowBreedDropdown(true)}
              placeholder="Seleccionar raza"
              className="rounded-lg cursor-pointer"
            />
            <SelectionDrawer
              open={showBreedDropdown}
              onOpenChange={setShowBreedDropdown}
              title="Seleccionar Raza"
              description="Elige la raza de la paloma"
              showSearch
              searchPlaceholder="Buscar o agregar raza..."
              options={breedSuggestions.map((b) => ({ value: b, label: b }))}
              selectedValue={breed}
              onSelect={(v) => {
                setBreed(v);
                setBreedSearch('');
              }}
              emptyMessage="Escribe una raza nueva para agregarla"
            />
          </div>
        </div>

        {/* Campo: Sexo (requerido, select) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            Sexo <span className="text-destructive">*</span>
          </Label>
          <div className="grid grid-cols-3 gap-2">
            {SEX_OPTIONS.map((opt) => (
              <motion.button
                key={opt.value}
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  setSex(opt.value);
                  // Resetear el rol cuando cambia el sexo para forzar re-selección
                  if (role !== 'CAPTURE' && role !== 'CHICK' && role !== 'UNDEFINED') {
                    setRole(conditionRoleGender(role, opt.value) === role ? role : 'UNDEFINED');
                  }
                }}
                className={`
                  py-2.5 px-2 rounded-lg text-sm font-medium transition-all border
                  ${sex === opt.value
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-card text-foreground border-border hover:border-primary/50'
                  }
                `}
              >
                {opt.label}
              </motion.button>
            ))}
          </div>
        </div>

        {/* Campo: Fecha de Nacimiento (opcional) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Calendar className="size-3.5 inline mr-1" />
            Fecha de Nacimiento
          </Label>
          <Input
            type="date"
            value={birthDate}
            onChange={(e) => setBirthDate(e.target.value)}
            className="rounded-lg"
            max={new Date().toISOString().split('T')[0]}
          />
          {birthDate && (
            <p className="text-xs text-muted-foreground">
              La edad se calculará automáticamente
            </p>
          )}
        </div>

        {/* Campo: Rol (requerido, select con acondicionamiento de género → Drawer) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Rol <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <Input
              readOnly
              value={role === 'UNDEFINED' ? 'Sin Definir' : conditionRoleGender(role, sex)}
              onClick={() => setShowRoleDropdown(true)}
              placeholder="Seleccionar rol"
              className="rounded-lg cursor-pointer"
            />
            <SelectionDrawer
              open={showRoleDropdown}
              onOpenChange={setShowRoleDropdown}
              title="Seleccionar Rol"
              description="Elige la función de la paloma"
              options={currentRoles}
              selectedValue={role}
              onSelect={(v) => setRole(v)}
            />
          </div>
        </div>

        {/* Campo: Madre (opcional, select de hembras) */}
        {femalePigeons.length > 0 && (
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Madre</Label>
            <div className="relative">
              <Input
                readOnly
                value={
                  motherId
                    ? femalePigeons.find((p) => p.id === motherId)?.name || ''
                    : ''
                }
                onClick={() => setShowMotherDropdown(true)}
                placeholder="Seleccionar madre"
                className="rounded-lg cursor-pointer"
              />
              <SelectionDrawer
                open={showMotherDropdown}
                onOpenChange={setShowMotherDropdown}
                title="Seleccionar Madre"
                description="Busca una hembra registrada"
                showSearch
                options={femalePigeons.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.color})`,
                }))}
                selectedValue={motherId}
                onSelect={setMotherId}
              />
            </div>
          </div>
        )}

        {/* Campo: Padre (opcional, select de machos) */}
        {malePigeons.length > 0 && (
          <div className="space-y-1.5 relative">
            <Label className="text-sm font-medium">Padre</Label>
            <div className="relative">
              <Input
                readOnly
                value={
                  fatherId
                    ? malePigeons.find((p) => p.id === fatherId)?.name || ''
                    : ''
                }
                onClick={() => setShowFatherDropdown(true)}
                placeholder="Seleccionar padre"
                className="rounded-lg cursor-pointer"
              />
              <SelectionDrawer
                open={showFatherDropdown}
                onOpenChange={setShowFatherDropdown}
                title="Seleccionar Padre"
                description="Busca un macho registrado"
                showSearch
                options={malePigeons.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.color})`,
                }))}
                selectedValue={fatherId}
                onSelect={setFatherId}
              />
            </div>
          </div>
        )}

        {/* Campo: Foto (Implementado con Vercel Blob) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Camera className="size-3.5 inline mr-1" />
            Foto de la Paloma
          </Label>
          <input
            type="file"
            ref={fileInputRef}
            onChange={handleFileChange}
            accept="image/*"
            className="hidden"
          />
          
          <div 
            onClick={() => fileInputRef.current?.click()}
            className={`
              relative glass-card rounded-2xl p-4 flex flex-col items-center justify-center gap-3 border-2 border-dashed transition-all cursor-pointer
              ${previewUrl ? 'border-primary/50 bg-primary/5' : 'border-muted-foreground/20 hover:border-primary/30'}
              ${isUploading ? 'opacity-70 pointer-events-none' : ''}
            `}
          >
            {previewUrl ? (
              <div className="relative group size-24">
                <img 
                  src={previewUrl} 
                  alt="Preview" 
                  className="size-full object-cover rounded-xl shadow-md border-2 border-white/50" 
                />
                {isUploading ? (
                  <div className="absolute inset-0 bg-black/40 rounded-xl flex items-center justify-center">
                    <Loader2 className="size-6 text-white animate-spin" />
                  </div>
                ) : (
                  <button
                    onClick={removePhoto}
                    className="absolute -top-2 -right-2 size-6 bg-destructive text-white rounded-full flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="size-12 rounded-xl bg-muted flex items-center justify-center">
                  <Camera className="size-6 text-muted-foreground" />
                </div>
                <div className="text-center">
                  <span className="text-xs font-medium block">Toca para agregar foto</span>
                  <span className="text-[10px] text-muted-foreground mt-0.5 block">JPG, PNG o WebP (Máx. 5MB)</span>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Campo: Observaciones (opcional, textarea) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <FileText className="size-3.5 inline mr-1" />
            Observaciones
          </Label>
          <Textarea
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Notas adicionales sobre la paloma..."
            className="rounded-lg resize-none min-h-[80px]"
            rows={3}
          />
        </div>
      </div>

      {/* Barra inferior con botones Guardar y Cancelar */}
      <div className="fixed bottom-0 left-0 right-0 z-10">
        <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 rounded-lg"
              onClick={() => navigate('mi-palomar')}
            >
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-primary to-secondary text-white"
              onClick={handleSubmit}
              disabled={isSubmitting}
            >
              <Save className="size-4 mr-1.5" />
              {isSubmitting ? 'Guardando...' : 'Guardar'}
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
