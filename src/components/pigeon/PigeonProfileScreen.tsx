// ============================================
// PERFIL DE PALOMA "STATIFY EXPERIENCE" - PalomaGest
// El documento de identidad premium para tus ejemplares.
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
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
  Save,
  X,
  FileText,
  Loader2,
  Camera,
  ChevronRight,
  ShieldAlert,
  History,
  Activity,
  Zap,
  Share2,
  Dna,
  Stethoscope,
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
import { prepareImageForUpload } from '@/lib/image-resize';
import { fetchAllPages } from '@/lib/list-pages';
import { optimizedImageUrl } from '@/lib/image-url';
import { syncMutate, getCachedRows, cacheRows } from '@/lib/sync/engine';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { SelectionDrawer } from '@/components/ui/selection-drawer';
import { ProfileShareSheet } from '@/components/pigeon/ProfileShareSheet';
import { PedigreeTree, type PedigreeTreeDto } from '@/components/pigeon/PedigreeTree';
import { PigeonGallery } from '@/components/pigeon/PigeonGallery';
import { SafeImage } from '@/components/ui/SafeImage';

// ============================================
// Tipos y Opciones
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

// v4.3.1 (auditoría): etiquetas legibles para el selector de rol del
// formulario de edición (BASE_ROLES antes estaba declarado sin uso)
const ROLE_LABELS: Record<string, string> = {
  SEDUCTOR: 'Seductor/a',
  REPRODUCTOR: 'Reproductor/a',
  CORREDOR: 'Corredor/a',
  CAPTURE: 'Captura',
  CHICK: 'Pichón',
  UNDEFINED: 'Sin Definir',
};

export interface PigeonData {
  id: string;
  name: string;
  ringNumber: string | null; // v4.3.15: No. de anilla (opcional)
  chipCode: string | null; // V5 Fase H (P7-4): chip/RFID del ejemplar (opcional)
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
  mother?: { id: string; name: string; color: string; role: string; sex: string };
  father?: { id: string; name: string; color: string; role: string; sex: string };
  children?: { id: string; name: string; color: string; role: string; sex: string; birthDate: string | null }[];
  sons?: { id: string; name: string; color: string; role: string; sex: string; birthDate: string | null }[];
  age: AgeResult | null;
  colorEditableAt: string | null;
  sexEditableAt: string | null;
  roleEditableAt: string | null;
  createdAt: string;
  // v4.4.0: token del enlace público (null = sin enlace). El GET del
  // detalle viaja la fila completa → el campo llega solo tras aplicar
  // la migración; undefined = app vieja contra BD vieja
  shareToken?: string | null;
}

interface HistoryEntry {
  id: string;
  module: string;
  action: string;
  summary: string;
  createdAt: string;
}

// v4.3.17: palomas activas del espejo/listado para vincular madre y
// padre desde el formulario de edición (misma forma que AddPigeonForm)
interface ExistingPigeon {
  id: string;
  name: string;
  sex: string;
  color: string;
}

// ============================================
// Variantes de Animación
// ============================================
const containerVariants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: { staggerChildren: 0.05, delayChildren: 0.1 } },
};

// ============================================
// Pantalla PigeonProfileScreen
// ============================================
export function PigeonProfileScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const selectedPigeonId = useAppStore((s) => s.selectedPigeonId);

  // --- Estado ---
  const [pigeon, setPigeon] = useState<PigeonData | null>(null);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [breedings, setBreedings] = useState<any[]>([]);
  const [treatments, setTreatments] = useState<any[]>([]);
  const [captures, setCaptures] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  // v4.4.0: árbol genealógico (5 generaciones desde V5 Fase B; no
  // bloquea el perfil: si falla, la tarjeta clásica de linaje sigue)
  const [pedigree, setPedigree] = useState<PedigreeTreeDto | null>(null);
  // V5 Fase B (P1): COI del ejemplar y sus ancestros comunes — la
  // tarjeta «Genética» del perfil (solo si hay cálculo: coi !== null)
  const [coiData, setCoiData] = useState<{
    coi: number;
    commonAncestors: { id: string; name: string; viaFather: number; viaMother: number }[];
  } | null>(null);
  // V5 Fase C (P2-6): historia clínica consolidada — retirada activa,
  // tratamientos del historial y próximas citas preventivas. Online
  // por diseño (agrega en servidor); sin conexión la tarjeta no
  // aparece y el perfil v4 queda intacto (misma filosofía que COI).
  const [healthSummary, setHealthSummary] = useState<{
    withdrawal: { inWithdrawal: boolean; until: string | null; daysRemaining: number; medication: string | null; disease: string | null };
    activeTreatments: number;
    totalTreatments: number;
    recentIncidents: { id: string; summary: string; createdAt: string }[];
    upcomingAppointments: { protocolId: string; name: string; medication: string; date: string }[];
  } | null>(null);

  // Formulario
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editRingNumber, setEditRingNumber] = useState(''); // v4.3.15: anilla editable
  const [editChipCode, setEditChipCode] = useState(''); // V5 Fase H (P7-4): chip/RFID editable
  const [editColor, setEditColor] = useState('');
  const [editBreed, setEditBreed] = useState('');
  const [editSex, setEditSex] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editObservations, setEditObservations] = useState('');
  const [editBirthDate, setEditBirthDate] = useState('');
  // v4.3.17: genealogía editable — madre/padre vinculables desde el perfil
  const [editMotherId, setEditMotherId] = useState('');
  const [editFatherId, setEditFatherId] = useState('');
  // V5 Fase B (P1): fenotipo y linaje del ejemplar (texto libre ≤ 120)
  const [editEyeColor, setEditEyeColor] = useState('');
  const [editFeatherPattern, setEditFeatherPattern] = useState('');
  const [editLineageName, setEditLineageName] = useState('');
  const [existingPigeons, setExistingPigeons] = useState<ExistingPigeon[]>([]);
  const [showMotherDropdown, setShowMotherDropdown] = useState(false);
  const [showFatherDropdown, setShowFatherDropdown] = useState(false);
  const [editPhotoUrl, setEditPhotoUrl] = useState<string | null>(null);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Baja
  const [showBajaDialog, setShowBajaDialog] = useState(false);
  const [bajaType, setBajaType] = useState('');
  const [bajaReason, setBajaReason] = useState('');
  const [isProcessingBaja, setIsProcessingBaja] = useState(false);
  const [isRecovering, setIsRecovering] = useState(false);

  // Dropdowns
  const [colorOptions, setColorOptions] = useState<string[]>([]);
  const [breedOptions, setBreedOptions] = useState<string[]>([]);
  const [showColorDropdown, setShowColorDropdown] = useState(false);
  const [showBreedDropdown, setShowBreedDropdown] = useState(false);
  const [colorSearch, setColorSearch] = useState('');
  const [breedSearch, setBreedSearch] = useState('');

  // --- Carga de Datos ---
  const loadPigeonData = useCallback(async () => {
    if (!selectedPigeonId) return;
    setIsLoading(true);
    try {
      const [pRes, hRes, bRes, tRes, cRes] = await Promise.all([
        apiFetch(`/api/pigeons/${selectedPigeonId}`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/profile-history`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/breedings`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/treatments`),
        apiFetch(`/api/pigeons/${selectedPigeonId}/captures`),
      ]);

      if (pRes.ok) {
        const data = await pRes.json();
        setPigeon(data);
        setEditName(data.name);
        setEditRingNumber(data.ringNumber || ''); // v4.3.15
        setEditChipCode(data.chipCode || ''); // V5 Fase H (P7-4)
        setEditColor(data.color);
        setEditBreed(data.breed || '');
        setEditSex(data.sex);
        setEditRole(data.role);
        setEditObservations(data.observations || '');
        setEditBirthDate(data.birthDate ? data.birthDate.split('T')[0] : '');
        // v4.3.17: padres actuales (fallback al objeto incluido del GET)
        setEditMotherId(data.motherId || data.mother?.id || '');
        setEditFatherId(data.fatherId || data.father?.id || '');
        // V5 Fase B (P1): fenotipo y linaje (nulos en palomas v4)
        setEditEyeColor(data.eyeColor || '');
        setEditFeatherPattern(data.featherPattern || '');
        setEditLineageName(data.lineageName || '');
        setEditPhotoUrl(data.photo);
        setPreviewPhotoUrl(data.photo);
      }
      if (hRes.ok) {
        const historyData = await hRes.json();
        setHistory(historyData);
      }
      if (bRes.ok) {
        const breedingsData = await bRes.json();
        setBreedings(breedingsData);
      }
      if (tRes.ok) {
        const treatmentsData = await tRes.json();
        setTreatments(treatmentsData);
      }
      if (cRes.ok) {
        const capturesData = await cRes.json();
        setCaptures(capturesData);
      }
      // v4.4.0: pedigree — FUERA del bloque crítico (si falla, el
      // perfil carga igual con la tarjeta de linaje).
      // V5 Fase B: la misma respuesta trae 5 generaciones (campos
      // nuevos opcionales) y el COI se pide aparte.
      setPedigree(null);
      setCoiData(null);
      setHealthSummary(null);
      try {
        const pedRes = await apiFetch(`/api/pigeons/${selectedPigeonId}/pedigree`);
        if (pedRes.ok) setPedigree(await pedRes.json());
      } catch { /* pedigree opcional */ }
      // V5 Fase B (P1): COI del ejemplar + ancestros que lo causan.
      // Online por diseño (cálculo de servidor); offline la tarjeta
      // no aparece — el perfil v4 sigue intacto.
      try {
        const coiRes = await apiFetch(`/api/genetics/coi/${selectedPigeonId}`);
        if (coiRes.ok) {
          const coiJson = await coiRes.json();
          if (coiJson.coi !== null && coiJson.coi !== undefined) {
            setCoiData(coiJson);
          }
        }
      } catch { /* COI opcional */ }
      // V5 Fase C (P2-6): resumen de salud del ejemplar (retirada +
      // historia + citas preventivas). No bloquea el perfil.
      try {
        const hsRes = await apiFetch(`/api/pigeons/${selectedPigeonId}/health-summary`);
        if (hsRes.ok) {
          const hsJson = await hsRes.json();
          if (hsJson && (hsJson.totalTreatments > 0 || hsJson.upcomingAppointments?.length > 0)) {
            setHealthSummary(hsJson);
          }
        }
      } catch { /* resumen de salud opcional */ }
    } catch { toast.error('Error al cargar datos'); }
    finally { setIsLoading(false); }
  }, [selectedPigeonId]);

  useEffect(() => {
    // Microtask: difiere el setIsLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void loadPigeonData();
    });
  }, [loadPigeonData]);

  // v4.3.17: palomas activas para vincular madre/padre al editar.
  // Cache-first (espejo del sync, offline OK tras el primer pull) +
  // refresco online — mismo patrón que AddPigeonForm.
  useEffect(() => {
    let cancelled = false;
    async function loadPigeons() {
      try {
        const cached = await getCachedRows('pigeons');
        if (!cancelled && cached.length > 0) {
          setExistingPigeons(
            cached
              .filter((p) => p.status === 'ACTIVE')
              .map((p) => ({
                id: String(p.id),
                name: String(p.name ?? ''),
                sex: String(p.sex ?? 'UNDEFINED'),
                color: String(p.color ?? ''),
              }))
          );
        }
      } catch { /* espejo no disponible: seguir con red */ }
      try {
        // Fase 3 (PG-21): selector completo por páginas acotadas (cursor)
        const rows = await fetchAllPages<ExistingPigeon>('/api/pigeons?status=ACTIVE');
        if (!cancelled) {
          setExistingPigeons(rows);
          void cacheRows('pigeons', rows);
        }
      } catch { /* sin red: ya están los datos del espejo */ }
    }
    void loadPigeons();
    return () => { cancelled = true; };
  }, []);

  // --- Handlers ---
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const localUrl = URL.createObjectURL(file);
    setPreviewPhotoUrl(localUrl);
    setIsUploadingPhoto(true);
    try {
      const reader = new FileReader();
      reader.onloadend = async () => {
        const res = await apiFetch('/api/upload', {
          // P0-I3: subida de imagen (base64) — fuera del timeout de 30 s
          // por defecto; redes móviles lentas necesitan margen
          signal: AbortSignal.timeout(120_000),
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ image: reader.result, filename: `pigeon-${Date.now()}` }),
        });
        if (res.ok) {
          const data = await res.json();
          setEditPhotoUrl(data.url);
          toast.success('Foto subida');
        } else {
          setPreviewPhotoUrl(pigeon?.photo || null);
          toast.error('Error al subir');
        }
        setIsUploadingPhoto(false);
      };
      // Fase 3 (PG-23): procesar la imagen ANTES de subir — reduce
      // fotos de cámara (12 MP / 5 MB → ~0,3-0,4 MB) en el cliente;
      // ante cualquier fallo devuelve el archivo original intacto
      const prepared = await prepareImageForUpload(file);
      reader.readAsDataURL(prepared.blob);
    } catch { setIsUploadingPhoto(false); }
  };

  const saveEdits = async () => {
    if (!pigeon || !editName.trim()) return;
    setIsSaving(true);
    try {
      // Sync offline (v3.8.0): edición con outbox si no hay red
      const result = await syncMutate('pigeons', 'update', {
        id: pigeon.id,
        data: {
          name: editName.trim(), ringNumber: editRingNumber.trim() || null, chipCode: editChipCode.trim() || null, color: editColor.trim(), breed: editBreed.trim() || null,
          sex: editSex, role: editRole, observations: editObservations.trim() || null,
          birthDate: editBirthDate || null, photo: editPhotoUrl || null,
          // v4.3.17: genealogía editable (el PUT ya valida propiedad,
          // propio-padre y padre≠madre)
          motherId: editMotherId || null,
          fatherId: editFatherId || null,
          // V5 Fase B (P1): fenotipo + linaje del ejemplar (referencia
          // suave por nombre — el catálogo de linajes va aparte)
          eyeColor: editEyeColor.trim() || null,
          featherPattern: editFeatherPattern.trim() || null,
          lineageName: editLineageName.trim() || null,
        },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Guardado offline — se sincronizará al reconectar' : 'Perfil actualizado');
        setIsEditing(false);
        if (result.queued) {
          // Sin red: reflejar la edición en el estado local hasta el próximo sync.
          // v4.3.17: se conserva el objeto mother/father si el vínculo no cambió;
          // si cambió, el nombre sale de la lista local y los objetos completos
          // llegan con el próximo pull.
          setPigeon((prev: any) => {
            if (!prev) return prev;
            const sameMother = prev.mother && prev.mother.id === editMotherId;
            const sameFather = prev.father && prev.father.id === editFatherId;
            return {
              ...prev,
              name: editName.trim(), ringNumber: editRingNumber.trim() || null, chipCode: editChipCode.trim() || null, color: editColor.trim(), breed: editBreed.trim() || null,
              sex: editSex, role: editRole, observations: editObservations.trim() || null,
              birthDate: editBirthDate || null,
              photo: editPhotoUrl || prev.photo,
              motherId: editMotherId || null,
              fatherId: editFatherId || null,
              mother: editMotherId ? (sameMother ? prev.mother : undefined) : null,
              father: editFatherId ? (sameFather ? prev.father : undefined) : null,
              motherName: editMotherId
                ? (sameMother ? prev.mother.name : existingPigeons.find((p) => p.id === editMotherId)?.name ?? null)
                : null,
              fatherName: editFatherId
                ? (sameFather ? prev.father.name : existingPigeons.find((p) => p.id === editFatherId)?.name ?? null)
                : null,
            };
          });
        } else {
          await loadPigeonData();
        }
      } else {
        toast.error(result.error || 'Error al guardar');
      }
    } catch { toast.error('Error de conexión'); }
    finally { setIsSaving(false); }
  };

  const handleBaja = async () => {
    if (!pigeon || !bajaType) return;
    setIsProcessingBaja(true);
    try {
      // Sync offline (v3.8.0): baja = status INACTIVE + motivo (con outbox)
      const result = await syncMutate('pigeons', 'update', {
        id: pigeon.id,
        data: {
          status: 'INACTIVE',
          bajaType,
          bajaReason: bajaReason.trim() || null,
          bajaDate: new Date().toISOString(),
        },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Baja registrada offline — se sincronizará al reconectar' : 'Baja registrada');
        setShowBajaDialog(false);
        if (result.queued) {
          setPigeon((prev: any) => prev ? { ...prev, status: 'INACTIVE', bajaType, bajaReason: bajaReason.trim() || null } : prev);
        } else {
          await loadPigeonData();
        }
      } else {
        toast.error(result.error || 'Error al registrar la baja');
      }
    } catch { toast.error('Error'); }
    finally { setIsProcessingBaja(false); }
  };

  // v4.3.18: hoja de exportación (PDF profesional) y compartición
  // (WhatsApp / Telegram / portapapeles) — reemplaza el antiguo TXT
  const [showShareSheet, setShowShareSheet] = useState(false);

  const canEditColor = pigeon && (!pigeon.colorEditableAt || new Date() >= new Date(pigeon.colorEditableAt));
  const canEditSex = pigeon && (!pigeon.sexEditableAt || new Date() >= new Date(pigeon.sexEditableAt));
  const canEditRole = pigeon && (!pigeon.roleEditableAt || new Date() >= new Date(pigeon.roleEditableAt));

  // Color de glow según el rol (aurora synthwave)
  // IMPORTANTE: useMemo debe ir ANTES de cualquier return condicional
  // para cumplir con las Rules of Hooks de React
  const roleGlowColor = useMemo(() => {
    if (!pigeon) return 'oklch(0.65 0.29 350)'; // magenta por defecto
    switch (pigeon.role) {
      case 'SEDUCTOR': return 'oklch(0.65 0.29 350)';   // magenta
      case 'REPRODUCTOR': return 'oklch(0.55 0.25 295)'; // violeta
      case 'CORREDOR': return 'oklch(0.82 0.20 85)';     // amarillo
      case 'CAPTURE': return 'oklch(0.78 0.18 200)';     // cian
      case 'CHICK': return 'oklch(0.65 0.22 160)';       // esmeralda
      default: return 'oklch(0.65 0.29 350)';            // magenta por defecto
    }
  }, [pigeon?.role]);

  if (isLoading) {
    return (
      <div className="fixed inset-0 z-50 bg-background flex flex-col items-center justify-center gap-4 aurora-bg">
        <Loader2 className="size-8 text-primary animate-spin" style={{ filter: 'drop-shadow(0 0 8px oklch(0.65 0.29 350 / 0.6))' }} />
        <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Sincronizando Perfil...</span>
      </div>
    );
  }

  if (!pigeon) return null;

  const displayRole = conditionRoleGender(pigeon.role, pigeon.sex);
  const isActive = pigeon.status === 'ACTIVE';

  return (
    <div className="fixed inset-0 z-50 bg-background overflow-y-auto pb-40 no-scrollbar relative">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-30 pointer-events-none" />

      {/* Hero Header Premium con color del rol */}
      {/* Altura mínima (no fija): con h-[280px] + overflow-hidden, un nombre
          largo (2 líneas en móvil) empujaba los badges de rol/estado por debajo
          del límite de 280px y quedaban recortados. Ahora la cabecera crece
          con el contenido y nunca corta los chips "Captura · Activado". */}
      <div className="relative min-h-[280px] w-full overflow-hidden">
        {/* Background Layer con tinte del color del rol */}
        <div className="absolute inset-0 z-0">
           {pigeon.photo ? (
             <img src={optimizedImageUrl(pigeon.photo, 200) ?? undefined} className="size-full object-cover blur-2xl opacity-40 scale-110" alt="" />
           ) : (
             <div className="size-full" style={{ background: `linear-gradient(135deg, ${roleGlowColor.replace(')', ' / 0.3)')}, oklch(0.55 0.25 295 / 0.2))` }} />
           )}
           <div className="absolute inset-0 bg-gradient-to-b from-transparent via-background/40 to-background" />
           {/* Glow del color del rol en la parte superior */}
           <div className="absolute top-0 left-1/2 -translate-x-1/2 size-64 rounded-full blur-[80px] opacity-40"
             style={{ background: `radial-gradient(circle, ${roleGlowColor.replace(')', ' / 0.5)')}, transparent 70%)` }}
           />
        </div>

        {/* Top Navigation */}
        <div className="relative z-20 px-5 pt-8 flex items-center justify-between">
           <motion.button
             whileTap={{ scale: 0.9 }}
             onClick={() => navigate('mi-palomar')}
             className="size-10 rounded-xl glass-card-premium flex items-center justify-center"
           >
              <ArrowLeft className="size-5" />
           </motion.button>
           <h2 className="text-[10px] font-black uppercase tracking-[0.3em] opacity-40 text-neon-cyan">Pigeon Sentinel ID</h2>
           <motion.button
             whileTap={{ scale: 0.9 }}
             onClick={() => setShowShareSheet(true)}
             title="Exportar / Compartir perfil"
             aria-label="Exportar o compartir perfil"
             className="size-10 rounded-xl glass-card-premium flex items-center justify-center"
           >
              <Share2 className="size-5 text-muted-foreground" />
           </motion.button>
        </div>

        {/* Profile Info Overlay */}
        <div className="relative z-10 px-5 pt-6 pb-5 flex flex-col items-center text-center">
           <motion.div
             initial={{ scale: 0.8, opacity: 0 }}
             animate={{ scale: 1, opacity: 1 }}
             className="relative size-28 rounded-3xl overflow-hidden shadow-2xl border-2 mb-4 holo-border"
             style={{
               borderColor: `${roleGlowColor.replace(')', ' / 0.4)')}`,
               boxShadow: `0 0 30px -5px ${roleGlowColor.replace(')', ' / 0.6)')}, 0 0 60px -20px oklch(0.78 0.18 200 / 0.3)`,
             }}
           >
              {pigeon.photo ? (
                <img src={optimizedImageUrl(pigeon.photo, 400) ?? undefined} className="size-full object-cover" alt={pigeon.name} />
              ) : (
                <div className="size-full flex items-center justify-center" style={{ background: `linear-gradient(135deg, ${roleGlowColor.replace(')', ' / 0.2)')}, oklch(0.13 0.025 280))` }}>
                   <Bird className="size-12" strokeWidth={1} style={{ color: `${roleGlowColor.replace(')', ' / 0.6)')}`, filter: `drop-shadow(0 0 6px ${roleGlowColor})` }} />
                </div>
              )}
              {!isActive && (
                <div className="absolute inset-0 bg-destructive/60 backdrop-blur-[2px] flex items-center justify-center">
                   <Skull className="size-8 text-white opacity-80" />
                </div>
              )}
           </motion.div>

           <h1 className="text-2xl font-black text-foreground tracking-tighter uppercase mb-1 break-words max-w-full leading-tight">
             {pigeon.name}
           </h1>
           {/* Badges de rol + estado: con flex-wrap y justify-center los chips
               (p. ej. "Captura" + "Activado") se reparten en varias líneas en
               pantallas estrechas en vez de desbordarse o quedar ocultos. */}
           <div className="flex flex-wrap items-center justify-center gap-2 max-w-full">
              <Badge className={`border-none text-[9px] font-black uppercase tracking-widest px-2 py-0.5 ${getRoleColor(displayRole)}`}
                style={{ boxShadow: `0 0 12px -2px ${roleGlowColor.replace(')', ' / 0.5)')}` }}
              >
                 {displayRole}
              </Badge>
              {isActive ? (
                <div className="flex items-center gap-1.5 bg-success/10 px-2 py-0.5 rounded-full"
                  style={{ boxShadow: '0 0 10px -2px oklch(0.65 0.22 160 / 0.4)' }}
                >
                   <div className="size-1.5 bg-success rounded-full breathe" />
                   <span className="text-[9px] font-black text-success uppercase">Activado</span>
                </div>
              ) : (
                <Badge variant="destructive" className="text-[9px] font-black tracking-widest uppercase">
                  {getBajaTypeLabel(pigeon.bajaType)}
                </Badge>
              )}
           </div>
        </div>
      </div>

      {/* Attributes Grid (KPIs) */}
      <div className="px-5 mt-2 grid grid-cols-4 gap-2 relative z-20">
         <div className="glass-card p-3 rounded-2xl text-center space-y-1">
            <Calendar className="size-3.5 text-primary mx-auto mb-1 opacity-50" />
            <p className="text-[14px] font-black leading-none">{pigeon.age?.label.split(' ')[0] || '?'}</p>
            <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground">{pigeon.age?.label.split(' ')[1] || 'Edad'}</p>
         </div>
         <div className="glass-card p-3 rounded-2xl text-center space-y-1">
            <Bird className="size-3.5 text-secondary mx-auto mb-1 opacity-50" />
            <p className="text-[10px] font-black leading-none truncate overflow-hidden">{pigeon.breed || '—'}</p>
            <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground">Raza</p>
         </div>
         <div className="glass-card p-3 rounded-2xl text-center space-y-1">
            <Palette className="size-3.5 text-amber-500 mx-auto mb-1 opacity-50" />
            <p className="text-[10px] font-black leading-none truncate overflow-hidden">{pigeon.color}</p>
            <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground">Color</p>
         </div>
         <div className="glass-card p-3 rounded-2xl text-center space-y-1">
            <Zap className="size-3.5 text-cyan-500 mx-auto mb-1 opacity-50" />
            <p className="text-[10px] font-black leading-none">{getSexLabel(pigeon.sex)}</p>
            <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground">Sexo</p>
         </div>
      </div>

      {/* Main Content Tabs */}
      <div className="px-5 mt-8">
        <Tabs defaultValue="general" className="space-y-6">
          <div className="overflow-x-auto no-scrollbar pb-1">
            <TabsList className="bg-muted/30 p-1 rounded-2xl border border-border/10 backdrop-blur-sm min-w-max flex gap-1">
               {[
                 { id: 'general', icon: Edit3, label: 'General' },
                 { id: 'breeding', icon: Heart, label: 'Cría' },
                 { id: 'treatments', icon: Pill, label: 'Salud' },
                 { id: 'captures', icon: Target, label: 'Capturas' },
                 { id: 'history', icon: Clock, label: 'Log' }
               ].map(tab => (
                 <TabsTrigger 
                   key={tab.id} 
                   value={tab.id}
                   className="rounded-xl px-4 py-2 text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm"
                 >
                   <tab.icon className="size-3 mr-1.5" />
                   {tab.label}
                 </TabsTrigger>
               ))}
            </TabsList>
          </div>

          <TabsContent value="general" className="mt-0 space-y-4">
             <AnimatePresence mode="wait">
               {!isEditing ? (
                 <motion.div key="view" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-4">
                    <div className="glass-card p-5 rounded-2xl space-y-4">
                       <InfoRow label="Identificador" value={pigeon.name} />
                       {/* v4.3.15: anilla visible solo si existe (opcional) */}
                       {pigeon.ringNumber && <InfoRow label="No. de Anilla" value={pigeon.ringNumber} />}
                       {/* V5 Fase H (P7-4): chip visible solo si existe */}
                       {pigeon.chipCode && <InfoRow label="Chip / RFID" value={pigeon.chipCode} />}
                       <InfoRow label="Raza" value={pigeon.breed || 'Cruza / Desconocida'} />
                       <InfoRow label="Color Plumaje" value={pigeon.color} />
                       <InfoRow label="Sexo" value={getSexLabel(pigeon.sex)} />
                       <InfoRow label="Rol Operativo" value={displayRole} />
                       <InfoRow label="Nacimiento" value={pigeon.birthDate ? new Date(pigeon.birthDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' }) : 'No registrada'} />
                    </div>
                    {pigeon.observations && (
                      <div className="glass-card p-5 rounded-2xl space-y-2">
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                           <FileText className="size-3" /> Observaciones
                         </p>
                         <p className="text-xs text-foreground/80 leading-relaxed italic">{pigeon.observations}</p>
                      </div>
                    )}
                    {/* V5 Fase B (P1): tarjeta de genética — COI del
                        ejemplar con sus ancestros comunes. Solo si hay
                        cálculo (con linaje registrado). */}
                    {coiData && (
                      <div className="glass-card p-5 rounded-2xl space-y-3">
                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                          <Dna className="size-3 text-pink-500" /> Genética · Consanguinidad
                        </p>
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`text-2xl font-black leading-none ${
                              coiData.coi >= 0.125
                                ? 'text-red-500'
                                : coiData.coi >= 0.0625
                                ? 'text-amber-500'
                                : 'text-green-500'
                            }`}
                          >
                            {(coiData.coi * 100).toFixed(2)}%
                          </span>
                          <span className="text-[9px] font-bold uppercase text-muted-foreground">
                            COI · coeficiente de consanguinidad (5 gen.)
                          </span>
                        </div>
                        {coiData.commonAncestors.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/70">
                              Ancestros compartidos por ambas vías
                            </p>
                            {coiData.commonAncestors.slice(0, 4).map((anc) => (
                              <div
                                key={anc.id}
                                className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-bold flex justify-between items-center"
                              >
                                <span className="truncate">{anc.name}</span>
                                <span className="text-muted-foreground shrink-0 ml-2">
                                  gen {anc.viaFather}/{anc.viaMother}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        <p className="text-[9px] leading-relaxed text-muted-foreground italic">
                          COI &lt; 6.25 %: abierto · 6.25–12.5 %: línea de cría · &gt; 12.5 %: alto —
                          decisión del criador.
                        </p>
                      </div>
                    )}
                    {/* V5 Fase C (P2-6): tarjeta «Salud» — historia clínica
                        consolidada: retirada activa (con medicamento que la
                        causa), episodios recientes y próximas citas del
                        calendario preventivo que le aplican. */}
                    {healthSummary && (
                      <div className="glass-card p-5 rounded-2xl space-y-3">
                        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                          <Stethoscope className="size-3 text-orange-500" /> Salud · Historia clínica
                        </p>
                        {healthSummary.withdrawal.inWithdrawal && healthSummary.withdrawal.until ? (
                          <div className="p-3 rounded-xl bg-orange-500/10 border border-orange-500/20 space-y-1">
                            <p className="text-xs font-black text-orange-600 dark:text-orange-400 uppercase tracking-wide">
                              ⛔ En retirada — no compite hasta{' '}
                              {new Date(healthSummary.withdrawal.until).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                            </p>
                            <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                              {healthSummary.withdrawal.daysRemaining} días restantes ·{' '}
                              {healthSummary.withdrawal.medication} ({healthSummary.withdrawal.disease})
                            </p>
                          </div>
                        ) : (
                          <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                            Sin retirada activa — apto para competición
                          </p>
                        )}
                        <div className="flex items-center gap-4 text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                          <span>
                            <span className="text-foreground">{healthSummary.activeTreatments}</span> activos
                          </span>
                          <span>
                            <span className="text-foreground">{healthSummary.totalTreatments}</span> del historial
                          </span>
                        </div>
                        {healthSummary.recentIncidents.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/70">
                              Últimos episodios
                            </p>
                            {healthSummary.recentIncidents.slice(0, 3).map((inc) => (
                              <div
                                key={inc.id}
                                className="px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10 text-[10px] font-bold flex justify-between items-center gap-2"
                              >
                                <span className="truncate">{inc.summary}</span>
                                <span className="text-muted-foreground shrink-0">
                                  {new Date(inc.createdAt).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {healthSummary.upcomingAppointments.length > 0 && (
                          <div className="space-y-1.5">
                            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/70">
                              Próximas citas preventivas
                            </p>
                            {healthSummary.upcomingAppointments.slice(0, 3).map((appt) => (
                              <div
                                key={`${appt.protocolId}-${appt.date}`}
                                className="px-2.5 py-1.5 rounded-lg bg-orange-500/5 border border-orange-500/10 text-[10px] font-bold flex justify-between items-center gap-2"
                              >
                                <span className="truncate">{appt.name}</span>
                                <span className="text-orange-600 dark:text-orange-400 shrink-0">
                                  {new Date(appt.date).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                    {/* v4.4.0: pedigree visual (5 generaciones desde V5
                        Fase B, con navegación a cada ancestro). Fallback:
                        la tarjeta clásica de linaje si el endpoint no
                        está disponible aún (BD pre-migración) */}
                    {pedigree ? (
                      <PedigreeTree tree={pedigree} />
                    ) : (pigeon.fatherName || pigeon.motherName || pigeon.father || pigeon.mother) && (
                      <div className="glass-card p-5 rounded-2xl space-y-4">
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                            <Activity className="size-3" /> Genealogía (Linaje)
                         </p>
                         <div className="grid grid-cols-2 gap-4">
                            <div className="p-3 rounded-xl bg-blue-500/5 border border-blue-500/10">
                               <p className="text-[8px] font-black uppercase text-blue-500 mb-1">♂ Padre</p>
                               <p className="text-xs font-bold truncate">{pigeon.father?.name || pigeon.fatherName || 'Desconocido'}</p>
                            </div>
                            <div className="p-3 rounded-xl bg-pink-500/5 border border-pink-500/10">
                               <p className="text-[8px] font-black uppercase text-pink-500 mb-1">♀ Madre</p>
                               <p className="text-xs font-bold truncate">{pigeon.mother?.name || pigeon.motherName || 'Desconocida'}</p>
                            </div>
                         </div>
                      </div>
                    )}
                    {pigeon.children && pigeon.sons && (pigeon.children.length > 0 || pigeon.sons.length > 0) && (
                      <div className="glass-card p-5 rounded-2xl space-y-4">
                         <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2">
                            <Activity className="size-3" /> Árbol Genealógico (Descendencia)
                         </p>
                         <div className="grid grid-cols-1 gap-2">
                            {[...(pigeon.children || []), ...(pigeon.sons || [])].map(desc => (
                               <div key={desc.id} className="p-3 rounded-xl bg-white/5 border border-white/10 flex justify-between items-center cursor-pointer hover:bg-white/10 transition-colors" onClick={() => {
                                 // Navegar al perfil del descendiente
                                 useAppStore.getState().setSelectedPigeonId(desc.id);
                               }}>
                                  <div>
                                     <p className="text-xs font-bold">{desc.name}</p>
                                     <p className="text-[9px] font-black uppercase text-muted-foreground">{desc.color} · {getSexLabel(desc.sex)}</p>
                                  </div>
                                  <ChevronRight className="size-4 text-muted-foreground" />
                               </div>
                            ))}
                         </div>
                      </div>
                    )}
                    {/* v4.4.0: galería de fotos del ejemplar (la foto
                        principal sigue siendo el avatar del perfil) */}
                    <PigeonGallery pigeonId={pigeon.id} isActive={isActive} />
                    {isActive && (
                      <Button className="w-full h-14 rounded-2xl bg-primary text-white shadow-xl shadow-primary/20 font-black uppercase tracking-widest text-[10px]" onClick={() => setIsEditing(true)}>
                         <Edit3 className="size-4 mr-2" /> Editar Perfil
                      </Button>
                    )}
                 </motion.div>
               ) : (
                 <motion.div key="edit" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="space-y-6">
                    {/* Hero Edit Photo */}
                    <div className="flex flex-col items-center">
                       <div className="relative group size-32">
                          <div className={`size-full rounded-3xl overflow-hidden border-2 border-dashed ${previewPhotoUrl ? 'border-primary/50' : 'border-muted-foreground/30'} flex items-center justify-center bg-muted/30`}>
                             {previewPhotoUrl ? (
                               <SafeImage src={optimizedImageUrl(previewPhotoUrl, 400)} className="size-full object-cover" alt="Preview" />
                             ) : (
                               <Camera className="size-8 text-muted-foreground/30" />
                             )}
                          </div>
                          <motion.button 
                            whileTap={{ scale: 0.9 }}
                            onClick={() => photoInputRef.current?.click()}
                            className="absolute -bottom-2 -right-2 size-10 rounded-xl bg-primary text-white shadow-lg flex items-center justify-center border-2 border-background"
                          >
                             {isUploadingPhoto ? <Loader2 className="size-5 animate-spin" /> : <Camera className="size-5" />}
                          </motion.button>
                          {previewPhotoUrl && (
                             <button onClick={() => { setEditPhotoUrl(null); setPreviewPhotoUrl(null); }} className="absolute -top-2 -right-2 size-6 rounded-full bg-destructive text-white shadow-md flex items-center justify-center">
                                <X className="size-3" />
                             </button>
                          )}
                       </div>
                       <input type="file" ref={photoInputRef} className="hidden" accept="image/*" onChange={handleFileChange} />
                    </div>

                    <div className="space-y-4">
                       <div className="grid gap-4">
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Identidad (Nombre)</Label>
                             <Input className="h-12 rounded-2xl glass-card border-none" value={editName} onChange={e => setEditName(e.target.value)} />
                          </div>
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">No. de Anilla (opcional)</Label>
                             <Input className="h-12 rounded-2xl glass-card border-none font-bold tracking-wide" maxLength={40} value={editRingNumber} onChange={e => setEditRingNumber(e.target.value)} placeholder="Ej: CU-2026-0345" />
                          </div>
                          {/* V5 Fase H (P7-4): chip/RFID editable (telemetría) */}
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Chip / RFID (opcional)</Label>
                             <Input className="h-12 rounded-2xl glass-card border-none font-bold tracking-wide" maxLength={64} value={editChipCode} onChange={e => setEditChipCode(e.target.value)} placeholder="Ej: 985100012345678" />
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                             <div className="space-y-1.5">
                                <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Color Plumaje</Label>
                                <Input disabled={!canEditColor} className="h-12 rounded-2xl glass-card border-none" value={editColor} onChange={e => setEditColor(e.target.value)} />
                             </div>
                             <div className="space-y-1.5">
                                <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Raza</Label>
                                <Input className="h-12 rounded-2xl glass-card border-none" value={editBreed} onChange={e => setEditBreed(e.target.value)} />
                             </div>
                          </div>
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Sexo Operativo</Label>
                             <div className="grid grid-cols-3 gap-2">
                                {SEX_OPTIONS.map(opt => (
                                  <button
                                    key={opt.value}
                                    disabled={!canEditSex}
                                    onClick={() => setEditSex(opt.value)}
                                    className={`h-11 rounded-xl text-[10px] font-black uppercase tracking-widest border border-transparent transition-all ${
                                      editSex === opt.value ? 'bg-primary text-white' : 'glass-card text-muted-foreground'
                                    } ${!canEditSex ? 'opacity-30' : ''}`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                             </div>
                          </div>
                          {/* v4.3.1 (auditoría): selector de Rol visible cuando
                              canEditRole — editRole ya se enviaba en saveEdits
                              pero no había forma de cambiarlo (BASE_ROLES,
                              showRoleDropdown y canEditRole quedaban sin uso) */}
                          {canEditRole && (
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Rol Operativo</Label>
                             <div className="grid grid-cols-3 gap-2">
                                {BASE_ROLES.map(role => (
                                  <button
                                    key={role.value}
                                    disabled={!canEditRole}
                                    onClick={() => setEditRole(role.value)}
                                    className={`h-11 rounded-xl text-[10px] font-black uppercase tracking-widest border border-transparent transition-all ${
                                      editRole === role.value ? 'bg-primary text-white' : 'glass-card text-muted-foreground'
                                    } ${!canEditRole ? 'opacity-30' : ''}`}
                                  >
                                    {ROLE_LABELS[role.value] || role.value}
                                  </button>
                                ))}
                             </div>
                          </div>
                          )}
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Nacimiento</Label>
                             <Input type="date" className="h-12 rounded-2xl glass-card border-none" value={editBirthDate} onChange={e => setEditBirthDate(e.target.value)} />
                          </div>
                          {/* v4.3.17: genealogía editable — vincular o desvincular
                              padre y madre desde el perfil (mismo patrón de
                              SelectionDrawer que el alta de ejemplares) */}
                          <div className="grid grid-cols-1 gap-4">
                             <div className="space-y-1.5">
                                <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Ascendencia Paterna (♂ Padre)</Label>
                                <div className="flex gap-2">
                                   <button onClick={() => setShowFatherDropdown(true)} className="flex-1 min-w-0 h-12 rounded-2xl glass-card border-none flex items-center justify-between px-4 text-[11px] font-bold uppercase truncate italic">
                                      <span className={editFatherId ? 'text-foreground' : 'text-muted-foreground opacity-40'}>
                                         {editFatherId
                                           ? existingPigeons.find(p => p.id === editFatherId)?.name || pigeon.father?.name || 'Padre'
                                           : 'Vincular Padre...'}
                                      </span>
                                      <ChevronRight className="size-4 opacity-20 shrink-0 ml-2" />
                                   </button>
                                   {editFatherId && (
                                      <button onClick={() => setEditFatherId('')} title="Desvincular padre" aria-label="Desvincular padre" className="size-12 shrink-0 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
                                         <X className="size-4" />
                                      </button>
                                   )}
                                </div>
                             </div>
                             <div className="space-y-1.5">
                                <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Ascendencia Materna (♀ Madre)</Label>
                                <div className="flex gap-2">
                                   <button onClick={() => setShowMotherDropdown(true)} className="flex-1 min-w-0 h-12 rounded-2xl glass-card border-none flex items-center justify-between px-4 text-[11px] font-bold uppercase truncate italic">
                                      <span className={editMotherId ? 'text-foreground' : 'text-muted-foreground opacity-40'}>
                                         {editMotherId
                                           ? existingPigeons.find(p => p.id === editMotherId)?.name || pigeon.mother?.name || 'Madre'
                                           : 'Vincular Madre...'}
                                      </span>
                                      <ChevronRight className="size-4 opacity-20 shrink-0 ml-2" />
                                   </button>
                                   {editMotherId && (
                                      <button onClick={() => setEditMotherId('')} title="Desvincular madre" aria-label="Desvincular madre" className="size-12 shrink-0 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center">
                                         <X className="size-4" />
                                      </button>
                                   )}
                                </div>
                             </div>
                          </div>
                          <div className="space-y-1.5">
                             <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Observaciones</Label>
                             <Textarea className="rounded-2xl glass-card border-none min-h-[100px]" value={editObservations} onChange={e => setEditObservations(e.target.value)} />
                          </div>
                          {/* V5 Fase B (P1): fenotipo + linaje — rasgos del
                              programa de cría. Texto libre (≤ 120): el
                              criador colombófilo usa vocablos propios y el
                              catálogo no debe congelarlos (mismo criterio
                              del plan V5 §5 para fenotipo). */}
                          <div className="grid grid-cols-1 gap-4">
                             <div className="space-y-1.5">
                                <Label className="text-[9px] font-black uppercase tracking-widest ml-1 flex items-center gap-1.5">
                                   <Dna className="size-2.5 text-pink-500" /> Linaje de cría
                                </Label>
                                <Input
                                  className="h-12 rounded-2xl glass-card border-none"
                                  value={editLineageName}
                                  maxLength={120}
                                  placeholder="p. ej. Van Dijk, línea campeón 2019…"
                                  onChange={(e) => setEditLineageName(e.target.value)}
                                />
                             </div>
                             <div className="grid grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Color de ojo</Label>
                                   <Input
                                     className="h-12 rounded-2xl glass-card border-none"
                                     value={editEyeColor}
                                     maxLength={120}
                                     placeholder="p. ej. naranja intenso"
                                     onChange={(e) => setEditEyeColor(e.target.value)}
                                   />
                                </div>
                                <div className="space-y-1.5">
                                   <Label className="text-[9px] font-black uppercase tracking-widest ml-1">Patrón de plumaje</Label>
                                   <Input
                                     className="h-12 rounded-2xl glass-card border-none"
                                     value={editFeatherPattern}
                                     maxLength={120}
                                     placeholder="p. ej. barrado fino"
                                     onChange={(e) => setEditFeatherPattern(e.target.value)}
                                   />
                                </div>
                             </div>
                          </div>
                       </div>

                       <div className="flex gap-3 pt-4">
                          <Button variant="outline" className="flex-1 h-12 rounded-2xl text-[10px] font-black uppercase" onClick={() => setIsEditing(false)}>Cancelar</Button>
                          <Button className="flex-1 h-12 rounded-2xl bg-gradient-to-r from-primary to-secondary text-white font-black uppercase shadow-xl shadow-primary/20" onClick={saveEdits} disabled={isSaving}>
                             {isSaving ? <Loader2 className="size-4 animate-spin mr-2" /> : <Save className="size-4 mr-2" />}
                             Guardar
                          </Button>
                       </div>
                    </div>
                 </motion.div>
               )}
             </AnimatePresence>
          </TabsContent>

          <TabsContent value="breeding" className="mt-0">
             <div className="space-y-3">
                {/* v4.4.0: estadísticas reproductivas del ejemplar
                    (cálculo local con los cruces ya cargados) */}
                {breedings.length > 0 && <BreedingStats breedings={breedings} />}
                {breedings.length === 0 ? <EmptyTab text="Sin cruces registrados" icon={Heart} /> : breedings.map((b, i) => (
                  <div key={b.id} className="glass-card p-4 rounded-2xl border-l-[3px] border-l-pink-500">
                     <div className="flex justify-between items-start mb-3">
                        <span className="text-[10px] font-black uppercase text-pink-500 shadow-glow shadow-pink-500/20">{b.state}</span>
                        <span className="text-[8px] font-bold text-muted-foreground uppercase">{new Date(b.createdAt).toLocaleDateString()}</span>
                     </div>
                     <div className="flex items-center gap-3">
                        <div className="size-8 rounded-full bg-pink-500/10 flex items-center justify-center text-pink-500 text-[10px] font-black">X</div>
                        <div className="min-w-0">
                           <p className="text-xs font-black truncate">{b.male?.name} × {b.female?.name}</p>
                           <p className="text-[9px] font-bold text-muted-foreground uppercase">Resultado: {b.chickCount} pichones</p>
                        </div>
                     </div>
                  </div>
                ))}
             </div>
          </TabsContent>

          <TabsContent value="treatments" className="mt-0">
             <div className="space-y-3">
                {treatments.length === 0 ? <EmptyTab text="Sin historial médico" icon={Pill} /> : treatments.map((t, i) => (
                  <div key={t.id} className="glass-card p-4 rounded-2xl border-l-[3px] border-l-orange-500">
                     <div className="flex justify-between items-start mb-2">
                        <span className="text-[10px] font-black uppercase text-orange-500">{t.disease}</span>
                        <span className="text-[8px] font-bold text-muted-foreground uppercase">{new Date(t.startDate).toLocaleDateString()}</span>
                     </div>
                     <div className="flex items-center gap-3">
                        <div className="size-8 rounded-xl bg-orange-500/10 flex items-center justify-center text-orange-500"><Pill size={14} /></div>
                        <div className="min-w-0">
                           <p className="text-xs font-black truncate">{t.medication}</p>
                           <p className="text-[9px] font-bold text-muted-foreground uppercase">{t.dosage} / {t.duration} días</p>
                        </div>
                     </div>
                  </div>
                ))}
             </div>
          </TabsContent>

          <TabsContent value="captures" className="mt-0">
             <div className="space-y-3">
                {captures.length === 0 ? <EmptyTab text="Sin conquistas" icon={Target} /> : captures.map((c, i) => (
                  <div key={c.id} className="glass-card p-4 rounded-2xl border-l-[3px] border-l-cyan-500">
                     <div className="flex justify-between items-start mb-2">
                        <span className="text-[10px] font-black uppercase text-cyan-500">Captura Realizada</span>
                        <span className="text-[8px] font-bold text-muted-foreground uppercase">{new Date(c.captureDate).toLocaleDateString()}</span>
                     </div>
                     <div className="flex items-center gap-3">
                        <div className="size-8 rounded-xl bg-cyan-500/10 flex items-center justify-center text-cyan-500"><Target size={14} /></div>
                        <div className="min-w-0">
                           <p className="text-xs font-black truncate">{c.capturedName}</p>
                           <p className="text-[9px] font-bold text-muted-foreground uppercase">{c.capturedColor} / {c.ringNumber || 'Sin anilla'}</p>
                        </div>
                     </div>
                  </div>
                ))}
             </div>
          </TabsContent>

           <TabsContent value="history" className="mt-0">
             <div className="space-y-2">
                {history.map((entry, i) => (
                  <div key={entry.id} className="glass-card p-4 rounded-2xl flex items-center gap-4">
                     <div className="size-8 rounded-xl bg-muted/30 flex items-center justify-center shrink-0">
                        <Clock className="size-4 text-muted-foreground" />
                     </div>
                     <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold text-foreground/90 leading-snug">{entry.summary}</p>
                        <p className="text-[8px] font-black uppercase text-muted-foreground tracking-widest mt-1 opacity-50">{new Date(entry.createdAt).toLocaleDateString()} · {entry.module}</p>
                     </div>
                  </div>
                ))}
             </div>
          </TabsContent>
        </Tabs>

        {/* Management Zone - Fixed at the end of content (not floating) */}
        <div className="mt-8 mb-10">
           <div className="glass-card p-4 rounded-[2rem] flex flex-col gap-3 border border-white/5 bg-background/20">
              {isActive ? (
                <Button variant="destructive" className="w-full h-14 rounded-2xl text-[10px] font-black uppercase tracking-widest bg-red-500/10 border-none text-red-500 shadow-none" onClick={() => setShowBajaDialog(true)}>
                  <Skull className="size-4 mr-2" />
                  Registrar Baja de Ejemplar
                </Button>
              ) : pigeon.bajaType === 'LOSS' ? (
                <Button className="w-full h-14 rounded-2xl text-[10px] font-black uppercase tracking-widest bg-success text-white" onClick={async () => {
            try {
              setIsRecovering(true);
              const res = await apiFetch(`/api/pigeons/${pigeon.id}/recover`, { method: 'POST' });
              if (res.ok) {
                toast.success('Paloma recuperada — vuelve a estar activa');
                await loadPigeonData();
              } else {
                const d = await res.json().catch(() => ({}));
                toast.error(d.error || 'No se pudo recuperar la paloma');
              }
            } catch {
              toast.error('Error de red al recuperar');
            } finally {
              setIsRecovering(false);
            }
          }}>
                   <RotateCcw className="size-4 mr-2" /> Recuperar Paloma
                </Button>
              ) : (
                <div className="w-full text-center py-4 bg-muted/10 rounded-2xl">
                   <p className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">Ejemplar en Archivo Histórico</p>
                </div>
              )}
           </div>
        </div>
      </div>

      {/* v4.3.17: drawers de vinculación de padres — se excluye la propia
          paloma (el PUT rechaza ser su propio padre/madre) y el otro
          progenitor seleccionado (el PUT rechaza padre = madre) */}
      <SelectionDrawer
          open={showMotherDropdown}
          onOpenChange={setShowMotherDropdown}
          title="Vincular Madre"
          showSearch
          emptyMessage="No hay hembras activas en el palomar"
          options={existingPigeons
            .filter(p => p.sex === 'FEMALE' && p.id !== pigeon.id && p.id !== editFatherId)
            .map(p => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={editMotherId}
          onSelect={setEditMotherId}
      />
      <SelectionDrawer
          open={showFatherDropdown}
          onOpenChange={setShowFatherDropdown}
          title="Vincular Padre"
          showSearch
          emptyMessage="No hay machos activos en el palomar"
          options={existingPigeons
            .filter(p => p.sex === 'MALE' && p.id !== pigeon.id && p.id !== editMotherId)
            .map(p => ({ value: p.id, label: `${p.name} (${p.color})` }))}
          selectedValue={editFatherId}
          onSelect={setEditFatherId}
      />

      {/* v4.3.18: hoja de exportación PDF + compartir (WhatsApp/Telegram)
          v4.4.0: con el pedigree (abuelos en el PDF) y el enlace público
          V5 Fase B: con el pedigrí de 5 generaciones y el COI */}
      <ProfileShareSheet
          open={showShareSheet}
          onOpenChange={setShowShareSheet}
          pigeon={{ ...pigeon, pedigree, coi: coiData ? { coi: coiData.coi } : undefined }}
          lists={{ breedings, treatments, captures }}
      />

      {/* Dialogo Baja */}
      <AnimatePresence>
        {showBajaDialog && (
          <div className="fixed inset-0 z-[60] bg-black/60 flex items-end justify-center" onClick={() => setShowBajaDialog(false)}>
             <motion.div 
               initial={{ y: 500 }} 
               animate={{ y: 0 }} 
               exit={{ y: 500 }} 
               className="w-full max-w-md bg-background rounded-t-[40px] p-8 space-y-6"
               onClick={e => e.stopPropagation()}
             >
                <div className="flex flex-col items-center text-center space-y-2">
                   <div className="size-16 rounded-full bg-red-500/10 flex items-center justify-center text-red-500 mb-2">
                      <ShieldAlert className="size-8" />
                   </div>
                   <h3 className="text-xl font-black uppercase tracking-tight">Motivo de la Baja</h3>
                   <p className="text-xs text-muted-foreground">Esta acción afectará los registros históricos del palomar.</p>
                </div>

                <div className="grid grid-cols-3 gap-2">
                   {['DEATH', 'LOSS', 'SALE'].map(type => (
                     <button key={type} onClick={() => setBajaType(type)} className={`flex flex-col items-center justify-center p-4 rounded-3xl border-2 transition-all ${
                       bajaType === type ? 'border-red-500 bg-red-500/5' : 'border-muted/20 glass-card'
                     }`}>
                        <span className="text-[10px] font-black uppercase tracking-widest">{type === 'DEATH' ? 'Muerte' : type === 'LOSS' ? 'Pérdida' : 'Venta'}</span>
                     </button>
                   ))}
                </div>

                <Textarea 
                  placeholder="Observaciones adicionales sobre la baja..." 
                  className="rounded-2xl glass-card border-none min-h-[100px]" 
                  value={bajaReason} 
                  onChange={e => setBajaReason(e.target.value)} 
                />

                <div className="flex gap-3">
                   <Button variant="outline" className="flex-1 h-14 rounded-2xl text-[10px] font-black uppercase" onClick={() => setShowBajaDialog(false)}>Cancelar</Button>
                   <Button variant="destructive" className="flex-1 h-14 rounded-2xl text-[10px] font-black uppercase" onClick={handleBaja} disabled={isProcessingBaja}>
                      {isProcessingBaja ? <Loader2 className="size-4 animate-spin" /> : 'Confirmar Baja'}
                   </Button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between py-1 border-b border-white/[0.03]">
      <span className="text-[9px] font-black text-muted-foreground uppercase tracking-widest">{label}</span>
      <span className="text-xs font-black text-foreground/90 uppercase">{value}</span>
    </div>
  );
}

function EmptyTab({ text, icon: Icon }: any) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center opacity-40">
       <Icon className="size-12 mb-3" strokeWidth={1} />
       <p className="text-[10px] font-black uppercase tracking-widest">{text}</p>
    </div>
  );
}

// ============================================
// v4.4.0: estadísticas reproductivas del ejemplar
// KPIs derivados de los cruces ya cargados en la pestaña Cría:
// camadas totales, pichones producidos, promedio por camada COMPLETADA
// y tasa de éxito (completadas vs fallidas — las activas no cuentan
// en el denominador porque aún no tienen veredicto).
// ============================================
function BreedingStats({ breedings }: { breedings: any[] }) {
  const total = breedings.length;
  const completed = breedings.filter((b) => b.state === 'COMPLETED').length;
  const failed = breedings.filter((b) => b.state === 'FAILED').length;
  const chicks = breedings.reduce((acc, b) => acc + (b.chickCount ?? 0), 0);
  const avg = completed > 0 ? (chicks / completed).toFixed(1) : '—';
  const successRate =
    completed + failed > 0 ? `${Math.round((completed / (completed + failed)) * 100)}%` : '—';

  const stats = [
    { value: String(total), label: 'Cruces' },
    { value: String(chicks), label: 'Pichones' },
    { value: avg, label: 'Prom./camada' },
    { value: successRate, label: 'Éxito' },
  ];

  return (
    <div className="grid grid-cols-4 gap-2">
      {stats.map((s) => (
        <div key={s.label} className="glass-card p-2.5 rounded-2xl text-center space-y-0.5">
          <p className="text-[15px] font-black leading-none text-primary">{s.value}</p>
          <p className="text-[7px] font-black uppercase tracking-widest text-muted-foreground">{s.label}</p>
        </div>
      ))}
    </div>
  );
}
