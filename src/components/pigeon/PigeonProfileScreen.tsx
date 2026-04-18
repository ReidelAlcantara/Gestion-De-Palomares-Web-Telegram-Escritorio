// ============================================
// PERFIL DE PALOMA - PalomaGest
// Componente de perfil completo de una paloma.
// Representa el "documento de identidad" de por vida.
//
// Características:
// - Cabecera con foto, nombre, rol, badge de estado
// - Estadísticas rápidas: edad, raza, color, sexo
// - Navegación por pestañas (5 tabs):
//   1. Datos Generales - Formulario editable completo
//   2. Reproducción - Historial de reproducciones (placeholder)
//   3. Tratamientos - Historial de tratamientos (placeholder)
//   4. Capturas - Historial de capturas (placeholder)
//   5. Historial - Actividad general (PigeonProfileHistory)
// - Sección de baja: botón para registrar baja o recuperar
// - Botón de exportar PDF (placeholder)
// - Botón volver para regresar a Mi Palomar
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  Bird,
  Calendar,
  Palette,
  Edit3,
  Heart,
  Pill,
  Target,
  Clock,
  Skull,
  SearchX,
  ShoppingBag,
  RotateCcw,
  Download,
  Save,
  X,
  FileText,
  Loader2,
  Camera,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { useAppStore } from '@/store/app-store';
import {
  calculateAge,
  conditionRoleGender,
  getRoleColor,
  getSexLabel,
  getBajaTypeLabel,
  type AgeResult,
} from '@/lib/age-calculator';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';

// ============================================
// Opciones de sexo para el formulario
// ============================================
const SEX_OPTIONS = [
  { value: 'MALE', label: '♂ Macho' },
  { value: 'FEMALE', label: '♀ Hembra' },
  { value: 'UNDEFINED', label: '? Sin definir' },
];

// ============================================
// Roles base para el select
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
// Tabs disponibles en el perfil
// ============================================
const PROFILE_TABS = [
  { id: 'general', label: 'General', icon: Edit3 },
  { id: 'breeding', label: 'Reproducción', icon: Heart },
  { id: 'treatments', label: 'Tratamientos', icon: Pill },
  { id: 'captures', label: 'Capturas', icon: Target },
  { id: 'history', label: 'Historial', icon: Clock },
] as const;

type TabId = (typeof PROFILE_TABS)[number]['id'];

// ============================================
// Interfaz completa de datos de una paloma
// ============================================
interface PigeonData {
  id: string;
  name: string;
  color: string;
  breed: string | null;
  sex: string;
  birthDate: string | null;
  role: string;
  photo: string | null;
  status: string;
  bajaType: string | null;
  bajaDate: string | null;
  bajaReason: string | null;
  observations: string | null;
  motherId: string | null;
  fatherId: string | null;
  motherName: string | null;
  fatherName: string | null;
  age: AgeResult | null;
  colorEditableAt: string | null;
  sexEditableAt: string | null;
  roleEditableAt: string | null;
  createdAt: string;
}

// ============================================
// Entrada del historial del perfil
// ============================================
interface HistoryEntry {
  id: string;
  module: string;
  action: string;
  summary: string;
  createdAt: string;
}

export function PigeonProfileScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedPigeonId = useAppStore((s) => s.selectedPigeonId);

  // --- Estado de datos ---
  const [pigeon, setPigeon] = useState<PigeonData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [breedings, setBreedings] = useState<any[]>([]);
  const [treatments, setTreatments] = useState<any[]>([]);
  const [captures, setCaptures] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<TabId>('general');

  // --- Estado del formulario de edición ---
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState('');
  const [editBreed, setEditBreed] = useState('');
  const [editSex, setEditSex] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editObservations, setEditObservations] = useState('');
  const [editBirthDate, setEditBirthDate] = useState('');
  const [editPhotoUrl, setEditPhotoUrl] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [isSaving, setIsSaving] = useState(false);

  // --- Estado del diálogo de baja ---
  const [showBajaDialog, setShowBajaDialog] = useState(false);
  const [bajaType, setBajaType] = useState('');
  const [bajaReason, setBajaReason] = useState('');
  const [isProcessingBaja, setIsProcessingBaja] = useState(false);

  // --- Estado de recuperación ---
  const [isRecovering, setIsRecovering] = useState(false);

  // --- Opciones de listas configurables ---
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [showRoleDropdown, setShowRoleDropdown] = useState(false);
  const [colorSearch, setColorSearch] = useState('');
  const [breedSearch, setBreedSearch] = useState('');

  // ============================================
  // Cargar datos de la paloma y su historial
  // ============================================
  const loadPigeonData = useCallback(async () => {
    if (!selectedPigeonId) return;
    setIsLoading(true);
    try {
      const [pigeonRes, historyRes, breedingsRes, treatmentsRes, capturesRes] = await Promise.all([
        apiFetch(`/api/pigeons/${selectedPigeonId}`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/profile-history`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/breedings`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/treatments`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/captures`),
      ]);

      if (pigeonRes.ok) {
        const data = await pigeonRes.json();
        setPigeon(data);
        // Inicializar el formulario con los datos actuales
        setEditName(data.name);
        setEditColor(data.color);
        setEditBreed(data.breed || '');
        setEditSex(data.sex);
        setEditRole(data.role);
        setEditObservations(data.observations || '');
        setEditBirthDate(data.birthDate ? data.birthDate.split('T')[0] : '');
      }

      if (historyRes.ok) {
        const hData = await historyRes.json();
        setHistory(hData);
      }

      if (breedingsRes.ok) {
        const bData = await breedingsRes.json();
        setBreedings(bData);
      }

      if (treatmentsRes.ok) {
        const tData = await treatmentsRes.json();
        setTreatments(tData);
      }

      if (capturesRes.ok) {
        const cData = await capturesRes.json();
        setCaptures(cData);
      }
    } catch (error) {
      console.error('Error al cargar datos de la paloma:', error);
      toast.error('Error al cargar los datos');
    } finally {
      setIsLoading(false);
    }
  }, [selectedPigeonId]);

  // ============================================
  // Cargar listas configurables
  // ============================================
  useEffect(() => {
    async function loadLists() {
      try {
        const [colorsRes, breedsRes] = await Promise.all([
          apiFetch('/api/configurable-lists?type=colors'),
          apiFetch('/api/configurable-lists?type=breeds'),
        ]);
        if (colorsRes.ok) setColorOptions(await colorsRes.json());
        if (breedsRes.ok) setBreedOptions(await breedsRes.json());
      } catch (e) {
        console.error('Error cargando listas:', e);
      }
    }
    loadLists();
  }, []);

  // Cargar datos al montar el componente
  useEffect(() => {
    loadPigeonData();
  }, [loadPigeonData]);

  // Cerrar dropdowns al hacer clic fuera
  useEffect(() => {
    function handleClickOutside() {
      setShowColorDropdown(false);
      setShowBreedDropdown(false);
      setShowRoleDropdown(false);
    }
    document.addEventListener('click', handleClickOutside);
    return () => document.removeEventListener('click', handleClickOutside);
  }, []);

  // ============================================
  // Funciones de edición
  // ============================================
  const startEditing = () => {
    if (!pigeon) return;
    setEditName(pigeon.name);
    setEditColor(pigeon.color);
    setEditBreed(pigeon.breed || '');
    setEditSex(pigeon.sex);
    setEditRole(pigeon.role);
    setEditObservations(pigeon.observations || '');
    setEditBirthDate(pigeon.birthDate ? pigeon.birthDate.split('T')[0] : '');
    setEditPhotoUrl(pigeon.photo);
    setPreviewPhotoUrl(pigeon.photo);
    setIsEditing(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const localUrl = URL.createObjectURL(file);
    setPreviewPhotoUrl(localUrl);
    setIsUploadingPhoto(true);

    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const base64 = reader.result as string;
        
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
          setEditPhotoUrl(data.url);
          toast.success('Foto subida');
        } else {
          toast.error('Error al subir la foto');
          setPreviewPhotoUrl(pigeon?.photo || null);
        }
        setIsUploadingPhoto(false);
      };
      reader.readAsDataURL(file);
    } catch {
      toast.error('Error de conexión');
      setIsUploadingPhoto(false);
      setPreviewPhotoUrl(pigeon?.photo || null);
    }
  };

  const removePhoto = (e: React.MouseEvent) => {
    e.stopPropagation();
    setEditPhotoUrl(null);
    setPreviewPhotoUrl(null);
    if (photoInputRef.current) photoInputRef.current.value = '';
  };

  const cancelEditing = () => {
    setIsEditing(false);
  };

  const saveEdits = async () => {
    if (!pigeon) return;
    if (!editName.trim()) {
      toast.error('El nombre es obligatorio');
      return;
    }
    setIsSaving(true);
    try {
      const res = await apiFetch(`/api/pigeons/${pigeon.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editName.trim(),
          color: editColor.trim(),
          breed: editBreed.trim() || null,
          sex: editSex,
          role: editRole,
          observations: editObservations.trim() || null,
          birthDate: editBirthDate || null,
          photo: editPhotoUrl || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al actualizar');
        setIsSaving(false);
        return;
      }
      toast.success('Datos actualizados correctamente');
      setIsEditing(false);
      await loadPigeonData();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsSaving(false);
    }
  };

  // ============================================
  // Funciones de baja y recuperación
  // ============================================
  const handleBaja = async () => {
    if (!pigeon) return;
    if (!bajaType) {
      toast.error('Selecciona el tipo de baja');
      return;
    }
    if ((bajaType === 'DEATH' || bajaType === 'LOSS') && !bajaReason.trim()) {
      toast.error('El motivo es obligatorio para este tipo de baja');
      return;
    }
    setIsProcessingBaja(true);
    try {
      const res = await apiFetch(`/api/pigeons/${pigeon.id}/baja`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: bajaType, reason: bajaReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al registrar baja');
        setIsProcessingBaja(false);
        return;
      }
      toast.success(data.message);
      setShowBajaDialog(false);
      setBajaType('');
      setBajaReason('');
      await loadPigeonData();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsProcessingBaja(false);
    }
  };

  const handleRecover = async () => {
    if (!pigeon) return;
    setIsRecovering(true);
    try {
      const res = await apiFetch(`/api/pigeons/${pigeon.id}/recover`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error || 'Error al recuperar');
        setIsRecovering(false);
        return;
      }
      toast.success(data.message);
      await loadPigeonData();
    } catch {
      toast.error('Error de conexión');
    } finally {
      setIsRecovering(false);
    }
  };

  // ============================================
  // Verificar si un campo puede editarse (restricciones de edad)
  // ============================================
  const canEditColor = pigeon && (!pigeon.colorEditableAt || new Date() >= new Date(pigeon.colorEditableAt));
  const canEditSex = pigeon && (!pigeon.sexEditableAt || new Date() >= new Date(pigeon.sexEditableAt));
  const canEditRole = pigeon && (!pigeon.roleEditableAt || new Date() >= new Date(pigeon.roleEditableAt));

  // ============================================
  // Renderizado de carga (spinner)
  // ============================================
  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="size-8 text-primary animate-spin" />
          <span className="text-sm text-muted-foreground">Cargando perfil...</span>
        </div>
      </div>
    );
  }

  // ============================================
  // Renderizado si no hay datos
  // ============================================
  if (!pigeon) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex items-center justify-center px-4">
        <div className="text-center">
          <Bird className="size-12 text-muted-foreground/30 mx-auto mb-3" />
          <p className="text-muted-foreground">Paloma no encontrada</p>
          <Button
            variant="outline"
            className="mt-4 rounded-lg"
            onClick={() => navigate('mi-palomar')}
          >
            Volver al Palomar
          </Button>
        </div>
      </div>
    );
  }

  const isActive = pigeon.status === 'ACTIVE';
  const displayRole = conditionRoleGender(pigeon.role, pigeon.sex);
  const roleColorClass = getRoleColor(displayRole);

  // Filtrar opciones de dropdowns
  const filteredColors = colorSearch
    ? [...colorOptions.filter((c) => c.toLowerCase().includes(colorSearch.toLowerCase()))]
    : colorOptions;
  const colorSuggestions =
    colorSearch && !colorOptions.some((c) => c.toLowerCase() === colorSearch.toLowerCase())
      ? [colorSearch, ...filteredColors]
      : filteredColors;

  const filteredBreeds = breedSearch
    ? [...breedOptions.filter((b) => b.toLowerCase().includes(breedSearch.toLowerCase()))]
    : breedOptions;
  const breedSuggestions =
    breedSearch && !breedOptions.some((b) => b.toLowerCase() === breedSearch.toLowerCase())
      ? [breedSearch, ...filteredBreeds]
      : filteredBreeds;

  const currentRoles = BASE_ROLES.map((r) => {
    const displayValue = r.needsGender ? conditionRoleGender(r.value, editSex) : r.value;
    return { value: r.value, label: r.value === 'UNDEFINED' ? 'Sin Definir' : displayValue };
  });

  // ============================================
  // Función helper para dropdowns
  // ============================================
  const renderSmallDropdown = (
    show: boolean,
    setShow: (v: boolean) => void,
    options: { value: string; label: string }[],
    selectedValue: string,
    onSelect: (value: string) => void
  ) => (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, y: -5 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -5 }}
          className="absolute z-30 top-full left-0 right-0 mt-1 max-h-36 overflow-y-auto custom-scrollbar bg-popover border border-border rounded-lg shadow-lg"
        >
          {options.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={(e) => { e.stopPropagation(); onSelect(opt.value); setShow(false); }}
              className={`w-full text-left px-3 py-2 text-sm transition-colors hover:bg-accent ${selectedValue === opt.value ? 'bg-accent font-medium' : ''}`}
            >
              {opt.label}
            </button>
          ))}
        </motion.div>
      )}
    </AnimatePresence>
  );

  // ============================================
  // Mapeo de módulos a etiquetas legibles en español
  // ============================================
  const moduleLabels: Record<string, string> = {
    GENERAL: '📋 General',
    BREEDING: '🐣 Reproducción',
    TREATMENT: '💊 Tratamiento',
    CAPTURE: '🎯 Captura',
    BAJA: '❌ Baja',
    REACTIVATION: '✅ Recuperación',
    PURCHASE: '🛒 Compra',
    SALE: '💰 Venta',
  };

  // ============================================
  // Renderizado principal del perfil
  // ============================================
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 bg-background overflow-y-auto"
    >
      {/* Cabecera con botón volver */}
      <div className="sticky top-0 z-10 glass-card rounded-none border-x-0 border-t-0 px-4 py-3">
        <div className="flex items-center justify-between">
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('mi-palomar')}
            className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            <span>Mi Palomar</span>
          </motion.button>
          <div className="flex items-center gap-2">
            {/* Botón exportar PDF (placeholder) */}
            <motion.button
              whileTap={{ scale: 0.9 }}
              className="size-8 flex items-center justify-center rounded-lg hover:bg-muted"
              title="Exportar PDF"
            >
              <Download className="size-4 text-muted-foreground" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* Sección de perfil: foto, nombre, rol, badges */}
      <div className="px-4 pt-4 pb-2">
        <div className="flex items-start gap-4">
          {/* Foto o placeholder */}
          <div className="flex-shrink-0 size-20 rounded-2xl overflow-hidden bg-gradient-to-br from-primary/10 to-secondary/10 flex items-center justify-center">
            {pigeon.photo ? (
              <img src={pigeon.photo} alt={pigeon.name} className="w-full h-full object-cover" />
            ) : (
              <Bird className="size-10 text-primary/30" strokeWidth={1.5} />
            )}
          </div>

          {/* Nombre, rol y badges */}
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-bold text-foreground">{pigeon.name}</h1>
            <Badge
              variant="secondary"
              className={`mt-1 text-xs px-2 py-0.5 rounded-md font-medium ${roleColorClass}`}
            >
              {displayRole}
            </Badge>
            {/* Badge de estado */}
            <div className="mt-2">
              {isActive ? (
                <div className="flex items-center gap-1.5">
                  <span className="size-2 bg-success rounded-full" />
                  <span className="text-xs text-success font-medium">Activa</span>
                </div>
              ) : (
                <Badge variant="destructive" className="text-[10px] px-2 py-0.5 rounded-md">
                  Baja por: {getBajaTypeLabel(pigeon.bajaType)}
                </Badge>
              )}
            </div>
          </div>
        </div>

        {/* Estadísticas rápidas */}
        <div className="grid grid-cols-2 gap-2 mt-4">
          {pigeon.age && (
            <div className="glass-card p-3 rounded-xl">
              <div className="flex items-center gap-2">
                <Calendar className="size-4 text-primary" />
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Edad</p>
                  <p className="text-sm font-semibold">{pigeon.age.label}</p>
                </div>
              </div>
            </div>
          )}
          {pigeon.breed && (
            <div className="glass-card p-3 rounded-xl">
              <div className="flex items-center gap-2">
                <Bird className="size-4 text-secondary" />
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Raza</p>
                  <p className="text-sm font-semibold">{pigeon.breed}</p>
                </div>
              </div>
            </div>
          )}
          <div className="glass-card p-3 rounded-xl">
            <div className="flex items-center gap-2">
              <Palette className="size-4 text-amber-500" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Color</p>
                <p className="text-sm font-semibold">{pigeon.color}</p>
              </div>
            </div>
          </div>
          <div className="glass-card p-3 rounded-xl">
            <div className="flex items-center gap-2">
              <Bird className="size-4 text-cyan-500" />
              <div>
                <p className="text-[10px] text-muted-foreground uppercase tracking-wide">Sexo</p>
                <p className="text-sm font-semibold">{getSexLabel(pigeon.sex)}</p>
              </div>
            </div>
          </div>
        </div>

        {/* Info de padres */}
        {(pigeon.motherName || pigeon.fatherName) && (
          <div className="mt-3 glass-card p-3 rounded-xl">
            <p className="text-[10px] text-muted-foreground uppercase tracking-wide mb-1.5">Genealogía</p>
            <div className="flex gap-4 text-sm">
              {pigeon.motherName && (
                <span className="text-muted-foreground">♀ Madre: <strong className="text-foreground">{pigeon.motherName}</strong></span>
              )}
              {pigeon.fatherName && (
                <span className="text-muted-foreground">♂ Padre: <strong className="text-foreground">{pigeon.fatherName}</strong></span>
              )}
            </div>
          </div>
        )}
      </div>

      <Separator className="my-3" />

      {/* Navegación por pestañas */}
      <div className="px-4">
        <div className="flex gap-1 overflow-x-auto pb-1 custom-scrollbar">
          {PROFILE_TABS.map((tab) => (
            <motion.button
              key={tab.id}
              whileTap={{ scale: 0.97 }}
              onClick={() => setActiveTab(tab.id)}
              className={`
                flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium whitespace-nowrap transition-colors
                ${activeTab === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-muted'
                }
              `}
            >
              <tab.icon className="size-3.5" />
              {tab.label}
            </motion.button>
          ))}
        </div>
      </div>

      {/* Contenido de las pestañas */}
      <div className="px-4 pt-4 pb-32">
        <AnimatePresence mode="wait">
          {/* ============================================
              TAB: Datos Generales
              ============================================ */}
          {activeTab === 'general' && (
            <motion.div
              key="general"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="space-y-4"
            >
              {!isEditing ? (
                <>
                  {/* Vista de solo lectura */}
                  <div className="space-y-3">
                    <InfoRow label="Nombre" value={pigeon.name} />
                    <InfoRow label="Color" value={pigeon.color} />
                    {pigeon.breed && <InfoRow label="Raza" value={pigeon.breed} />}
                    <InfoRow label="Sexo" value={getSexLabel(pigeon.sex)} />
                    <InfoRow label="Rol" value={displayRole} />
                    {pigeon.birthDate && (
                      <InfoRow label="Nacimiento" value={new Date(pigeon.birthDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })} />
                    )}
                    {pigeon.age && <InfoRow label="Edad" value={pigeon.age.label} />}
                    {pigeon.observations && (
                      <div>
                        <p className="text-xs text-muted-foreground mb-1">Observaciones</p>
                        <p className="text-sm text-foreground bg-muted/50 rounded-lg p-3">{pigeon.observations}</p>
                      </div>
                    )}
                  </div>
                  {isActive && (
                    <Button className="w-full rounded-lg" onClick={startEditing}>
                      <Edit3 className="size-4 mr-1.5" />
                      Editar Datos
                    </Button>
                  )}
                </>
              ) : (
                <>
                  {/* Formulario de edición */}
                  <div className="space-y-4">
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium">Nombre</Label>
                      <Input value={editName} onChange={(e) => setEditName(e.target.value)} className="rounded-lg" />
                    </div>

                    {/* Color (con restricción de edad para pichones) */}
                    <div className="space-y-1.5 relative">
                      <Label className="text-sm font-medium">
                        Color
                        {!canEditColor && (
                          <span className="ml-1 text-destructive text-[10px]">(Bloqueado - pichón menor de 15 días)</span>
                        )}
                      </Label>
                      <Input
                        value={colorSearch || editColor}
                        onChange={(e) => { setColorSearch(e.target.value); setEditColor(e.target.value); setShowColorDropdown(true); }}
                        onFocus={() => setShowColorDropdown(true)}
                        onClick={(e) => e.stopPropagation()}
                        disabled={!canEditColor}
                        className="rounded-lg"
                      />
                      {canEditColor && renderSmallDropdown(
                        showColorDropdown, setShowColorDropdown,
                        colorSuggestions.map((c) => ({ value: c, label: c })),
                        editColor,
                        (v) => { setEditColor(v); setColorSearch(''); }
                      )}
                    </div>

                    {/* Raza */}
                    <div className="space-y-1.5 relative">
                      <Label className="text-sm font-medium">Raza</Label>
                      <Input
                        value={breedSearch || editBreed}
                        onChange={(e) => { setBreedSearch(e.target.value); setEditBreed(e.target.value); setShowBreedDropdown(true); }}
                        onFocus={() => setShowBreedDropdown(true)}
                        onClick={(e) => e.stopPropagation()}
                        className="rounded-lg"
                      />
                      {renderSmallDropdown(
                        showBreedDropdown, setShowBreedDropdown,
                        breedSuggestions.map((b) => ({ value: b, label: b })),
                        editBreed,
                        (v) => { setEditBreed(v); setBreedSearch(''); }
                      )}
                    </div>

                    {/* Sexo (con restricción de edad) */}
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium">
                        Sexo
                        {!canEditSex && (
                          <span className="ml-1 text-destructive text-[10px]">(Bloqueado - pichón menor de 90 días)</span>
                        )}
                      </Label>
                      <div className="grid grid-cols-3 gap-2">
                        {SEX_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            disabled={!canEditSex}
                            onClick={() => setEditSex(opt.value)}
                            className={`py-2 px-2 rounded-lg text-sm font-medium border transition-all
                              ${editSex === opt.value ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:border-primary/50'}
                              ${!canEditSex ? 'opacity-50 cursor-not-allowed' : ''}
                            `}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Fecha de nacimiento (editable siempre) */}
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium">Fecha de Nacimiento</Label>
                      <Input type="date" value={editBirthDate} onChange={(e) => setEditBirthDate(e.target.value)} className="rounded-lg" max={new Date().toISOString().split('T')[0]} />
                    </div>

                    {/* Foto */}
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium">
                        <Camera className="size-3.5 inline mr-1" />
                        Foto de la Paloma
                      </Label>
                      <input
                        type="file"
                        ref={photoInputRef}
                        onChange={handleFileChange}
                        accept="image/*"
                        className="hidden"
                      />
                      
                      <div 
                        onClick={() => photoInputRef.current?.click()}
                        className={`
                          relative glass-card rounded-2xl p-4 flex flex-col items-center justify-center gap-3 border-2 border-dashed transition-all cursor-pointer
                          ${previewPhotoUrl ? 'border-primary/50 bg-primary/5' : 'border-muted-foreground/20 hover:border-primary/30'}
                          ${isUploadingPhoto ? 'opacity-70 pointer-events-none' : ''}
                        `}
                      >
                        {previewPhotoUrl ? (
                          <div className="relative group size-24">
                            <img 
                              src={previewPhotoUrl} 
                              alt="Preview" 
                              className="size-full object-cover rounded-xl shadow-md border-2 border-white/50" 
                            />
                            {isUploadingPhoto ? (
                              <div className="absolute inset-0 bg-black/40 rounded-xl flex items-center justify-center">
                                <Loader2 className="size-6 text-white animate-spin" />
                              </div>
                            ) : (
                              <button
                                onClick={removePhoto}
                                className="absolute -top-2 -right-2 size-6 bg-destructive text-white rounded-full flex items-center justify-center shadow-lg hover:scale-110 transition-transform"
                                type="button"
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
                              <span className="text-xs font-medium block">Toca para cambiar foto</span>
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Rol (con restricción de edad) */}
                    <div className="space-y-1.5 relative">
                      <Label className="text-sm font-medium">
                        Rol
                        {!canEditRole && (
                          <span className="ml-1 text-destructive text-[10px]">(Bloqueado - pichón menor de 90 días)</span>
                        )}
                      </Label>
                      <Input
                        readOnly
                        value={editRole === 'UNDEFINED' ? 'Sin Definir' : conditionRoleGender(editRole, editSex)}
                        onClick={(e) => { e.stopPropagation(); if (canEditRole) setShowRoleDropdown(!showRoleDropdown); }}
                        disabled={!canEditRole}
                        className={`rounded-lg ${canEditRole ? 'cursor-pointer' : 'opacity-50'}`}
                      />
                      {canEditRole && renderSmallDropdown(
                        showRoleDropdown, setShowRoleDropdown,
                        currentRoles,
                        editRole,
                        setEditRole
                      )}
                    </div>

                    {/* Observaciones */}
                    <div className="space-y-1.5">
                      <Label className="text-sm font-medium">
                        <FileText className="size-3.5 inline mr-1" />
                        Observaciones
                      </Label>
                      <Textarea
                        value={editObservations}
                        onChange={(e) => setEditObservations(e.target.value)}
                        className="rounded-lg resize-none min-h-[80px]"
                        rows={3}
                      />
                    </div>
                  </div>

                  {/* Botones del formulario */}
                  <div className="flex gap-3">
                    <Button variant="outline" className="flex-1 rounded-lg" onClick={cancelEditing}>Cancelar</Button>
                    <Button className="flex-1 rounded-lg bg-gradient-to-r from-primary to-secondary text-white" onClick={saveEdits} disabled={isSaving}>
                      {isSaving ? <Loader2 className="size-4 animate-spin mr-1.5" /> : <Save className="size-4 mr-1.5" />}
                      {isSaving ? 'Guardando...' : 'Guardar'}
                    </Button>
                  </div>
                </>
              )}
            </motion.div>
          )}

          {/* ============================================
              TAB: Reproducción
              ============================================ */}
          {activeTab === 'breeding' && (
            <motion.div
              key="breeding"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="space-y-3"
            >
              {breedings.length === 0 ? (
                <div className="text-center py-8">
                  <Heart className="size-12 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">No hay reproducciones registradas</p>
                </div>
              ) : (
                breedings.map((b) => (
                  <div key={b.id} className="glass-card p-4 rounded-xl">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-xs text-muted-foreground">Rol: {b.role}</p>
                        <p className="text-sm font-semibold mt-1">Estado: {b.state}</p>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(b.createdAt).toLocaleDateString('es-ES')}
                      </span>
                    </div>
                    <div className="space-y-1 text-sm">
                      {b.male && (
                        <p className="text-muted-foreground">
                          ♂ Macho: <strong className="text-foreground">{b.male.name}</strong>
                        </p>
                      )}
                      {b.female && (
                        <p className="text-muted-foreground">
                          ♀ Hembra: <strong className="text-foreground">{b.female.name}</strong>
                        </p>
                      )}
                      {b.useFosters && (b.fosterMale || b.fosterFemale) && (
                        <p className="text-xs text-amber-600 dark:text-amber-400">
                          🔄 Corredores: {b.fosterMale?.name} / {b.fosterFemale?.name}
                        </p>
                      )}
                      {b.notes && (
                        <p className="text-xs text-muted-foreground mt-2">{b.notes}</p>
                      )}
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {/* ============================================
              TAB: Tratamientos
              ============================================ */}
          {activeTab === 'treatments' && (
            <motion.div
              key="treatments"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="space-y-3"
            >
              {treatments.length === 0 ? (
                <div className="text-center py-8">
                  <Pill className="size-12 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">No hay tratamientos registrados</p>
                </div>
              ) : (
                treatments.map((t) => (
                  <div key={t.id} className="glass-card p-4 rounded-xl">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-sm font-semibold">{t.disease}</p>
                        <p className="text-xs text-muted-foreground">{t.medication}</p>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {t.startDate ? new Date(t.startDate).toLocaleDateString('es-ES') : 'Sin fecha'}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      {t.dosage && <p>Dosis: {t.dosage}</p>}
                      {t.frequency && <p>Frecuencia: {t.frequency}</p>}
                      {t.duration && <p>Duración: {t.duration} días</p>}
                      {t.isAllLoft && (
                        <p className="text-amber-600 dark:text-amber-400">🏠 Aplicado a todo el palomar</p>
                      )}
                      {t.veterinarian && <p>Veterinario: {t.veterinarian}</p>}
                      {t.observations && <p className="mt-2">{t.observations}</p>}
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {/* ============================================
              TAB: Capturas
              ============================================ */}
          {activeTab === 'captures' && (
            <motion.div
              key="captures"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              className="space-y-3"
            >
              {captures.length === 0 ? (
                <div className="text-center py-8">
                  <Target className="size-12 text-muted-foreground/30 mx-auto mb-3" />
                  <p className="text-sm text-muted-foreground">No hay capturas registradas</p>
                </div>
              ) : (
                captures.map((c) => (
                  <div key={c.id} className="glass-card p-4 rounded-xl">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-xs text-muted-foreground">Rol: {c.role}</p>
                        <p className="text-sm font-semibold mt-1">Capturó: {c.capturedName}</p>
                      </div>
                      <span className="text-[10px] text-muted-foreground">
                        {new Date(c.captureDate).toLocaleDateString('es-ES')}
                      </span>
                    </div>
                    <div className="space-y-1 text-xs text-muted-foreground">
                      <p>Color: {c.capturedColor}</p>
                      <p>Sexo: {c.capturedSex}</p>
                      {c.capturedBreed && <p>Raza: {c.capturedBreed}</p>}
                      {c.ringNumber && <p>Anilla: {c.ringNumber}</p>}
                      {c.weatherConditions && <p>Clima: {c.weatherConditions}</p>}
                      {c.observations && <p className="mt-2">{c.observations}</p>}
                    </div>
                  </div>
                ))
              )}
            </motion.div>
          )}

          {/* ============================================
              TAB: Historial (PigeonProfileHistory)
              ============================================ */}
          {activeTab === 'history' && (
            <motion.div
              key="history"
              initial={{ opacity: 0, x: 10 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
            >
              {history.length === 0 ? (
                <PlaceholderTab
                  icon={<Clock className="size-8 text-muted-foreground/30" />}
                  title="Sin Historial"
                  description="No hay registros de actividad para esta paloma aún."
                />
              ) : (
                <div className="space-y-2">
                  {history.map((entry, idx) => (
                    <motion.div
                      key={entry.id}
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.05 }}
                      className="glass-card p-3 rounded-xl"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-foreground">{entry.summary}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[10px] text-muted-foreground">
                              {moduleLabels[entry.module] || entry.module}
                            </span>
                          </div>
                        </div>
                        <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                          {new Date(entry.createdAt).toLocaleDateString('es-ES', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                    </motion.div>
                  ))}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* ============================================
            Sección de Baja / Recuperación
            ============================================ */}
        <Separator className="my-6" />
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Gestión de Estado</h3>

          {isActive ? (
            /* Botón para registrar baja (solo si está activa) */
            <Button
              variant="destructive"
              className="w-full rounded-lg"
              onClick={() => setShowBajaDialog(true)}
            >
              Registrar Baja
            </Button>
          ) : (
            <>
              {/* Info de la baja actual */}
              {pigeon.bajaType && (
                <div className="glass-card p-3 rounded-xl border-l-4 border-destructive">
                  <div className="flex items-center gap-2 mb-1">
                    {pigeon.bajaType === 'DEATH' && <Skull className="size-4 text-destructive" />}
                    {pigeon.bajaType === 'LOSS' && <SearchX className="size-4 text-amber-500" />}
                    {pigeon.bajaType === 'SALE' && <ShoppingBag className="size-4 text-secondary" />}
                    <span className="text-sm font-medium">
                      Baja por: {getBajaTypeLabel(pigeon.bajaType)}
                    </span>
                  </div>
                  {pigeon.bajaDate && (
                    <p className="text-xs text-muted-foreground">
                      Fecha: {new Date(pigeon.bajaDate).toLocaleDateString('es-ES')}
                    </p>
                  )}
                  {pigeon.bajaReason && (
                    <p className="text-xs text-muted-foreground mt-1">{pigeon.bajaReason}</p>
                  )}
                </div>
              )}

              {/* Botón de recuperación (solo si es PÉRDIDA) */}
              {pigeon.bajaType === 'LOSS' && (
                <Button
                  className="w-full rounded-lg bg-success hover:bg-success/90 text-white"
                  onClick={handleRecover}
                  disabled={isRecovering}
                >
                  <RotateCcw className={`size-4 mr-1.5 ${isRecovering ? 'animate-spin' : ''}`} />
                  {isRecovering ? 'Recuperando...' : 'Recuperar Paloma'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* ============================================
          Diálogo de Registro de Baja
          ============================================ */}
      <AnimatePresence>
        {showBajaDialog && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[60] bg-black/50 flex items-end justify-center"
            onClick={() => setShowBajaDialog(false)}
          >
            <motion.div
              initial={{ y: 300, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 300, opacity: 0 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[480px] bg-background rounded-t-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold">Registrar Baja</h3>
                <motion.button whileTap={{ scale: 0.9 }} onClick={() => setShowBajaDialog(false)}>
                  <X className="size-5 text-muted-foreground" />
                </motion.button>
              </div>

              <p className="text-sm text-muted-foreground">
                Selecciona el tipo de baja para <strong>{pigeon.name}</strong>
              </p>

              {/* Selección de tipo de baja */}
              <div className="space-y-2">
                {[
                  { value: 'DEATH', label: 'Fallecimiento', icon: <Skull className="size-4 text-destructive" />, desc: 'Permanente, sin recuperación' },
                  { value: 'LOSS', label: 'Pérdida', icon: <SearchX className="size-4 text-amber-500" />, desc: 'Puede recuperarse más tarde' },
                  { value: 'SALE', label: 'Venta', icon: <ShoppingBag className="size-4 text-secondary" />, desc: 'Vinculado al módulo Compra Venta' },
                ].map((opt) => (
                  <motion.button
                    key={opt.value}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setBajaType(opt.value)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-all text-left
                      ${bajaType === opt.value
                        ? 'border-destructive bg-destructive/5'
                        : 'border-border hover:border-destructive/50'
                      }
                    `}
                  >
                    {opt.icon}
                    <div className="flex-1">
                      <p className="text-sm font-medium">{opt.label}</p>
                      <p className="text-[10px] text-muted-foreground">{opt.desc}</p>
                    </div>
                    {bajaType === opt.value && (
                      <div className="w-4 h-4 rounded-full bg-destructive flex items-center justify-center">
                        <div className="w-1.5 h-1.5 rounded-full bg-white" />
                      </div>
                    )}
                  </motion.button>
                ))}
              </div>

              {/* Motivo (obligatorio para muerte y pérdida) */}
              {(bajaType === 'DEATH' || bajaType === 'LOSS') && (
                <div className="space-y-1.5">
                  <Label className="text-sm font-medium">
                    Motivo <span className="text-destructive">*</span>
                  </Label>
                  <Textarea
                    value={bajaReason}
                    onChange={(e) => setBajaReason(e.target.value)}
                    placeholder={bajaType === 'DEATH' ? 'Describe las circunstancias...' : 'Describe cómo se perdió...'}
                    className="rounded-lg resize-none"
                    rows={2}
                  />
                </div>
              )}

              {/* Botones del diálogo */}
              <div className="flex gap-3 pt-2">
                <Button variant="outline" className="flex-1 rounded-lg" onClick={() => setShowBajaDialog(false)}>
                  Cancelar
                </Button>
                <Button
                  variant="destructive"
                  className="flex-1 rounded-lg"
                  onClick={handleBaja}
                  disabled={!bajaType || isProcessingBaja}
                >
                  {isProcessingBaja ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar Baja'}
                </Button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ============================================
// Componente auxiliar: fila de información
// Muestra una etiqueta y su valor de forma legible
// ============================================
function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-foreground">{value}</span>
    </div>
  );
}

// ============================================
// Componente auxiliar: pestaña placeholder
// Se usa para módulos que aún no están implementados
// ============================================
function PlaceholderTab({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-12">
      {icon}
      <h3 className="text-base font-semibold text-foreground mt-4">{title}</h3>
      <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">{description}</p>
    </div>
  );
}
