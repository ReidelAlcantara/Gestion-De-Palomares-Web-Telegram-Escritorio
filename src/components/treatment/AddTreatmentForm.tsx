// ============================================
// FORMULARIO DE AGREGAR TRATAMIENTO - PalomaGest
// Formulario full-screen para registrar un nuevo
// tratamiento médico para las palomas.
//
// Campos:
//   - Paloma(s) (multi-select, o "Todo el palomar")
//   - Enfermedad (combobox de conocimiento médico + entrada libre)
//   - Medicamento (combobox de conocimiento médico + entrada libre)
//   - Dosis (texto)
//   - Frecuencia (select de opciones predefinidas)
//   - Fecha inicio, Fecha fin
//   - Duración (auto-calculada)
//   - Veterinario (opcional)
//   - Observaciones (opcional, textarea)
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Pill,
  Calendar,
  FileText,
  Bird,
  Users,
  Stethoscope,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';

// ============================================
// Interfaz para paloma del select
// ============================================
interface PigeonOption {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
}

// ============================================
// Interfaz para enfermedad de la base de conocimiento
// ============================================
interface DiseaseOption {
  name: string;
  symptoms: string;
  treatment: string;
  cause: string;
}

export function AddTreatmentForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [pigeonIds, setPigeonIds] = useState<string[]>([]);
  const [isAllLoft, setIsAllLoft] = useState(false);
  const [disease, setDisease] = useState('');
  const [medication, setMedication] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [veterinarian, setVeterinarian] = useState('');
  const [observations, setObservations] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Datos de catálogo ---
  const [pigeons, setPigeons] = useState<PigeonOption[]>([]);
  const [diseases, setDiseases] = useState<string[]>([]);
  const [medications, setMedications] = useState<string[]>([]);
  const [frequencies, setFrequencies] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // --- Dropdowns ---
  const [showDiseaseDropdown, setShowDiseaseDropdown] = useState(false);
  const [showMedicationDropdown, setShowMedicationDropdown] = useState(false);
  const [showFrequencyDropdown, setShowFrequencyDropdown] = useState(false);
  const [diseaseSearch, setDiseaseSearch] = useState('');
  const [medicationSearch, setMedicationSearch] = useState('');

  // ============================================
  // Cargar datos iniciales
  // ============================================
  useEffect(() => {
    async function loadData() {
      try {
        const [pigeonsRes, knowledgeRes, listRes] = await Promise.all([
          fetch('/api/pigeons?status=ACTIVE'),
          fetch('/api/treatments/medical-knowledge'),
          fetch('/api/configurable-lists?type=diseases'),
        ]);

        if (pigeonsRes.ok) {
          const data: PigeonOption[] = await pigeonsRes.json();
          setPigeons(data);
        }

        if (knowledgeRes.ok) {
          const knowledge = await knowledgeRes.json();
          setDiseases(knowledge.diseases.map((d: DiseaseOption) => d.name));
          setMedications(knowledge.medications);
          setFrequencies(knowledge.frequencies);
        }

        // Agregar enfermedades y medicamentos personalizados de listas configurables
        if (listRes.ok) {
          const customDiseases: string[] = await listRes.json();
          setDiseases((prev) => [...prev, ...customDiseases]);
        }

        const medRes = await fetch('/api/configurable-lists?type=medications');
        if (medRes.ok) {
          const customMeds: string[] = await medRes.json();
          setMedications((prev) => [...prev, ...customMeds]);
        }
      } catch (error) {
        console.error('Error al cargar datos:', error);
        toast.error('Error al cargar datos iniciales');
      } finally {
        setIsLoading(false);
      }
    }
    loadData();
  }, []);

  // Cerrar dropdowns al hacer clic fuera
  useEffect(() => {
    function handleClickOutside() {
      setShowDiseaseDropdown(false);
      setShowMedicationDropdown(false);
      setShowFrequencyDropdown(false);
    }
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  // ============================================
  // Duración calculada
  // ============================================
  const duration = useMemo(() => {
    if (!startDate || !endDate) return null;
    const start = new Date(startDate);
    const end = new Date(endDate);
    const days = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    return days;
  }, [startDate, endDate]);

  // ============================================
  // Filtrar sugerencias
  // ============================================
  const diseaseSuggestions = diseaseSearch
    ? diseases.filter((d) => d.toLowerCase().includes(diseaseSearch.toLowerCase()))
    : diseases;
  const finalDiseaseSuggestions =
    diseaseSearch && !diseases.some((d) => d.toLowerCase() === diseaseSearch.toLowerCase())
      ? [diseaseSearch, ...diseaseSuggestions]
      : diseaseSuggestions;

  const medicationSuggestions = medicationSearch
    ? medications.filter((m) => m.toLowerCase().includes(medicationSearch.toLowerCase()))
    : medications;
  const finalMedicationSuggestions =
    medicationSearch && !medications.some((m) => m.toLowerCase() === medicationSearch.toLowerCase())
      ? [medicationSearch, ...medicationSuggestions]
      : medicationSuggestions;

  // ============================================
  // Toggle de selección de paloma
  // ============================================
  const togglePigeon = (id: string) => {
    setPigeonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  // ============================================
  // Renderizar dropdown reutilizable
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
              Sin opciones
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
                className={`w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent ${
                  selectedValue === opt.value ? 'bg-accent text-accent-foreground font-medium' : 'text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );

  // ============================================
  // Enviar formulario
  // ============================================
  const handleSubmit = async () => {
    if (isAllLoft && pigeonIds.length > 0) {
      // No es error, simplemente ignorar las seleccionadas
    }
    if (!isAllLoft && pigeonIds.length === 0) {
      toast.error('Selecciona al menos una paloma');
      return;
    }
    if (!disease.trim()) {
      toast.error('La enfermedad es obligatoria');
      return;
    }
    if (!medication.trim()) {
      toast.error('El medicamento es obligatorio');
      return;
    }
    if (!dosage.trim()) {
      toast.error('La dosis es obligatoria');
      return;
    }
    if (!frequency) {
      toast.error('Selecciona la frecuencia');
      return;
    }
    if (!startDate || !endDate) {
      toast.error('Las fechas son obligatorias');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/treatments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          disease: disease.trim(),
          medication: medication.trim(),
          dosage: dosage.trim(),
          frequency,
          startDate,
          endDate,
          isAllLoft,
          pigeonIds: isAllLoft ? undefined : pigeonIds,
          veterinarian: veterinarian.trim() || undefined,
          observations: observations.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al crear el tratamiento');
        setIsSubmitting(false);
        return;
      }

      toast.success('Tratamiento registrado exitosamente');
      navigate('tratamientos');
    } catch {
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
            <div className="size-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
              <Pill className="size-4 text-orange-500" />
            </div>
            <h1 className="text-lg font-bold text-foreground">Nuevo Tratamiento</h1>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('tratamientos')}
            className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <X className="size-5 text-muted-foreground" />
          </motion.button>
        </div>
      </div>

      {/* Contenido */}
      <div className="px-4 py-4 space-y-5 pb-32">
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <div className="animate-spin size-6 border-2 border-orange-500 border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            {/* Palomas */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="text-sm font-medium">
                  <Bird className="size-3.5 inline mr-1" />
                  Paloma(s) <span className="text-destructive">*</span>
                </Label>
                <div className="flex items-center gap-1.5">
                  <span className="text-[10px] text-muted-foreground">Todo el palomar</span>
                  <Switch checked={isAllLoft} onCheckedChange={(checked) => { setIsAllLoft(checked); if (checked) setPigeonIds([]); }} />
                </div>
              </div>

              {!isAllLoft && (
                <div className="max-h-36 overflow-y-auto custom-scrollbar glass-card rounded-xl p-2 space-y-1">
                  {pigeons.length === 0 ? (
                    <p className="text-xs text-muted-foreground text-center py-2">No hay palomas activas</p>
                  ) : (
                    pigeons.map((p) => (
                      <label
                        key={p.id}
                        className={`
                          flex items-center gap-2 px-2 py-1.5 rounded-lg cursor-pointer transition-colors
                          ${pigeonIds.includes(p.id) ? 'bg-orange-500/10' : 'hover:bg-muted'}
                        `}
                      >
                        <Checkbox
                          checked={pigeonIds.includes(p.id)}
                          onCheckedChange={() => togglePigeon(p.id)}
                        />
                        <span className="text-xs flex-1">{p.name}</span>
                        <Badge variant="secondary" className="text-[9px] px-1 py-0 h-4 rounded">{p.color}</Badge>
                      </label>
                    ))
                  )}
                </div>
              )}

              {pigeonIds.length > 0 && !isAllLoft && (
                <p className="text-[10px] text-primary font-medium">
                  {pigeonIds.length} paloma{pigeonIds.length !== 1 ? 's' : ''} seleccionada{pigeonIds.length !== 1 ? 's' : ''}
                </p>
              )}
            </div>

            {/* Enfermedad */}
            <div className="space-y-1.5 relative">
              <Label className="text-sm font-medium">
                Enfermedad <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  value={diseaseSearch || disease}
                  onChange={(e) => {
                    setDiseaseSearch(e.target.value);
                    setDisease(e.target.value);
                    setShowDiseaseDropdown(true);
                  }}
                  onFocus={() => setShowDiseaseDropdown(true)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Seleccionar o escribir enfermedad..."
                  className="rounded-lg"
                />
                {renderDropdown(
                  showDiseaseDropdown,
                  setShowDiseaseDropdown,
                  finalDiseaseSuggestions.map((d) => ({ value: d, label: d })),
                  disease,
                  (v) => { setDisease(v); setDiseaseSearch(''); },
                  'Enfermedad'
                )}
              </div>
            </div>

            {/* Medicamento */}
            <div className="space-y-1.5 relative">
              <Label className="text-sm font-medium">
                Medicamento <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  value={medicationSearch || medication}
                  onChange={(e) => {
                    setMedicationSearch(e.target.value);
                    setMedication(e.target.value);
                    setShowMedicationDropdown(true);
                  }}
                  onFocus={() => setShowMedicationDropdown(true)}
                  onClick={(e) => e.stopPropagation()}
                  placeholder="Seleccionar o escribir medicamento..."
                  className="rounded-lg"
                />
                {renderDropdown(
                  showMedicationDropdown,
                  setShowMedicationDropdown,
                  finalMedicationSuggestions.map((m) => ({ value: m, label: m })),
                  medication,
                  (v) => { setMedication(v); setMedicationSearch(''); },
                  'Medicamento'
                )}
              </div>
            </div>

            {/* Dosis */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">
                Dosis <span className="text-destructive">*</span>
              </Label>
              <Input
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="Ej: 5ml por paloma"
                className="rounded-lg"
              />
            </div>

            {/* Frecuencia */}
            <div className="space-y-1.5 relative">
              <Label className="text-sm font-medium">
                Frecuencia <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  readOnly
                  value={frequency}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowFrequencyDropdown(!showFrequencyDropdown);
                  }}
                  placeholder="Seleccionar frecuencia..."
                  className="rounded-lg cursor-pointer"
                />
                {renderDropdown(
                  showFrequencyDropdown,
                  setShowFrequencyDropdown,
                  frequencies.map((f) => ({ value: f, label: f })),
                  frequency,
                  setFrequency,
                  'Frecuencia'
                )}
              </div>
            </div>

            {/* Fechas */}
            <div className="glass-card rounded-xl p-3 space-y-3">
              <div className="flex items-center gap-2">
                <Calendar className="size-4 text-orange-500" />
                <span className="text-sm font-medium">Fechas</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Fecha Inicio</Label>
                  <Input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="rounded-lg text-sm"
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Fecha Fin</Label>
                  <Input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded-lg text-sm"
                    min={startDate || undefined}
                  />
                </div>
              </div>

              {duration && (
                <div className="flex items-center justify-center">
                  <Badge variant="secondary" className="text-xs px-2 py-0.5 rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400">
                    Duración: {duration} día{duration !== 1 ? 's' : ''}
                  </Badge>
                </div>
              )}
            </div>

            {/* Veterinario */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">
                <Stethoscope className="size-3.5 inline mr-1" />
                Veterinario (opcional)
              </Label>
              <Input
                value={veterinarian}
                onChange={(e) => setVeterinarian(e.target.value)}
                placeholder="Nombre del veterinario..."
                className="rounded-lg"
              />
            </div>

            {/* Observaciones */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">
                <FileText className="size-3.5 inline mr-1" />
                Observaciones (opcional)
              </Label>
              <Textarea
                value={observations}
                onChange={(e) => setObservations(e.target.value)}
                placeholder="Notas adicionales..."
                className="rounded-lg resize-none min-h-[80px]"
                rows={3}
              />
            </div>
          </>
        )}
      </div>

      {/* Barra inferior */}
      <div className="fixed bottom-0 left-0 right-0 z-10">
        <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 rounded-lg"
              onClick={() => navigate('tratamientos')}
            >
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-orange-500 to-amber-500 text-white"
              onClick={handleSubmit}
              disabled={isSubmitting || isLoading}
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


