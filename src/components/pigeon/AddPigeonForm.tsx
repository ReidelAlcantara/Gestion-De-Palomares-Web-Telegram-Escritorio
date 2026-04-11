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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { conditionRoleGender } from '@/lib/age-calculator';
import { toast } from 'sonner';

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
  { value: 'Seductor', needsGender: true },
  { value: 'Reproductor', needsGender: true },
  { value: 'Corredor', needsGender: true },
  { value: 'Captura', needsGender: false },
  { value: 'Pichón', needsGender: false },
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
        const colorsRes = await fetch('/api/configurable-lists?type=colors');
        if (colorsRes.ok) {
          const colors: string[] = await colorsRes.json();
          setColorOptions(colors);
        }

        // Cargar razas configuradas
        const breedsRes = await fetch('/api/configurable-lists?type=breeds');
        if (breedsRes.ok) {
          const breeds: string[] = await breedsRes.json();
          setBreedOptions(breeds);
        }

        // Cargar palomas existentes para selects de madre/padre
        const pigeonsRes = await fetch('/api/pigeons?status=ACTIVE');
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
        observations: observations.trim() || null,
      };

      // Enviar petición POST para crear la paloma
      const res = await fetch('/api/pigeons', {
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

  // ============================================
  // Función helper para renderizar un select dropdown personalizado
  // ============================================
  const renderDropdown = (
    show: boolean,
    setShow: (v: boolean) => void,
    options: { value: string; label: string }[],
    selectedValue: string,
    onSelect: (value: string) => void,
    placeholder: string
  ) => (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -5, scaleY: 0.95 }}
          animate={{ opacity: 1, y: 0, scaleY: 1 }}
          exit={{ opacity: 0, y: -5, scaleY: 0.95 }}
          transition={{ duration: 0.15 }}
          className="absolute z-30 top-full left-0 right-0 mt-1 max-h-40 overflow-y-auto custom-scrollbar bg-popover border border-border rounded-lg shadow-lg"
        >
          {options.length === 0 ? (
            <div className="px-3 py-2 text-sm text-muted-foreground">
              Sin opciones disponibles
            </div>
          ) : (
            options.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelect(opt.value);
                  setShow(false);
                }}
                className={`
                  w-full text-left px-3 py-2 text-sm transition-colors
                  hover:bg-accent
                  ${selectedValue === opt.value ? 'bg-accent text-accent-foreground font-medium' : 'text-foreground'}
                `}
              >
                {opt.label}
              </button>
            ))
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  const currentRoles = getRoleOptions();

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

        {/* Campo: Color (obligatorio, combobox) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Color <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <div className="flex items-center gap-2">
              <Palette className="size-4 text-muted-foreground flex-shrink-0" />
              <Input
                value={colorSearch || color}
                onChange={(e) => {
                  setColorSearch(e.target.value);
                  setColor(e.target.value);
                  setShowColorDropdown(true);
                }}
                onFocus={() => setShowColorDropdown(true)}
                onClick={(e) => e.stopPropagation()}
                placeholder="Seleccionar o escribir color"
                className="rounded-lg"
              />
            </div>
            {renderDropdown(
              showColorDropdown,
              setShowColorDropdown,
              colorSuggestions.map((c) => ({ value: c, label: c })),
              color,
              (v) => {
                setColor(v);
                setColorSearch('');
              },
              'Seleccionar color'
            )}
          </div>
        </div>

        {/* Campo: Raza (opcional, combobox) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">Raza</Label>
          <div className="relative">
            <Input
              value={breedSearch || breed}
              onChange={(e) => {
                setBreedSearch(e.target.value);
                setBreed(e.target.value);
                setShowBreedDropdown(true);
              }}
              onFocus={() => setShowBreedDropdown(true)}
              onClick={(e) => e.stopPropagation()}
              placeholder="Seleccionar o escribir raza"
              className="rounded-lg"
            />
            {renderDropdown(
              showBreedDropdown,
              setShowBreedDropdown,
              breedSuggestions.map((b) => ({ value: b, label: b })),
              breed,
              (v) => {
                setBreed(v);
                setBreedSearch('');
              },
              'Seleccionar raza'
            )}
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
                  if (role !== 'Captura' && role !== 'Pichón' && role !== 'UNDEFINED') {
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

        {/* Campo: Rol (requerido, select con acondicionamiento de género) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Rol <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <Input
              readOnly
              value={role === 'UNDEFINED' ? 'Sin Definir' : conditionRoleGender(role, sex)}
              onClick={(e) => {
                e.stopPropagation();
                setShowRoleDropdown(!showRoleDropdown);
              }}
              placeholder="Seleccionar rol"
              className="rounded-lg cursor-pointer"
            />
            {renderDropdown(
              showRoleDropdown,
              setShowRoleDropdown,
              currentRoles,
              role,
              (v) => setRole(v),
              'Seleccionar rol'
            )}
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
                onClick={(e) => {
                  e.stopPropagation();
                  setShowMotherDropdown(!showMotherDropdown);
                }}
                placeholder="Seleccionar madre"
                className="rounded-lg cursor-pointer"
              />
              {renderDropdown(
                showMotherDropdown,
                setShowMotherDropdown,
                femalePigeons.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.color})`,
                })),
                motherId,
                setMotherId,
                'Seleccionar madre'
              )}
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
                onClick={(e) => {
                  e.stopPropagation();
                  setShowFatherDropdown(!showFatherDropdown);
                }}
                placeholder="Seleccionar padre"
                className="rounded-lg cursor-pointer"
              />
              {renderDropdown(
                showFatherDropdown,
                setShowFatherDropdown,
                malePigeons.map((p) => ({
                  value: p.id,
                  label: `${p.name} (${p.color})`,
                })),
                fatherId,
                setFatherId,
                'Seleccionar padre'
              )}
            </div>
          </div>
        )}

        {/* Campo: Foto (placeholder - no funcional por ahora) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Eye className="size-3.5 inline mr-1" />
            Foto
          </Label>
          <div className="glass-card rounded-lg p-4 flex flex-col items-center justify-center gap-2 text-muted-foreground">
            <Bird className="size-8 opacity-30" />
            <span className="text-xs">La funcionalidad de fotos estará disponible pronto</span>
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
