// ============================================
// FORMULARIO DE AGREGAR CAPTURA - PalomaGest
// Formulario completo para registrar una nueva captura.
//
// Campos:
//   - Palomo Seductor: select de palomas (SEDUCTOR primero)
//   - Paloma Capturada: nombre de la capturada
//   - Número de Anilla: opcional
//   - Color: combobox (requerido, misma lógica que formulario de paloma)
//   - Sexo: select (Hembra, Macho, Sin Definir)
//   - Raza: combobox opcional
//   - Fecha: date picker (default hoy)
//   - Hora: time picker (default ahora)
//   - Condiciones Climáticas: select
//   - Observaciones: textarea
//
// Botones: Guardar, Cancelar, X (cerrar)
// Al guardar: POST a /api/captures, cerrar, toast de éxito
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
// Opciones de sexo disponibles
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Sin definir' },
];

// ============================================
// Condiciones climáticas predefinidas
// ============================================
const WEATHER_OPTIONS = [
  'Soleado',
  'Nublado',
  'Lluvioso',
  'Ventoso',
  'Nublado con lluvia',
];

// ============================================
// Interfaz de paloma existente para select
// ============================================
interface ExistingPigeon {
  id: string;
  name: string;
  role: string;
  sex: string;
  color: string;
  photo: string | null;
}

export function AddCaptureForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [capturerPigeonId, setCapturerPigeonId] = useState('');
  const [capturedName, setCapturedName] = useState('');
  const [ringNumber, setRingNumber] = useState('');
  const [capturedColor, setCapturedColor] = useState('');
  const [capturedSex, setCapturedSex] = useState<string>('UNDEFINED');
  const [capturedBreed, setCapturedBreed] = useState('');
  const [captureDate, setCaptureDate] = useState(
    new Date().toISOString().split('T')[0]
  );
  const [captureTime, setCaptureTime] = useState(
    new Date().toTimeString().slice(0, 5)
  );
  const [weatherConditions, setWeatherConditions] = useState('');
  const [observations, setObservations] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Estado para listas configurables ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);

  // --- Estado para dropdowns ---
  const [colorSearch, setColorSearch] = useState('');
  const [breedSearch, setBreedSearch] = useState('');
  const [showCapturerDropdown, setShowCapturerDropdown] = useState(false);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showWeatherDropdown, setShowWeatherDropdown] = useState(false);
  const [pigeonSearch, setPigeonSearch] = useState('');

  // ============================================
  // Cargar datos iniciales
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

        // Cargar palomas existentes (activas)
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
  // Cerrar dropdowns al hacer clic fuera
  // ============================================
  // No longer needed with Drawers

  // ============================================
  // Filtrar opciones de color
  // ============================================
  const filteredColors = colorSearch
    ? colorOptions.filter((c) =>
        c.toLowerCase().includes(colorSearch.toLowerCase())
      )
    : colorOptions;

  const colorSuggestions =
    colorSearch && !colorOptions.some((c) => c.toLowerCase() === colorSearch.toLowerCase())
      ? [colorSearch, ...filteredColors]
      : filteredColors;

  // ============================================
  // Filtrar opciones de raza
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
  // Filtrar y ordenar palomas para el select
  // SEDUCTOR primero, luego las demás
  // ============================================
  const sortedPigeons = [...existingPigeons].sort((a, b) => {
    const isSeductorA = a.role === 'SEDUCTOR' || a.role.toLowerCase().includes('seduct');
    const isSeductorB = b.role === 'SEDUCTOR' || b.role.toLowerCase().includes('seduct');
    if (isSeductorA && !isSeductorB) return -1;
    if (!isSeductorA && isSeductorB) return 1;
    return a.name.localeCompare(b.name);
  });

  const filteredPigeons = pigeonSearch
    ? sortedPigeons.filter((p) =>
        p.name.toLowerCase().includes(pigeonSearch.toLowerCase())
      )
    : sortedPigeons;

  // ============================================
  // Obtener paloma seleccionada
  // ============================================
  const selectedPigeon = existingPigeons.find((p) => p.id === capturerPigeonId);

  // ============================================
  // Manejar guardado
  // ============================================
  const handleSubmit = async () => {
    if (!capturerPigeonId) {
      toast.error('Selecciona la paloma captora');
      return;
    }
    if (!capturedName.trim()) {
      toast.error('El nombre de la paloma capturada es obligatorio');
      return;
    }
    if (!capturedColor.trim()) {
      toast.error('El color es obligatorio');
      return;
    }

    setIsSubmitting(true);

    try {
      const payload = {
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
      };

      const res = await apiFetch('/api/captures', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Error al registrar la captura');
        setIsSubmitting(false);
        return;
      }

      toast.success(`Captura de "${capturedName.trim()}" registrada`);
      navigate('capturas');
    } catch (error) {
      console.error('Error al crear captura:', error);
      toast.error('Error de conexión al guardar');
    } finally {
      setIsSubmitting(false);
    }
  };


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
            <div className="size-8 rounded-lg bg-cyan-500/10 flex items-center justify-center">
              <Target className="size-4 text-cyan-500" />
            </div>
            <h1 className="text-lg font-bold text-foreground">Nueva Captura</h1>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('capturas')}
            className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <X className="size-5 text-muted-foreground" />
          </motion.button>
        </div>
      </div>

      {/* Contenido del formulario */}
      <div className="px-4 py-4 space-y-5 pb-32">
        {/* Palomo Seductor (select de palomas, SEDUCTOR primero) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Palomo Seductor <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <Input
              readOnly
              value={selectedPigeon ? `${selectedPigeon.name} (${selectedPigeon.color})` : ''}
              onClick={() => setShowCapturerDropdown(true)}
              placeholder="Seleccionar paloma..."
              className="rounded-lg cursor-pointer"
            />
            <SelectionDrawer
              open={showCapturerDropdown}
              onOpenChange={setShowCapturerDropdown}
              title="Seleccionar Paloma Seductor"
              description="Palomas ordenadas: SEDUCTOR primero"
              showSearch
              options={filteredPigeons.map((p) => ({
                value: p.id,
                label: `${p.name} — ${conditionRoleGender(p.role, p.sex)} (${p.color})`,
              }))}
              selectedValue={capturerPigeonId}
              onSelect={(v) => {
                setCapturerPigeonId(v);
                setPigeonSearch('');
              }}
            />
          </div>
        </div>

        {/* Separador visual */}
        <div className="flex items-center gap-2 py-1">
          <div className="flex-1 h-px bg-border" />
          <span className="text-[10px] text-muted-foreground uppercase tracking-wider">Datos de la captura</span>
          <div className="flex-1 h-px bg-border" />
        </div>

        {/* Paloma Capturada (nombre) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            Paloma Capturada <span className="text-destructive">*</span>
          </Label>
          <Input
            value={capturedName}
            onChange={(e) => setCapturedName(e.target.value)}
            placeholder="Nombre de la paloma capturada"
            className="rounded-lg"
          />
        </div>

        {/* Número de Anilla (opcional) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Tag className="size-3.5 inline mr-1" />
            Número de Anilla
          </Label>
          <Input
            value={ringNumber}
            onChange={(e) => setRingNumber(e.target.value)}
            placeholder="Ej: 2025-ABC-123"
            className="rounded-lg"
          />
        </div>

        {/* Color (combobox, requerido) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Color <span className="text-destructive">*</span>
          </Label>
          <div className="relative">
            <div className="flex items-center gap-2">
              <Palette className="size-4 text-muted-foreground flex-shrink-0" />
              <Input
                readOnly
                value={capturedColor}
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
              selectedValue={capturedColor}
              onSelect={(v) => {
                setCapturedColor(v);
                setColorSearch('');
              }}
              emptyMessage="Escribe un color nuevo para agregarlo"
            />
          </div>
        </div>

        {/* Sexo (requerido, select) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            Sexo <span className="text-destructive">*</span>
          </Label>
          <div className="grid grid-cols-3 gap-2">
            {SEX_OPTIONS.map((opt) => (
              <motion.button
                key={opt.value}
                type="button"
                whileTap={{ scale: 0.97 }}
                onClick={() => setCapturedSex(opt.value)}
                className={`
                  py-2.5 px-2 rounded-lg text-sm font-medium transition-all border
                  ${capturedSex === opt.value
                    ? 'bg-cyan-500 text-white border-cyan-500'
                    : 'bg-card text-foreground border-border hover:border-cyan-500/50'
                  }
                `}
              >
                {opt.label}
              </motion.button>
            ))}
          </div>
        </div>

        {/* Raza (combobox, opcional) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">Raza</Label>
          <div className="relative">
            <Input
              readOnly
              value={capturedBreed}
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
              selectedValue={capturedBreed}
              onSelect={(v) => {
                setCapturedBreed(v);
                setBreedSearch('');
              }}
              emptyMessage="Escribe una raza nueva para agregarla"
            />
          </div>
        </div>

        {/* Fecha de Captura (date picker, default hoy) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Calendar className="size-3.5 inline mr-1" />
            Fecha <span className="text-destructive">*</span>
          </Label>
          <Input
            type="date"
            value={captureDate}
            onChange={(e) => setCaptureDate(e.target.value)}
            className="rounded-lg"
            max={new Date().toISOString().split('T')[0]}
          />
        </div>

        {/* Hora de Captura (time picker, default ahora) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <Clock className="size-3.5 inline mr-1" />
            Hora
          </Label>
          <Input
            type="time"
            value={captureTime}
            onChange={(e) => setCaptureTime(e.target.value)}
            className="rounded-lg"
          />
        </div>

        {/* Condiciones Climáticas (select) */}
        <div className="space-y-1.5 relative">
          <Label className="text-sm font-medium">
            <CloudSun className="size-3.5 inline mr-1" />
            Condiciones Climáticas
          </Label>
          <div className="relative">
            <Input
              readOnly
              value={weatherConditions || 'Seleccionar...'}
              onClick={() => setShowWeatherDropdown(true)}
              placeholder="Condiciones climáticas"
              className="rounded-lg cursor-pointer"
            />
            <SelectionDrawer
              open={showWeatherDropdown}
              onOpenChange={setShowWeatherDropdown}
              title="Seleccionar Condiciones Climáticas"
              description="Elige las condiciones del día"
              options={WEATHER_OPTIONS.map((w) => ({ value: w, label: w }))}
              selectedValue={weatherConditions}
              onSelect={setWeatherConditions}
            />
          </div>
        </div>

        {/* Observaciones (textarea, opcional) */}
        <div className="space-y-1.5">
          <Label className="text-sm font-medium">
            <FileText className="size-3.5 inline mr-1" />
            Observaciones
          </Label>
          <Textarea
            value={observations}
            onChange={(e) => setObservations(e.target.value)}
            placeholder="Detalles adicionales de la captura..."
            className="rounded-lg resize-none min-h-[80px]"
            rows={3}
          />
        </div>
      </div>

      {/* Barra inferior con botones */}
      <div className="fixed bottom-0 left-0 right-0 z-10">
        <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 rounded-lg"
              onClick={() => navigate('capturas')}
            >
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-cyan-500 to-teal-500 text-white"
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
