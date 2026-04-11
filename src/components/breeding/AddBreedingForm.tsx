// ============================================
// FORMULARIO DE AGREGAR REPRODUCCIÓN - PalomaGest
// Formulario full-screen para registrar una nueva
// reproducción (cruce) en el palomar.
//
// Campos:
//   - Macho (requerido, select de palomas elegibles MALE)
//   - Hembra (requerido, select de palomas elegibles FEMALE)
//   - Fecha primer huevo (opcional, date input)
//   - Fecha segundo huevo (opcional, date input)
//   - Usar corredores (toggle)
//     → Macho corredor (condicional, select)
//     → Hembra corredora (condicional, select)
//   - Notas (opcional, textarea)
//
// Lógica:
//   - Carga palomas elegibles desde /api/pigeons/eligible
//   - Al activar corredores, muestra selects adicionales
//   - Corredores no pueden ser los padres biológicos
//   - POST a /api/breedings al guardar
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Save,
  Heart,
  Egg,
  Users,
  FileText,
  Calendar,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';

// ============================================
// Interfaz para paloma elegible del select
// ============================================
interface EligiblePigeon {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
  birthDate: string | null;
}

export function AddBreedingForm() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado del formulario ---
  const [maleId, setMaleId] = useState('');
  const [femaleId, setFemaleId] = useState('');
  const [firstEggDate, setFirstEggDate] = useState('');
  const [secondEggDate, setSecondEggDate] = useState('');
  const [useFosters, setUseFosters] = useState(false);
  const [fosterMaleId, setFosterMaleId] = useState('');
  const [fosterFemaleId, setFosterFemaleId] = useState('');
  const [notes, setNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // --- Estado para palomas elegibles ---
  const [eligibleMales, setEligibleMales] = useState<EligiblePigeon[]>([]);
  const [eligibleFemales, setEligibleFemales] = useState<EligiblePigeon[]>([]);
  const [allPigeons, setAllPigeons] = useState<EligiblePigeon[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // --- Dropdowns ---
  const [showMaleDropdown, setShowMaleDropdown] = useState(false);
  const [showFemaleDropdown, setShowFemaleDropdown] = useState(false);
  const [showFosterMaleDropdown, setShowFosterMaleDropdown] = useState(false);
  const [showFosterFemaleDropdown, setShowFosterFemaleDropdown] = useState(false);

  // ============================================
  // Cargar palomas elegibles desde la API
  // ============================================
  useEffect(() => {
    async function loadEligible() {
      try {
        // Cargar machos elegibles
        const malesRes = await fetch('/api/pigeons/eligible?sex=MALE');
        if (malesRes.ok) {
          const males: EligiblePigeon[] = await malesRes.json();
          setEligibleMales(males);
        }

        // Cargar hembras elegibles
        const femalesRes = await fetch('/api/pigeons/eligible?sex=FEMALE');
        if (femalesRes.ok) {
          const females: EligiblePigeon[] = await femalesRes.json();
          setEligibleFemales(females);
        }

        // Cargar todas las palomas activas (para corredores)
        const allRes = await fetch('/api/pigeons?status=ACTIVE');
        if (allRes.ok) {
          const all: EligiblePigeon[] = await allRes.json();
          setAllPigeons(all);
        }
      } catch (error) {
        console.error('Error al cargar palomas elegibles:', error);
        toast.error('Error al cargar palomas disponibles');
      } finally {
        setIsLoading(false);
      }
    }
    loadEligible();
  }, []);

  // ============================================
  // Cerrar dropdowns al hacer clic fuera
  // ============================================
  useEffect(() => {
    function handleClickOutside() {
      setShowMaleDropdown(false);
      setShowFemaleDropdown(false);
      setShowFosterMaleDropdown(false);
      setShowFosterFemaleDropdown(false);
    }
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  // ============================================
  // Opciones de corredores filtradas:
  // - No pueden ser los padres biológicos seleccionados
  // ============================================
  const fosterMaleOptions = allPigeons.filter(
    (p) => p.id !== maleId && p.id !== femaleId
  );
  const fosterFemaleOptions = allPigeons.filter(
    (p) => p.id !== maleId && p.id !== femaleId
  );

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
              No hay opciones disponibles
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

  // ============================================
  // Manejar envío del formulario
  // ============================================
  const handleSubmit = async () => {
    if (!maleId) {
      toast.error('Selecciona el macho');
      return;
    }
    if (!femaleId) {
      toast.error('Selecciona la hembra');
      return;
    }
    if (useFosters && !fosterMaleId && !fosterFemaleId) {
      toast.error('Selecciona al menos un corredor');
      return;
    }

    setIsSubmitting(true);
    try {
      const payload: Record<string, unknown> = {
        maleId,
        femaleId,
        firstEggDate: firstEggDate || null,
        secondEggDate: secondEggDate || null,
        useFosters,
        fosterMaleId: useFosters ? (fosterMaleId || null) : null,
        fosterFemaleId: useFosters ? (fosterFemaleId || null) : null,
        notes: notes.trim() || null,
      };

      const res = await fetch('/api/breedings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        toast.error(data.error || 'Error al crear la reproducción');
        setIsSubmitting(false);
        return;
      }

      toast.success('Reproducción registrada exitosamente');
      navigate('reproduccion');
    } catch (error) {
      console.error('Error al crear reproducción:', error);
      toast.error('Error de conexión al guardar');
    } finally {
      setIsSubmitting(false);
    }
  };

  // Obtener nombre de paloma por ID
  const getPigeonName = useCallback(
    (id: string) => {
      const p = [...eligibleMales, ...eligibleFemales, ...allPigeons].find((x) => x.id === id);
      return p ? `${p.name} (${p.color})` : '';
    },
    [eligibleMales, eligibleFemales, allPigeons]
  );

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
            <div className="size-8 rounded-lg bg-pink-500/10 flex items-center justify-center">
              <Heart className="size-4 text-pink-500" />
            </div>
            <h1 className="text-lg font-bold text-foreground">Nueva Reproducción</h1>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('reproduccion')}
            className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
          >
            <X className="size-5 text-muted-foreground" />
          </motion.button>
        </div>
      </div>

      {/* Contenido del formulario */}
      <div className="px-4 py-4 space-y-5 pb-32">
        {isLoading ? (
          <div className="flex items-center justify-center py-10">
            <div className="animate-spin size-6 border-2 border-primary border-t-transparent rounded-full" />
          </div>
        ) : (
          <>
            {/* Selección del macho */}
            <div className="space-y-1.5 relative">
              <Label className="text-sm font-medium">
                ♂ Macho <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  readOnly
                  value={getPigeonName(maleId)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowMaleDropdown(!showMaleDropdown);
                  }}
                  placeholder="Seleccionar macho..."
                  className="rounded-lg cursor-pointer"
                />
                {renderDropdown(
                  showMaleDropdown,
                  setShowMaleDropdown,
                  eligibleMales.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` })),
                  maleId,
                  setMaleId,
                  'Seleccionar macho'
                )}
              </div>
              {eligibleMales.length === 0 && (
                <p className="text-xs text-amber-500">No hay machos elegibles disponibles</p>
              )}
            </div>

            {/* Selección de la hembra */}
            <div className="space-y-1.5 relative">
              <Label className="text-sm font-medium">
                ♀ Hembra <span className="text-destructive">*</span>
              </Label>
              <div className="relative">
                <Input
                  readOnly
                  value={getPigeonName(femaleId)}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowFemaleDropdown(!showFemaleDropdown);
                  }}
                  placeholder="Seleccionar hembra..."
                  className="rounded-lg cursor-pointer"
                />
                {renderDropdown(
                  showFemaleDropdown,
                  setShowFemaleDropdown,
                  eligibleFemales.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` })),
                  femaleId,
                  setFemaleId,
                  'Seleccionar hembra'
                )}
              </div>
              {eligibleFemales.length === 0 && (
                <p className="text-xs text-amber-500">No hay hembras elegibles disponibles</p>
              )}
            </div>

            {/* Fechas de huevos */}
            <div className="glass-card rounded-xl p-3 space-y-3">
              <div className="flex items-center gap-2">
                <Egg className="size-4 text-amber-500" />
                <span className="text-sm font-medium">Fechas de Huevos</span>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Primer Huevo</Label>
                  <Input
                    type="date"
                    value={firstEggDate}
                    onChange={(e) => setFirstEggDate(e.target.value)}
                    className="rounded-lg text-sm"
                    max={new Date().toISOString().split('T')[0]}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-xs text-muted-foreground">Segundo Huevo</Label>
                  <Input
                    type="date"
                    value={secondEggDate}
                    onChange={(e) => setSecondEggDate(e.target.value)}
                    className="rounded-lg text-sm"
                    max={new Date().toISOString().split('T')[0]}
                  />
                </div>
              </div>
            </div>

            {/* Toggle para usar corredores */}
            <div className="glass-card rounded-xl p-3 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Users className="size-4 text-violet-500" />
                  <span className="text-sm font-medium">Usar Corredores</span>
                </div>
                <Switch checked={useFosters} onCheckedChange={setUseFosters} />
              </div>
              <p className="text-xs text-muted-foreground">
                Si activas corredores, los padres biológicos quedarán libres para nuevos cruces.
              </p>

              {/* Selects de corredores (solo visibles si useFosters = true) */}
              <AnimatePresence>
                {useFosters && (
                  <motion.div
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="space-y-3 overflow-hidden"
                  >
                    <div className="space-y-1.5 relative">
                      <Label className="text-xs text-muted-foreground">♂ Macho Corredor</Label>
                      <div className="relative">
                        <Input
                          readOnly
                          value={getPigeonName(fosterMaleId)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowFosterMaleDropdown(!showFosterMaleDropdown);
                          }}
                          placeholder="Opcional..."
                          className="rounded-lg cursor-pointer text-sm"
                        />
                        {renderDropdown(
                          showFosterMaleDropdown,
                          setShowFosterMaleDropdown,
                          fosterMaleOptions.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` })),
                          fosterMaleId,
                          setFosterMaleId,
                          'Seleccionar corredor'
                        )}
                      </div>
                    </div>

                    <div className="space-y-1.5 relative">
                      <Label className="text-xs text-muted-foreground">♀ Hembra Corredora</Label>
                      <div className="relative">
                        <Input
                          readOnly
                          value={getPigeonName(fosterFemaleId)}
                          onClick={(e) => {
                            e.stopPropagation();
                            setShowFosterFemaleDropdown(!showFosterFemaleDropdown);
                          }}
                          placeholder="Opcional..."
                          className="rounded-lg cursor-pointer text-sm"
                        />
                        {renderDropdown(
                          showFosterFemaleDropdown,
                          setShowFosterFemaleDropdown,
                          fosterFemaleOptions.map((p) => ({ value: p.id, label: `${p.name} (${p.color})` })),
                          fosterFemaleId,
                          setFosterFemaleId,
                          'Seleccionar corredora'
                        )}
                      </div>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Notas */}
            <div className="space-y-1.5">
              <Label className="text-sm font-medium">
                <FileText className="size-3.5 inline mr-1" />
                Notas
              </Label>
              <Textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Observaciones sobre la reproducción..."
                className="rounded-lg resize-none min-h-[80px]"
                rows={3}
              />
            </div>
          </>
        )}
      </div>

      {/* Barra inferior con botones */}
      <div className="fixed bottom-0 left-0 right-0 z-10">
        <div className="max-w-[480px] mx-auto glass-card rounded-none border-x-0 border-b-0 px-4 py-3">
          <div className="flex gap-3">
            <Button
              variant="outline"
              className="flex-1 rounded-lg"
              onClick={() => navigate('reproduccion')}
            >
              Cancelar
            </Button>
            <Button
              className="flex-1 rounded-lg bg-gradient-to-r from-pink-500 to-rose-500 text-white"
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
