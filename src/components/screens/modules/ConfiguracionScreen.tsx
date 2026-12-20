// ============================================
// CONFIGURACIÓN "STATIFY ALPHA" - PalomaGest
// Centro de control premium para tu palomar.
// --------------------------------------------
// Reestructuración (sesión 23, petición del usuario):
//  - Tabs compactos (pill nav) en web; el grid 2×2 grande
//    queda solo en móvil.
//  - Botones de tarjetas gigantes (h-32) → botones normales.
//  - "Restaurar" FUNCIONA: file picker + confirmación +
//    POST /api/settings/import (antes era decorativo).
//  - Badge de versión dinámico (v{APP_VERSION}) — antes decía
//    "v2.1 Prime" fijo con la app en 4.3.0.
//  - Changelog desde src/lib/version.ts (fuente única) en
//    acordeón colapsable — antes era una copia local desfasada.
//  - Inputs/botones compactos en web (h-11) manteniendo h-12+
//    en móvil para la hit-area.
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Settings,
  User,
  Palette,
  List,
  Download,
  Upload,
  ChevronRight,
  ChevronDown,
  Moon,
  Sun,
  Trash2,
  Plus,
  X,
  Sparkles,
  CloudUpload,
  CloudDownload,
  Database,
  Building2,
  MapPin,
  Monitor,
  RefreshCw,
  Loader2,
  Camera,
  Feather,
  CloudSun,
  Package,
  ShieldAlert,
  ShieldCheck,
  History,
  Send,
  MessageCircleHeart,
  Save,
  BookOpen,
  LogOut,
  BellRing,
  // V5 Fase A (P8-2): icono del selector de idioma
  Languages as LanguagesIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useTheme } from 'next-themes';
import { APP_VERSION, CHANGELOG } from '@/lib/version';
import { haptic } from '@/lib/haptics';
import { useAppStore } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
import { toast } from 'sonner';
import { useOfflineSync } from '@/lib/offline-queue';
import { SyncDeadLetterSection } from '@/components/sync/SyncDeadLetterSection';
// V5 Fase A (P8-1/P8-2): idioma ES/EN con selección manual + equipo
// del palomar (cuidadores invitados por código) — dos tarjetas nuevas
// en la pestaña Sistema y pestañas bilingües vía diccionario.
import { useI18n } from '@/lib/i18n-store';
import { LOCALES } from '@/lib/i18n';
import { LoftTeamSection } from '@/components/settings/LoftTeamSection';
// V5 Fase H (P7-1/P7-3): tokens de la API v1 y exportación CSV —
// secciones del tab Sistema con sus claves bilingües del diccionario.
import { ApiTokensSection } from '@/components/settings/ApiTokensSection';
import { CsvExportSection } from '@/components/settings/CsvExportSection';
import { apiFetch } from '@/lib/api';
import { prepareImageForUpload } from '@/lib/image-resize';
// Guía de la app (2026-11-22): manual completo embebido — se carga
// bajo demanda porque trae ~10 capturas de pantalla.
import dynamic from 'next/dynamic';
const GuiaAyudaScreen = dynamic(() => import('./GuiaAyudaScreen').then(m => m.GuiaAyudaScreen), {
  ssr: false,
  loading: () => (
    <div className="glass-card p-8 rounded-3xl flex items-center justify-center">
      <Loader2 className="size-6 animate-spin text-primary" />
    </div>
  ),
});
import { detectPlatform } from '@/lib/platform';
import { optimizedImageUrl } from '@/lib/image-url';
import { getProfileMirror, syncMutate } from '@/lib/sync/engine';
import { getCatalogValues, catalogCreate, catalogDelete, type CatalogListType } from '@/lib/sync/catalog';
// v4.3.1 (auditoría): wipe del espejo local al resetear (getLocalDb)
import { getLocalDb } from '@/lib/sync/local-db';
import { SafeImage } from '@/components/ui/SafeImage';

// ============================================
// Config de listas configurables (v4.0.0)
// Iconos Lucide reales (los emojis 🎨 no renderizaban en algunos
// WebViews) y color de acento POR LISTA, aplicado a chip, borde
// y botón para que cada lista se distinga a simple vista.
// ============================================
const CONFIG_LIST_TYPES = [
  { key: 'colors', label: 'Colores', icon: Palette, color: 'oklch(0.72 0.20 350)', bg: 'bg-pink-500/10' },
  { key: 'breeds', label: 'Razas', icon: Feather, color: 'oklch(0.70 0.15 240)', bg: 'bg-blue-500/10' },
  { key: 'weather', label: 'Clima', icon: CloudSun, color: 'oklch(0.80 0.16 85)', bg: 'bg-amber-500/10' },
  { key: 'categories', label: 'Categorías', icon: Package, color: 'oklch(0.70 0.17 160)', bg: 'bg-emerald-500/10' },
];

type SettingsTab = 'profile' | 'lists' | 'appearance' | 'system' | 'help';

// ============================================
// Soporte y Sugerencias (2026-11-21)
// Canal de feedback vía bot de Telegram: POST /api/feedback
// reenvía al chat del admin. Los límites aquí son UX (el server
// valida de nuevo con los mismos números).
// ============================================
type FeedbackCategory = 'sugerencia' | 'bug' | 'otro';

const FEEDBACK_CATEGORIES: Array<{ id: FeedbackCategory; label: string; emoji: string }> = [
  { id: 'sugerencia', label: 'Idea', emoji: '💡' },
  { id: 'bug', label: 'Error', emoji: '🐞' },
  { id: 'otro', label: 'Otro', emoji: '💬' },
];

const FEEDBACK_PLACEHOLDERS: Record<FeedbackCategory, string> = {
  sugerencia: '¿Qué te gustaría ver en PalomaGest? Cuéntanos tu idea…',
  bug: '¿Qué pasó y qué esperabas que ocurriera? Incluye la pantalla si puedes…',
  otro: 'Escríbenos lo que quieras contarnos…',
};

const FEEDBACK_MIN_LEN = 10;
const FEEDBACK_MAX_LEN = 2000;

const TABS: Array<{ id: SettingsTab; label: string; icon: React.ElementType; color: string; bg: string }> = [
  // V5 Fase A (P8-2): label pasa a ser clave i18n (tab.*) — se resuelve
  // con t() al renderizar para cambiar de idioma en caliente.
  { id: 'help', label: 'tab.help', icon: BookOpen, color: 'text-primary', bg: 'bg-primary/10' },
  { id: 'profile', label: 'tab.profile', icon: User, color: 'text-blue-500', bg: 'bg-blue-500/10' },
  { id: 'lists', label: 'tab.lists', icon: List, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
  { id: 'appearance', label: 'tab.appearance', icon: Palette, color: 'text-pink-500', bg: 'bg-pink-500/10' },
  { id: 'system', label: 'tab.system', icon: Database, color: 'text-amber-500', bg: 'bg-amber-500/10' },
];

// ============================================
// Componente Principal
// ============================================
export function ConfiguracionScreen() {
  const { theme, setTheme } = useTheme();
  const { setTipsCompleted, setUserData, userData, setRegistered, setLicenseStatus, navigate } = useAppStore();
  const { user } = useAuth();
  // V5 Fase A (P8-2): idioma activo para pestañas y tarjetas nuevas
  const { t, locale, setLocale } = useI18n();

  // ============================================
  // Verificación de admin via backend (segura)
  // El ID del admin está en la variable de entorno ADMIN_TELEGRAM_ID
  // de Vercel y nunca se expone al cliente.
  // 2026-11-23 (panel admin v2): mini-resumen global que se muestra
  // en la tarjeta "Administración" del tab Sistema — el dueño ve sus
  // números clave SIN entrar al panel completo.
  // ============================================
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminTeaser, setAdminTeaser] = useState<{ users: number; pigeons: number; pendingLicenses: number; dbOk: boolean } | null>(null);

  useEffect(() => {
    async function checkAdmin() {
      try {
        const res = await apiFetch('/api/auth/admin-check');
        if (res.ok) {
          const data = await res.json();
          const admin = data.isAdmin === true;
          setIsAdmin(admin);
          // Solo el dueño paga el segundo fetch del teaser
          if (admin) {
            try {
              const s = await apiFetch('/api/admin/stats');
              if (s.ok) {
                const d = await s.json();
                setAdminTeaser({
                  users: d.stats?.totalUsers ?? 0,
                  pigeons: d.stats?.totalPigeons ?? 0,
                  pendingLicenses: d.stats?.pendingLicenseRequests ?? 0,
                  dbOk: d.stats?.dbOk !== false,
                });
              }
            } catch { /* teaser opcional */ }
          }
        }
      } catch (err) {
        console.error('Error verificando admin:', err);
        setIsAdmin(false);
      }
    }
    checkAdmin();
  }, []);

  // Perfil
  const [loftName, setLoftName] = useState('');
  const [username, setUsername] = useState('');
  const [location, setLocation] = useState('');
  const [saving, setSaving] = useState(false);

  // Logo del palomar (v4.0.0): elegido por el usuario aquí también
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);

  const handleLogoChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    setLogoPreview(URL.createObjectURL(file));
    setUploadingLogo(true);
    try {
      // Fase 3 (PG-23): procesar la imagen ANTES de subir (reduce fotos de
      // cámara en el cliente; ante cualquier fallo, original intacto)
      const prepared = await prepareImageForUpload(file);
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('read-error'));
        reader.readAsDataURL(prepared.blob);
      });
      const res = await apiFetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64, filename: `loft-${Date.now()}` }),
      });
      if (res.ok) {
        const data = await res.json();
        setLogoUrl(data.url);
        // v4.3.3 (P2-15 del informe): persistir el perfil EN LA MISMA
        // acción — antes el logo se subía y la UI lo mostraba con
        // "actualizado", pero el cambio solo vivía en Cloudinary hasta
        // pulsar Guardar (si el usuario no lo hacía, al recargar
        // reaparecía el logo viejo).
        const persist = await syncMutate('profile', 'update', {
          id: 'me',
          data: { loftName, username, location, loftPhoto: data.url },
        });
        if (persist.ok) {
          setUserData({ loftPhoto: data.url });
          toast.success(persist.queued
            ? 'Logo subido — el perfil se guardará al reconectar'
            : 'Logo del palomar actualizado');
        } else {
          setLogoPreview(null);
          toast.error(persist.error || 'El logo se subió pero no se pudo guardar el perfil');
        }
      } else {
        setLogoPreview(null);
        toast.error('Error al subir el logo');
      }
    } catch {
      setLogoPreview(null);
      toast.error('Error al subir el logo');
    } finally {
      setUploadingLogo(false);
    }
  };

  // Listas
  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [newItemTexts, setNewItemTexts] = useState<Record<string, string>>({});
  const [loadingLists, setLoadingLists] = useState<Record<string, boolean>>({});

  // Nav interna
  const [activeTab, setActiveTab] = useState<SettingsTab>('profile');

  // Diálogos
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');
  // v4.9.0 (PG-25, auditoría 2026-11-28): step-up del borrado total —
  // código de un solo uso además del confirm textual "RESET".
  const [resetStepUp, setResetStepUp] = useState<{ code: string; input: string; error: string } | null>(null);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importFileName, setImportFileName] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false); // feedback del botón exportar
  // Step-up del export (v4.3.14, P1-07 3ª verificación): diálogo con el
  // código de un solo uso que el servidor devuelve y el usuario
  // re-introduce antes de que se genere el respaldo.
  const [stepUp, setStepUp] = useState<{ code: string; input: string; error: string } | null>(null);
  // Sesiones / Notificaciones (2026-11-22, auditoría Configuración)
  const [revoking, setRevoking] = useState(false);
  const [testingNotif, setTestingNotif] = useState(false);
  const importFileRef = useRef<File | null>(null);

  // Soporte y Sugerencias (2026-11-21): estado del formulario de
  // feedback → POST /api/feedback → Telegram del admin
  const [feedbackCategory, setFeedbackCategory] = useState<FeedbackCategory>('sugerencia');
  const [feedbackMessage, setFeedbackMessage] = useState('');
  const [sendingFeedback, setSendingFeedback] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const handleSendFeedback = async () => {
    const text = feedbackMessage.trim();
    if (text.length < FEEDBACK_MIN_LEN) {
      setFeedbackError(`Cuéntanos un poco más (mínimo ${FEEDBACK_MIN_LEN} caracteres).`);
      return;
    }
    setSendingFeedback(true);
    setFeedbackError(null);
    setFeedbackSent(false);
    try {
      const res = await apiFetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: feedbackCategory, message: text }),
      });
      if (res.ok) {
        setFeedbackSent(true);
        setFeedbackMessage('');
        // El mensaje de éxito se auto-oculta a los 6 s (queda limpio
        // sin que el usuario tenga que descartarlo)
        setTimeout(() => setFeedbackSent(false), 6000);
      } else {
        const data = await res.json().catch(() => ({}));
        // 429 con Retry-After: el server ya trae el mensaje humano
        setFeedbackError(data.error || 'No se pudo enviar el mensaje. Inténtalo de nuevo.');
      }
    } catch {
      setFeedbackError('Sin conexión — revisa tu red e inténtalo de nuevo.');
    } finally {
      setSendingFeedback(false);
    }
  };

  // Sincronización offline (v3.8.0): estado y disparo manual
  const { online, pendingCount, syncing, lastSyncAt } = useOfflineSync();
  const [syncNow, setSyncNow] = useState(false);
  const handleSyncNow = () => {
    setSyncNow(true);
    window.dispatchEvent(new CustomEvent('palomagest-sync-now'));
    // Liberar el botón: el estado real de syncing llega vía useOfflineSync;
    // timeout de respaldo por si el ciclo es cortísimo
    setTimeout(() => setSyncNow(false), 3000);
  };
  const formatLastSync = () => {
    if (!lastSyncAt) return 'Nunca';
    const d = new Date(lastSyncAt);
    return d.toLocaleString('es', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  // Comprobación manual de actualizaciones
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const handleCheckUpdate = () => {
    setCheckingUpdate(true);
    // Seguridad: si el evento no responde en 15s, liberar el botón
    const timeout = setTimeout(() => setCheckingUpdate(false), 15000);
    window.dispatchEvent(
      new CustomEvent('palomagest-check-update', {
        detail: {
          onComplete: (result: { update: boolean; version: string }) => {
            clearTimeout(timeout);
            setCheckingUpdate(false);
            if (result.update) {
              toast.success(`Nueva versión v${result.version} disponible`, {
                description: 'Mira el aviso en pantalla para actualizar ahora.',
              });
            } else {
              toast.info(`Estás usando la última versión (v${result.version})`);
            }
          },
        },
      })
    );
  };

  // --- Carga ---
  useEffect(() => {
    async function loadProfile() {
      // Fase C1 (v4.1.0): cache-first — el espejo del sync trae el perfil
      // (tras el primer pull), offline incluido
      try {
        const mirror = await getProfileMirror();
        if (mirror) {
          setLoftName(String(mirror.loftName ?? ''));
          setUsername(String(mirror.username ?? ''));
          setLocation(String(mirror.location ?? ''));
          if (mirror.loftPhoto) setLogoUrl(String(mirror.loftPhoto));
        }
      } catch { /* espejo no disponible */ }
      // Refresco online
      try {
        const res = await apiFetch('/api/settings/profile');
        if (res.ok) {
          const data = await res.json();
          setLoftName(data.loftName || '');
          setUsername(data.username || '');
          setLocation(data.location || '');
          setLogoUrl(data.loftPhoto || null);
        }
      } catch {
        if (userData) {
          setLoftName(userData.loftName || '');
          setUsername(userData.username || '');
          setLocation(userData.location || '');
          setLogoUrl(userData.loftPhoto || null);
        }
      }
    }
    loadProfile();
  }, [userData]);

  const loadList = useCallback(async (key: string) => {
    setLoadingLists(prev => ({ ...prev, [key]: true }));
    // Fase C1: espejo primero (offline OK — se llena con el pull del sync)
    try {
      const mirror = await getCatalogValues(key as CatalogListType);
      if (mirror.length > 0) setLists(prev => ({ ...prev, [key]: mirror }));
    } catch { /* espejo no disponible */ }
    // Refresco online
    // v4.3.1 (auditoría): .catch silencioso — sin conexión el fetch rechazaba
    // sin manejador (unhandled rejection); el espejo ya se mostró arriba
    apiFetch(`/api/configurable-lists?type=${key}`)
      .then(async res => {
        if (res.ok) {
          const data = await res.json();
          setLists(prev => ({ ...prev, [key]: data }));
        }
      })
      .catch(() => { /* sin conexión: se conserva el espejo local */ })
      .finally(() => setLoadingLists(prev => ({ ...prev, [key]: false })));
  }, []);

  useEffect(() => { CONFIG_LIST_TYPES.forEach(lt => loadList(lt.key)); }, [loadList]);

  // --- Handlers ---
  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      // Fase C1 (v4.1.0): escritura por el motor de sync — optimista local
      // + push; sin red queda en el outbox y se sincroniza al reconectar
      const result = await syncMutate('profile', 'update', {
        id: 'me',
        data: { loftName, username, location, ...(logoUrl ? { loftPhoto: logoUrl } : {}) },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Perfil guardado offline — se sincronizará al reconectar' : 'Perfil actualizado');
        setUserData({ loftName, username, location, ...(logoUrl ? { loftPhoto: logoUrl } : {}) });
      } else {
        toast.error(result.error || 'No se pudo guardar el perfil');
      }
    } finally { setSaving(false); }
  };

  const handleAddListItem = async (key: string) => {
    const text = newItemTexts[key]?.trim();
    if (!text) return;
    // Duplicado local: la UI no ofrece el alta
    if ((lists[key] || []).includes(text)) {
      toast.info('Ese valor ya está en la lista');
      setNewItemTexts(prev => ({ ...prev, [key]: '' }));
      return;
    }
    // Fase C1 (v4.1.0): alta por el motor de sync (offline OK)
    const result = await catalogCreate(key as CatalogListType, text);
    if (result.ok) {
      setNewItemTexts(prev => ({ ...prev, [key]: '' }));
      setLists(prev => ({ ...prev, [key]: [...(prev[key] || []), text] }));
      if (result.queued) toast.success('Ítem guardado offline — se sincronizará al reconectar');
    } else {
      toast.error(result.error || 'Error');
    }
  };

  const handleDeleteListItem = async (key: string, item: string) => {
    // Fase C1 (v4.1.0): baja por el motor de sync (offline OK)
    const result = await catalogDelete(key as CatalogListType, item);
    if (result.ok) {
      setLists(prev => ({ ...prev, [key]: (prev[key] || []).filter(v => v !== item) }));
      if (result.queued) toast.success('Ítem eliminado offline — se sincronizará al reconectar');
    } else {
      toast.error(result.error || 'Error al eliminar ítem');
    }
  };

  // v4.9.0 (PG-25): «Proceder» ya no borra directo — primero pide el
  // código de un solo uso (challenge persistido en BD) y el usuario lo
  // re-introduce. Confirm textual "RESET" + código = doble defensa.
  const handleResetRequest = async () => {
    if (resetConfirm !== 'RESET') return;
    try {
      const res = await apiFetch('/api/settings/reset/challenge', { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'No se pudo iniciar el borrado', {
          description: res.status === 401 ? 'Tu sesión expiró — inicia sesión de nuevo.' : 'Revisa tu conexión e inténtalo otra vez.',
        });
        return;
      }
      const { code } = (await res.json()) as { code: string };
      setResetStepUp({ code, input: '', error: '' });
    } catch {
      toast.error('Error de conexión al pedir el código');
    }
  };

  const handleReset = async () => {
    // v4.3.1 (auditoría): ANTES del POST se limpia el espejo local
    // (IndexedDB) — si el reset del servidor borraba la cuenta pero aquí
    // quedaban las filas, el usuario veía datos fantasma offline.
    // NOTA: el POST /api/settings/reset borra TODA la cuenta (documentado);
    // tras el éxito se redirige como antes (navigate('splash')).
    if (!resetStepUp || resetStepUp.input.trim().length !== 6) {
      setResetStepUp(resetStepUp ? { ...resetStepUp, error: 'Introduce el código de 6 dígitos que ves arriba' } : null);
      return;
    }
    try {
      const db = getLocalDb();
      if (db) {
        await Promise.all([
          db.pigeons.clear(),
          db.breedings.clear(),
          db.captures.clear(),
          db.treatments.clear(),
          db.transactions.clear(),
          db.catalog.clear(),
          db.profile.clear(),
          db.outbox.clear(),
          db.meta.clear(),
        ]);
      }
    } catch { /* la limpieza local no debe romper el reset */ }
    try {
      const res = await apiFetch('/api/settings/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // v4.9.0 (PG-25): confirm textual + código de un solo uso
        body: JSON.stringify({ confirm: 'RESET', code: resetStepUp.input.trim() }),
      });
      if (res.ok) {
        toast.success('Datos del palomar eliminados — tu cuenta y tu licencia se conservan');
        // v4.3.10: limpiar el PERFIL del palomar en el store, pero la
        // licencia NO se falsea a "free": el reset ya NO la borra en el
        // servidor, y setLicenseStatus(false,…) aquí haría que el shell
        // mandara al usuario a la puerta de licencia hasta que AppShell
        // re-hidrate desde /api/license/status (flash de paywall para un
        // premium legítimo). La re-hidratación la hace el propio AppShell
        // al navegar (useEffect license/status) — aquí no la tocamos.
        setUserData({ loftName: null, username: '', loftPhoto: null, location: null });
        setRegistered(false);
        setTipsCompleted(false);
        // Cerrar diálogos y navegar
        setResetStepUp(null);
        setResetDialogOpen(false);
        navigate('splash');
      } else {
        const errorData = await res.json();
        if (errorData.code && String(errorData.code).startsWith('STEP_UP') && resetStepUp) {
          // código incorrecto/caducado: el challenge sigue vivo salvo
          // agotar intentos — mostrar el error dentro del diálogo
          setResetStepUp({ ...resetStepUp, error: errorData.error || 'Código incorrecto' });
          return;
        }
        toast.error(errorData.error || 'Error al reiniciar datos');
      }
    } catch (error) {
      toast.error('Error de conexión al servidor');
    }
  };

  // Exportar (sesión 2026-11-22): ANTES el <a>.click() sin appendChild
  // es no-op en varios WebViews y en la mini-app de Telegram las
  // descargas programáticas están bloqueadas — el botón «no hacía
  // nada». Ahora: manejo de errores visible, <a> en el DOM, blob URL
  // revocado y shareFile nativo en Telegram.
  const handleExport = async () => {
    if (exporting) return; // doble clic → doble descarga
    // v4.3.14 (P1-07, 3ª verificación): STEP-UP — antes el POST del
    // export bastaba con el JWT de la sesión (un token robado
    // descargaba TODO el palomar). Ahora: primero se pide el código
    // de un solo uso al servidor, se MUESTRA en un diálogo y el
    // usuario debe re-introducirlo. La sesión robada no ve la
    // pantalla; el código vive 10 min y caduca a los 5 intentos.
    try {
      const res = await apiFetch('/api/settings/export/challenge', { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'No se pudo iniciar la exportación', {
          description: res.status === 401 ? 'Tu sesión expiró — inicia sesión de nuevo.' : 'Revisa tu conexión e inténtalo otra vez.',
        });
        return;
      }
      const { code } = (await res.json()) as { code: string };
      setStepUp({ code, input: '', error: '' });
    } catch {
      toast.error('Error de conexión al pedir el código');
    }
  };

  // Confirmación del step-up: el usuario reintrodujo el código → export
  const handleExportConfirm = async () => {
    if (!stepUp || exporting) return;
    if (stepUp.input.trim().length !== 6) {
      setStepUp({ ...stepUp, error: 'Introduce el código de 6 dígitos que ves arriba' });
      return;
    }
    setExporting(true);
    try {
      const res = await apiFetch('/api/settings/export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: stepUp.input.trim() }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (err.code && String(err.code).startsWith('STEP_UP')) {
          // código incorrecto/caducado: el challenge sigue vivo salvo
          // agotar intentos — mostrar el error dentro del diálogo
          setStepUp({ ...stepUp, error: err.error || 'Código incorrecto' });
          return;
        }
        toast.error(err.error || 'No se pudo generar el respaldo', {
          description: res.status === 401 ? 'Tu sesión expiró — inicia sesión de nuevo.' : 'Revisa tu conexión e inténtalo otra vez.',
        });
        return;
      }
      setStepUp(null); // código consumido — cerrar el diálogo
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const nombre = `palomagest-backup-${new Date().toISOString().slice(0, 10)}.json`;

      // Descarga según plataforma: el truco del <a download> con blob
      // NO funciona dentro de la mini-app de Telegram (el WebView
      // bloquea descargas programáticas — causa raíz del reporte
      // «exportar no funciona»). En Telegram compartimos el archivo
      // al chat con la API nativa del WebApp.
      const platform = detectPlatform();
      if (platform === 'telegram' && window.Telegram?.WebApp?.shareFile) {
        const buf = await blob.arrayBuffer();
        const file = new File([buf], nombre, { type: 'application/json' });
        window.Telegram.WebApp.shareFile(file);
        toast.success('Respaldo listo', {
          description: 'Elige un chat para guardar el archivo del respaldo.',
        });
        return;
      }

      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = nombre;
      // Safari/iOS y varios WebViews exigen que el <a> viva en el
      // DOM para disparar la descarga (sin appendChild: no-op)
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      // liberar el blob URL (antes: fuga por cada export)
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast.success('Exportación completada');
    } catch {
      toast.error('Error de conexión al exportar', {
        description: 'No se pudo contactar el servidor. Revisa tu red.',
      });
    } finally {
      setExporting(false);
    }
  };

  // Cerrar todas las sesiones (2026-11-22): expone /api/auth/revoke-tokens
  // (existía desde Fase 2 sin UI). Bump de tokenVersion → los JWT previos
  // dejan de validar en <60 s (latencia del cache de autorización).
  const handleRevokeSessions = async () => {
    if (revoking) return;
    setRevoking(true);
    try {
      const res = await apiFetch('/api/auth/revoke-tokens', { method: 'POST' });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.success('Sesiones cerradas', {
          description: data.message || 'Los otros dispositivos pierden el acceso en menos de un minuto.',
        });
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'No se pudieron cerrar las sesiones');
      }
    } catch {
      toast.error('Error de conexión al cerrar sesiones');
    } finally {
      setRevoking(false);
    }
  };

  // Notificación de prueba (2026-11-22): encola una notificación GENERAL
  // inmediata — llega a la campana y (con cuenta Telegram) al chat del bot,
  // verificando de punta a punta el canal de avisos del palomar.
  const handleTestNotification = async () => {
    if (testingNotif) return;
    setTestingNotif(true);
    try {
      const res = await apiFetch('/api/settings/test-notification', { method: 'POST' });
      if (res.ok) {
        toast.success('Notificación enviada', {
          description: 'Mira la campana (y tu chat de Telegram si lo tienes vinculado).',
        });
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'No se pudo enviar la notificación');
      }
    } catch {
      toast.error('Error de conexión al enviar la prueba');
    } finally {
      setTestingNotif(false);
    }
  };

  // Restaurar (sesión 23): ANTES este botón era decorativo (sin
  // onClick). Ahora abre el selector de archivos, valida que sea
  // JSON y pide confirmación en diálogo antes del POST real.
  const handleImportFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.name.endsWith('.json') && file.type !== 'application/json') {
      toast.error('El respaldo debe ser un archivo .json');
      return;
    }
    importFileRef.current = file;
    setImportFileName(file.name);
    setImportDialogOpen(true);
    // permitir re-seleccionar el mismo archivo
    e.target.value = '';
  };

  const handleImportConfirm = async () => {
    const file = importFileRef.current;
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const payload = JSON.parse(text); // JSON inválido → catch abajo
      const res = await apiFetch('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.success('Respaldo restaurado', {
          description: data.message || 'Tus datos vuelven a estar en el palomar.',
        });
        setImportDialogOpen(false);
        importFileRef.current = null;
        setImportFileName(null);
        // Recargar para reflejar los datos importados
        window.location.reload();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.error || 'No se pudo restaurar el respaldo');
      }
    } catch {
      toast.error('El archivo no es un respaldo válido (JSON corrupto)');
    } finally {
      setImporting(false);
    }
  };

  const isDark = theme === 'dark';

  return (
    <div className="min-h-screen relative pb-32">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Header compacto (sesión 23): mismo peso visual que el resto
          de pantallas, sin consumir media pantalla */}
      <div className="relative px-5 sm:px-8 lg:px-12 pt-8 pb-6 overflow-hidden">
        <div className="absolute top-0 right-0 size-64 bg-primary/5 rounded-full blur-3xl -mr-32 -mt-32" />
        <div className="relative z-10 flex items-center justify-between gap-3">
           <div className="flex items-center gap-3">
              <div className="size-11 rounded-2xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
                 <Settings className="size-5 text-white" />
              </div>
              <div>
                 <h1 className="text-xl font-black tracking-tighter uppercase leading-tight">Configuración</h1>
                 <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">
                    {userData?.loftName || 'Mi Palomar'} · {userData?.username || 'Usuario'}
                 </p>
              </div>
           </div>
           {/* Badge dinámico: ANTES decía "v2.1 Prime" fijo con la app
               en 4.3.0 — una mentira en pantalla */}
           <Badge variant="outline" className="text-[8px] font-black tracking-widest uppercase border-primary/20 text-primary whitespace-nowrap">v{APP_VERSION}</Badge>
        </div>
      </div>

      {/* Tabs (sesión 23): pill-nav horizontal compacta. En móvil se
          mantiene el grid 2×2 con iconos grandes (hit-area táctil);
          en web, fila de pills de ~40px — adiós a los botones gigantes. */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6">
         {/* Web: pills compactas */}
         <div className="hidden sm:flex glass-card rounded-2xl p-1 gap-1 overflow-x-auto no-scrollbar">
           {TABS.map(tab => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 flex items-center justify-center gap-2 h-10 px-3 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all ${
                  activeTab === tab.id ? 'bg-primary text-white shadow-lg shadow-primary/20' : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
                }`}
              >
                 <tab.icon className={`size-4 ${activeTab === tab.id ? '' : tab.color}`} />
                 {t(tab.label)}
              </button>
           ))}
         </div>
         {/* Móvil: grid 2×2 táctil (se mantiene el patrón original) */}
         <div className="sm:hidden grid grid-cols-2 gap-2">
           {TABS.map(tab => (
              <motion.button
                key={tab.id}
                whileTap={{ scale: 0.95 }}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-3 p-3 rounded-2xl border-2 transition-all ${
                  activeTab === tab.id ? 'border-primary bg-primary/5' : 'glass-card border-transparent'
                }`}
              >
                 <div className={`size-9 rounded-xl ${tab.bg} flex items-center justify-center flex-shrink-0 ${tab.color}`}>
                    <tab.icon className="size-4.5" />
                 </div>
                 <span className={`text-[10px] font-black uppercase tracking-widest ${activeTab === tab.id ? 'text-primary' : 'text-muted-foreground'}`}>
                   {t(tab.label)}
                 </span>
              </motion.button>
           ))}
         </div>
      </div>

      {/* Contenido Dinámico — en escritorio, ancho contenido para que
          las tarjetas no se estiren a 1200px */}
      <div className="px-5 sm:px-8 lg:px-12">
         <div className="max-w-2xl mx-auto lg:mx-0">
         <AnimatePresence mode="wait">
            {activeTab === 'profile' && (
              <motion.div key="profile" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-5">
                    {/* Logo del palomar (v4.0.0): elegido por el usuario */}
                    <div className="flex items-center gap-4">
                      <label className="relative group cursor-pointer flex-shrink-0" aria-label="Cambiar logo del palomar">
                        <input type="file" accept="image/*" className="hidden" onChange={handleLogoChange} />
                        <div className="size-16 sm:size-20 rounded-2xl overflow-hidden bg-gradient-to-br from-primary to-secondary p-1 shadow-lg shadow-primary/20 transition-transform group-hover:scale-105">
                          {(logoPreview || logoUrl) ? (
                            <SafeImage src={optimizedImageUrl(logoPreview || logoUrl, 200)} alt="Logo" className="size-full object-cover rounded-[1.1rem]" />
                          ) : uploadingLogo ? (
                            <div className="size-full bg-background/20 backdrop-blur-md rounded-[1.1rem] flex items-center justify-center">
                              <Loader2 className="size-6 animate-spin text-white/70" />
                            </div>
                          ) : (
                            <div className="size-full bg-background/20 backdrop-blur-md rounded-[1.1rem] flex items-center justify-center">
                              <Camera className="size-6 text-white/60" />
                            </div>
                          )}
                        </div>
                        <div className="absolute bottom-0 right-0 size-6 rounded-lg bg-primary text-white flex items-center justify-center shadow-lg border-2 border-background">
                          <Camera className="size-3" />
                        </div>
                      </label>
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground leading-relaxed">
                        {uploadingLogo ? 'Subiendo logo…' : 'Toca la imagen para cambiar el logo de tu palomar'}
                      </p>
                    </div>

                    <div className="space-y-4">
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre Palomar</Label>
                          <div className="relative group">
                             <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-12 sm:h-11 pl-12 rounded-xl bg-background/50 border-none shadow-sm font-bold" value={loftName} onChange={e => setLoftName(e.target.value)} />
                          </div>
                       </div>
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Tu Nombre</Label>
                          <div className="relative group">
                             <User className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-12 sm:h-11 pl-12 rounded-xl bg-background/50 border-none shadow-sm font-bold" value={username} onChange={e => setUsername(e.target.value)} />
                          </div>
                       </div>
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Ubicación</Label>
                          <div className="relative group">
                             <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-12 sm:h-11 pl-12 rounded-xl bg-background/50 border-none shadow-sm font-bold" value={location} onChange={e => setLocation(e.target.value)} />
                          </div>
                       </div>
                    </div>
                    <Button className="w-full btn-auto h-12 sm:h-11 rounded-xl bg-primary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/20 group" onClick={handleSaveProfile} disabled={saving}>
                       {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4 mr-2 group-hover:scale-110 transition-transform" />}
                       Guardar Perfil
                    </Button>
                 </div>
              </motion.div>
            )}

            {activeTab === 'lists' && (
              <motion.div key="lists" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 {CONFIG_LIST_TYPES.map(lt => {
                   const LtIcon = lt.icon;
                   return (
                   <div key={lt.key} className="glass-card p-5 sm:p-6 rounded-3xl space-y-4"
                     style={{ boxShadow: `0 0 24px -12px ${lt.color.replace(')', ' / 0.5)')}` }}>
                      <div className="flex items-center gap-3">
                         <div className="size-10 rounded-xl flex items-center justify-center"
                           style={{ background: `${lt.color.replace(')', ' / 0.15)')}`, border: `1px solid ${lt.color.replace(')', ' / 0.3)')}` }}>
                            <LtIcon className="size-5" style={{ color: lt.color }} />
                         </div>
                         <h3 className="text-sm font-black uppercase tracking-tight flex-1">{lt.label}</h3>
                         <Badge className="border-none text-[8px] font-black tracking-widest uppercase"
                           style={{ background: `${lt.color.replace(')', ' / 0.12)')}`, color: lt.color }}>
                            {(lists[lt.key] || []).length}
                         </Badge>
                      </div>
                      <div className="flex flex-wrap gap-2">
                         {(lists[lt.key] || []).length === 0 && !loadingLists[lt.key] && (
                           <p className="text-[10px] font-bold text-muted-foreground/50 py-1">Sin elementos todavía.</p>
                         )}
                         {(lists[lt.key] || []).map(item => (
                           <span key={item}
                             className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 rounded-xl text-[10px] font-bold transition-colors"
                             style={{
                               background: `${lt.color.replace(')', ' / 0.1)')}`,
                               border: `1px solid ${lt.color.replace(')', ' / 0.25)')}`,
                               color: lt.color,
                             }}>
                              {item}
                              <button onClick={() => handleDeleteListItem(lt.key, item)}
                                className="size-5 rounded-lg bg-background/60 flex items-center justify-center hover:text-destructive transition-colors"
                                aria-label={`Eliminar ${item}`}>
                                 <X className="size-3" />
                              </button>
                           </span>
                         ))}
                      </div>
                      <div className="flex gap-2">
                         <Input
                           className="h-11 rounded-xl bg-background/50 border-none shadow-sm text-xs font-bold"
                           placeholder={`Nuevo ${lt.label.toLowerCase()}...`}
                           value={newItemTexts[lt.key] || ''}
                           onChange={e => setNewItemTexts(prev => ({ ...prev, [lt.key]: e.target.value }))}
                           onKeyDown={e => { if (e.key === 'Enter') handleAddListItem(lt.key); }}
                           style={{ color: 'var(--foreground)' }}
                         />
                         <Button size="icon" className="size-11 rounded-xl flex-shrink-0"
                           style={{ background: `${lt.color.replace(')', ' / 0.9)')}`, color: '#fff' }}
                           onClick={() => handleAddListItem(lt.key)}>
                            <Plus className="size-5" />
                         </Button>
                      </div>
                   </div>
                   );
                 })}
              </motion.div>
            )}

            {activeTab === 'help' && (
              <motion.div key="help" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
                <GuiaAyudaScreen />
              </motion.div>
            )}

            {activeTab === 'appearance' && (
              <motion.div key="appearance" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-3">
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/10 border border-white/5">
                       <div className="flex items-center gap-3">
                          <div className={`size-10 rounded-xl flex items-center justify-center ${isDark ? 'bg-violet-500/10 text-violet-500' : 'bg-amber-500/10 text-amber-500'}`}>
                             {isDark ? <Moon className="size-5" /> : <Sun className="size-5" />}
                          </div>
                          <div>
                             <p className="text-xs font-black uppercase tracking-widest">Modo Oscuro</p>
                             <p className="text-[10px] font-bold text-muted-foreground opacity-70">Visualización inmersiva</p>
                          </div>
                       </div>
                       <Switch checked={isDark} onCheckedChange={checked => setTheme(checked ? 'dark' : 'light')} className="data-[state=checked]:bg-primary" />
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-2xl bg-muted/10 border border-white/5 opacity-50">
                       <div className="flex items-center gap-3">
                          <div className="size-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center">
                             <Monitor className="size-5" />
                          </div>
                          <div>
                             <p className="text-xs font-black uppercase tracking-widest">Reducir Animaciones</p>
                             <p className="text-[10px] font-bold text-muted-foreground opacity-70">Aumenta el rendimiento</p>
                          </div>
                       </div>
                       <Switch disabled checked={false} />
                    </div>
                 </div>

                 {/* Changelog (sesión 23): UNA sola fuente de verdad —
                     src/lib/version.ts. Antes había aquí una copia local
                     de 20 entradas desfasada (decía v4.1.0 cuando la app
                     iba por 4.3.0). Acordeón: colapsado por defecto. */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                      <History className="size-3.5" /> Historial de Cambios ({CHANGELOG.length} versiones)
                    </h3>
                    <div className="space-y-2">
                       {CHANGELOG.slice(0, 8).map((entry, idx) => (
                         <details key={entry.version} open={idx === 0} className="group p-3 rounded-2xl bg-muted/10">
                           <summary className="flex items-center gap-3 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                             <Badge className="bg-primary/10 text-primary border-none text-[8px] font-black tracking-widest uppercase">{entry.version}</Badge>
                             <span className="text-[11px] font-bold leading-tight flex-1 min-w-0 truncate">{entry.title}</span>
                             <span className="text-[8px] font-black uppercase opacity-30 whitespace-nowrap">{entry.date}</span>
                             <ChevronDown className="size-3.5 opacity-40 group-open:rotate-180 transition-transform flex-shrink-0" />
                           </summary>
                           <ul className="mt-2 space-y-1.5 pl-1">
                             {entry.changes.map((change, i) => (
                               <li key={i} className="text-[10px] font-bold leading-relaxed text-muted-foreground">{change}</li>
                             ))}
                           </ul>
                         </details>
                       ))}
                    </div>
                 </div>
              </motion.div>
            )}

            {activeTab === 'system' && (
              <motion.div key="system" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 {/* v4.6.0: la tarjeta "Vincular sesión web" (qvapay-link) se
                     retiró — la web/APK autentican SOLO con Telegram o Google;
                     QvaPay entra únicamente por su mini-app. */}

                 {/* ============================================
                     V5 Fase A (P8-2, i18n ES/EN): selector de idioma con
                     selección MANUAL (directriz del plan: no el idioma del
                     teléfono). Dos pills (Español/English) — el cambio se
                     aplica EN CALIENTE (los componentes re-renderizan con el
                     nuevo idioma sin recargar nada) y persiste en localStorage
                     + User.locale (la sincronización al servidor es best-effort
                     desde el store; si no hay red, el idioma ya cambió igual).
                     ============================================ */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-500 flex items-center justify-center">
                          <LanguagesIcon className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">{t('config.section.idioma')}</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">{t('config.section.idiomaDesc')}</p>
                       </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                       {LOCALES.map((loc) => (
                          <button
                            key={loc}
                            onClick={() => { haptic.light(); setLocale(loc); }}
                            className={`h-11 rounded-xl text-[10px] font-black uppercase tracking-widest border transition-all ${
                              locale === loc
                                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-500'
                                : 'border-white/5 bg-muted/10 text-muted-foreground hover:text-foreground'
                            }`}
                          >
                            {t(`lang.${loc}`)}
                          </button>
                       ))}
                    </div>
                 </div>

                 {/* V5 Fase A (P8-1): equipo del palomar — dueño invita
                     cuidadores por código de un solo uso; el cuidador
                     registra capturas online en el palomar del dueño. */}
                 <LoftTeamSection />

                 {/* V5 Fase H (P7-1): tokens de la API v1 — crea, copia
                     (una sola vez) y revoca credenciales programáticas. */}
                 <ApiTokensSection />

                 {/* V5 Fase H (P7-3): exportación a hoja de cálculo
                     (CSV de palomas/capturas para el Excel del nicho). */}
                 <CsvExportSection />

                 {/* Tutorial de la App (v4.26.0): replay del tour de
                     bienvenida que se muestra tras la presentación la
                     primera vez por usuario. Aquí se relanza cuando
                     quiera — modo solo-explicación (sin re-sembrar
                     catálogos: eso ya lo hizo el wizard inicial). */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                          <BookOpen className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Tutorial de la App</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">El recorrido de bienvenida, cuando quieras</p>
                       </div>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                      El mismo tour que viste al entrar por primera vez: una lámina por módulo — registrar palomas, reproducción, tratamientos, capturas, competiciones y más. Menos de 2 minutos.
                    </p>
                    <Button
                      className="w-full btn-auto h-11 rounded-xl bg-primary/10 hover:bg-primary/20 text-primary font-black uppercase tracking-widest text-[10px] transition-all"
                      onClick={() => { haptic.light(); navigate('tour'); }}
                    >
                      <BookOpen className="size-4 mr-2" /> Ver tutorial
                    </Button>
                 </div>

                 {/* Soporte y Sugerencias (2026-11-21): canal directo con
                     el desarrollador vía bot de Telegram — llega al teléfono
                     del admin al instante, con el contexto del remitente. */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                          <MessageCircleHeart className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Soporte y Sugerencias</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">Llega directo al desarrollador</p>
                       </div>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                      ¿Una idea para mejorar PalomaGest, un error que encontraste o simplemente saludar? Escríbenos: tu mensaje llega al instante, con tu usuario y plataforma, para poder responderte sin preguntar más.
                    </p>
                    {/* Categoría: chips de selección única */}
                    <div className="flex gap-2">
                       {FEEDBACK_CATEGORIES.map(cat => (
                         <button
                           key={cat.id}
                           onClick={() => setFeedbackCategory(cat.id)}
                           className={`flex-1 h-9 rounded-xl text-[9px] font-black uppercase tracking-widest border transition-all ${
                             feedbackCategory === cat.id
                               ? 'border-cyan-500/50 bg-cyan-500/10 text-cyan-500'
                               : 'border-white/5 bg-muted/10 text-muted-foreground hover:text-foreground'
                           }`}
                         >
                           {cat.emoji} {cat.label}
                         </button>
                       ))}
                    </div>
                    <div className="space-y-2">
                       <div className="flex items-center justify-between">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Tu mensaje</Label>
                          <span className={`text-[9px] font-black ${feedbackMessage.length > FEEDBACK_MAX_LEN ? 'text-destructive' : 'text-muted-foreground/50'}`}>
                            {feedbackMessage.length}/{FEEDBACK_MAX_LEN}
                          </span>
                       </div>
                       <Textarea
                         className="min-h-24 rounded-xl bg-background/50 border-none shadow-sm text-xs font-bold resize-none"
                         placeholder={FEEDBACK_PLACEHOLDERS[feedbackCategory]}
                         value={feedbackMessage}
                         maxLength={FEEDBACK_MAX_LEN}
                         onChange={e => setFeedbackMessage(e.target.value)}
                         disabled={sendingFeedback}
                       />
                       {feedbackError && (
                         <p className="text-[10px] font-bold text-destructive">{feedbackError}</p>
                       )}
                    </div>
                    <Button
                      className="w-full btn-auto h-11 rounded-xl bg-cyan-500 hover:bg-cyan-600 text-white font-black uppercase tracking-widest text-[10px] shadow-xl shadow-cyan-500/20 transition-all"
                      onClick={handleSendFeedback}
                      disabled={sendingFeedback || feedbackMessage.trim().length < FEEDBACK_MIN_LEN}
                    >
                       {sendingFeedback ? (
                         <><Loader2 className="size-4 mr-2 animate-spin" /> Enviando...</>
                       ) : (
                         <><Send className="size-4 mr-2" /> Enviar mensaje</>
                       )}
                    </Button>
                    {feedbackSent && (
                      <p className="text-[10px] font-black uppercase tracking-widest text-emerald-500 text-center">
                        ✓ Mensaje enviado — ¡gracias por ayudar a mejorar PalomaGest!
                      </p>
                    )}
                 </div>

                 {/* Respaldo / Restaurar (sesión 23): ANTES dos botones
                     gigantes h-32 (128px cada uno). Ahora botones normales
                     y "Restaurar" FUNCIONA (file picker + confirmación).
                     2026-11-22: "Exportar" reescrito — en Telegram comparte
                     el archivo al chat (los WebViews bloquean descargas
                     programáticas) y en web hace appendChild del <a>. */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-1 flex items-center gap-2">
                      <Database className="size-3.5" /> Respaldo de Datos
                    </h3>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                      Descarga un respaldo JSON completo de tu palomar o restaura uno anterior. La restauración combina los datos del respaldo con los actuales.
                      {detectPlatform() === 'telegram' && ' En Telegram el respaldo se comparte a un chat — guárdalo en «Mensajes guardados» para tenerlo siempre a mano.'}
                    </p>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <Button variant="outline" className="flex-1 h-11 rounded-xl text-[10px] font-black uppercase tracking-widest" onClick={handleExport} disabled={exporting}>
                        {exporting
                          ? <Loader2 className="size-4 mr-2 animate-spin text-primary" />
                          : <CloudDownload className="size-4 mr-2 text-primary" />}
                        {exporting ? 'Generando…' : 'Exportar respaldo'}
                      </Button>
                      <label className="flex-1">
                        <input type="file" accept=".json,application/json" className="hidden" onChange={handleImportFilePick} />
                        <Button variant="outline" className="w-full h-11 rounded-xl text-[10px] font-black uppercase tracking-widest pointer-events-none" asChild={false} onClick={undefined} tabIndex={-1}>
                          <CloudUpload className="size-4 mr-2 text-cyan-500" />
                          Restaurar respaldo
                        </Button>
                      </label>
                    </div>
                 </div>

                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                          <Sparkles className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Actualización de la App</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">Versión instalada: v{APP_VERSION}</p>
                       </div>
                       <Badge className="bg-primary/10 text-primary border-none text-[8px] font-black tracking-widest uppercase">Auto</Badge>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                       La app comprueba automáticamente si hay versiones nuevas al iniciarse. También puedes comprobarlo ahora mismo.
                    </p>
                    <Button
                      onClick={handleCheckUpdate}
                      disabled={checkingUpdate}
                      className="w-full btn-auto h-11 rounded-xl bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white font-black uppercase tracking-widest text-[10px] transition-all"
                    >
                      {checkingUpdate ? (
                        <><Loader2 className="size-4 mr-2 animate-spin" /> Comprobando...</>
                      ) : (
                        <><Sparkles className="size-4 mr-2" /> Comprobar actualizaciones</>
                      )}
                    </Button>
                 </div>

                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center justify-between">
                       <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-2">Sincronización</h3>
                       <Badge className={online ? 'bg-emerald-500/10 text-emerald-400 border-none text-[8px] font-black tracking-widest uppercase' : 'bg-amber-500/10 text-amber-400 border-none text-[8px] font-black tracking-widest uppercase'}>
                          {online ? 'Online' : 'Offline'}
                       </Badge>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                       Tus datos se guardan en el dispositivo y se sincronizan solos al recuperar la conexión.
                       Última sincronización: <span className="text-foreground">{formatLastSync()}</span>
                       {pendingCount > 0 && (
                         <span className="text-amber-400"> · {pendingCount} cambio{pendingCount > 1 ? 's' : ''} pendiente{pendingCount > 1 ? 's' : ''}</span>
                       )}
                    </p>
                    {/* v4.9.0 (PG-02+PG-04, auditoría 2026-11-28): operaciones
                        rechazadas/conflictuadas — nunca más se pierden en
                        silencio; se muestran con reintentar/descartar. */}
                    <SyncDeadLetterSection />
                    <Button
                      onClick={handleSyncNow}
                      disabled={!online || syncing || syncNow}
                      className="w-full btn-auto h-11 rounded-xl bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white font-black uppercase tracking-widest text-[10px] transition-all"
                    >
                      {(syncing || syncNow) ? (
                        <><Loader2 className="size-4 mr-2 animate-spin" /> Sincronizando...</>
                      ) : (
                        <><RefreshCw className="size-4 mr-2" /> Sincronizar ahora</>
                      )}
                    </Button>
                 </div>

                 {isAdmin && (
                    <div className="glass-card p-5 sm:p-6 rounded-3xl border-primary/20 space-y-4">
                       <div className="flex items-center gap-3">
                          <div className="size-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                             <ShieldCheck className="size-5" />
                          </div>
                          <div className="flex-1">
                             <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Administración</h3>
                             <p className="text-[9px] font-bold text-muted-foreground opacity-70">Panel del dueño: estadísticas y configuración global</p>
                          </div>
                          {adminTeaser && (
                            <Badge className={adminTeaser.dbOk ? 'bg-emerald-500/10 text-emerald-400 border-none text-[8px] font-black tracking-widest uppercase' : 'bg-destructive/10 text-destructive border-none text-[8px] font-black tracking-widest uppercase'}>
                              {adminTeaser.dbOk ? 'Sano' : 'Alerta'}
                            </Badge>
                          )}
                       </div>

                       {/* Mini-resumen global (2026-11-23): los números
                           clave visibles sin entrar al panel. */}
                       {adminTeaser ? (
                          <div className="grid grid-cols-3 gap-2">
                             <div className="p-2.5 rounded-2xl bg-muted/10 text-center">
                                <p className="text-lg font-black tracking-tighter leading-none">{adminTeaser.users}</p>
                                <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-70 mt-1">Usuarios</p>
                             </div>
                             <div className="p-2.5 rounded-2xl bg-muted/10 text-center">
                                <p className="text-lg font-black tracking-tighter leading-none">{adminTeaser.pigeons}</p>
                                <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-70 mt-1">Palomas</p>
                             </div>
                             <div className="p-2.5 rounded-2xl bg-muted/10 text-center">
                                <p className={`text-lg font-black tracking-tighter leading-none ${adminTeaser.pendingLicenses > 0 ? 'text-amber-500' : ''}`}>{adminTeaser.pendingLicenses}</p>
                                <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground opacity-70 mt-1">Solicitudes</p>
                             </div>
                          </div>
                       ) : (
                          <div className="grid grid-cols-3 gap-2">
                             <div className="p-2.5 rounded-2xl bg-muted/10"><div className="size-3 rounded bg-muted-foreground/20 animate-pulse mx-auto" /></div>
                             <div className="p-2.5 rounded-2xl bg-muted/10"><div className="size-3 rounded bg-muted-foreground/20 animate-pulse mx-auto" /></div>
                             <div className="p-2.5 rounded-2xl bg-muted/10"><div className="size-3 rounded bg-muted-foreground/20 animate-pulse mx-auto" /></div>
                          </div>
                       )}

                       <Button onClick={() => navigate('admin')} className="w-full btn-auto h-11 rounded-xl bg-primary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/20">
                          Acceder al Panel Admin
                       </Button>
                    </div>
                 )}

                 {/* Sesiones (2026-11-22, auditoría Configuración): el
                     endpoint /api/auth/revoke-tokens existía desde Fase 2
                     pero no estaba expuesto en la UI. */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center">
                          <LogOut className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Sesiones y Seguridad</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">Cierra los accesos de otros dispositivos</p>
                       </div>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                      ¿Perdiste un dispositivo o prestaste tu cuenta? «Cerrar todas las sesiones» invalida los
                      accesos web (incluida la APK) en menos de un minuto. Telegram no se ve afectado: su
                      sesión se valida al momento en cada uso.
                    </p>
                    <Button
                      variant="outline"
                      className="w-full h-11 rounded-xl text-[10px] font-black uppercase tracking-widest border-destructive/30 text-destructive hover:bg-destructive/10"
                      disabled={revoking}
                      onClick={handleRevokeSessions}
                    >
                      {revoking
                        ? <Loader2 className="size-4 mr-2 animate-spin" />
                        : <LogOut className="size-4 mr-2" />}
                      {revoking ? 'Cerrando…' : 'Cerrar todas las sesiones'}
                    </Button>
                 </div>

                 {/* Notificaciones (2026-11-22, auditoría Configuración):
                     prueba del canal Telegram del feed — el botón envía un
                     mensaje real al chat del usuario para verificar que el
                     canal funciona (avisos de cría, salud y capturas). */}
                 <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
                          <BellRing className="size-5" />
                       </div>
                       <div className="flex-1">
                          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">Notificaciones</h3>
                          <p className="text-[9px] font-bold text-muted-foreground opacity-70">Avisos de cría, salud y capturas</p>
                       </div>
                    </div>
                    <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                      Los avisos de tu palomar llegan a la campana de la app y, si tienes cuenta Telegram,
                      también como mensaje del bot. Envía una notificación de prueba para comprobar que el
                      canal llega bien a tu chat.
                    </p>
                    <Button
                      variant="outline"
                      className="w-full h-11 rounded-xl text-[10px] font-black uppercase tracking-widest"
                      disabled={testingNotif}
                      onClick={handleTestNotification}
                    >
                      {testingNotif
                        ? <Loader2 className="size-4 mr-2 animate-spin" />
                        : <BellRing className="size-4 mr-2 text-cyan-500" />}
                      {testingNotif ? 'Enviando…' : 'Enviar notificación de prueba'}
                    </Button>
                 </div>

                 <div className="p-5 rounded-3xl bg-destructive/5 border border-destructive/10 space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
                          <ShieldAlert className="size-5" />
                       </div>
                       <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-destructive">Zona Peligrosa</h3>
                    </div>
                    <p className="text-[10px] font-bold text-destructive/60 italic">Cuidado: «Borrar Todo el Palomar» elimina los datos de forma permanente. Tu cuenta, tu licencia premium y el tiempo de prueba ya consumido se conservan.</p>
                    <Button variant="destructive" className="w-full h-11 rounded-xl text-[10px] font-black uppercase tracking-widest bg-destructive/10 border-none text-destructive hover:bg-destructive hover:text-white transition-all shadow-none" onClick={() => setResetDialogOpen(true)}>
                       Borrar Todo el Palomar
                    </Button>
                 </div>
              </motion.div>
            )}
         </AnimatePresence>
         </div>
      </div>

      {/* Diálogo Import — confirmación de restauración (sesión 23) */}
      <Dialog open={importDialogOpen} onOpenChange={setImportDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="uppercase tracking-tight">Restaurar respaldo</DialogTitle>
            <DialogDescription>
              Se combinarán los datos del archivo <span className="text-foreground font-bold">{importFileName}</span> con los de tu palomar actual. Los registros existentes con el mismo ID se actualizarán.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button variant="outline" className="h-11 rounded-xl font-black uppercase text-[10px]" onClick={() => setImportDialogOpen(false)} disabled={importing}>Cancelar</Button>
            <Button className="h-11 rounded-xl font-black uppercase text-[10px] shadow-xl shadow-primary/20" disabled={importing} onClick={handleImportConfirm}>
              {importing ? <Loader2 className="size-4 animate-spin" /> : <CloudUpload className="size-4 mr-2" />}
              {importing ? 'Restaurando…' : 'Restaurar ahora'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialogo Reset — z-[100] para garantizarse por ENCIMA de la
          barra inferior (z-30) y de la hoja "Más" (z-90) */}
      <AnimatePresence>
        {resetDialogOpen && (
          <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-6 backdrop-blur-md" onClick={() => setResetDialogOpen(false)}>
             <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="w-full max-w-sm glass-card p-8 rounded-[3rem] space-y-6 text-center border-white/10" onClick={e => e.stopPropagation()}>
                <div className="size-16 rounded-full bg-destructive/10 flex items-center justify-center text-destructive mx-auto">
                   <Trash2 className="size-8" />
                </div>
                <div className="space-y-2">
                   <h3 className="text-xl font-black uppercase tracking-tight">Acción Irreversible</h3>
                   <p className="text-xs text-muted-foreground font-bold">Escribe la palabra <span className="text-destructive">RESET</span> para confirmar la eliminación total.</p>
                   <p className="text-[10px] text-muted-foreground/70 font-bold leading-relaxed bg-muted/30 rounded-xl p-3">
                     Se borran las palomas, crías, capturas, tratamientos y movimientos. Tu <span className="text-foreground font-black">cuenta</span> y tu <span className="text-foreground font-black">licencia premium</span> (con su fecha de vencimiento) <span className="text-foreground font-black">NO se borran</span>, y el tiempo de prueba ya consumido se mantiene.
                   </p>
                </div>
                <Input className="h-14 rounded-2xl bg-destructive/5 border-none shadow-none text-center font-black tracking-widest text-destructive" placeholder="RESET" value={resetConfirm} onChange={e => setResetConfirm(e.target.value)} />
                <div className="flex gap-3">
                   <Button variant="outline" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px]" onClick={() => setResetDialogOpen(false)}>Abortar</Button>
                   <Button variant="destructive" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-destructive/20" disabled={resetConfirm !== 'RESET'} onClick={handleResetRequest}>Proceder</Button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Step-up del borrado total (v4.9.0, PG-25 — auditoría 2026-11-28):
          segundo factor de confirmación — código de un solo uso que el
          servidor devuelve y el usuario re-introduce, además del "RESET"
          textual. Un token robado no ve esta pantalla. */}
      <AnimatePresence>
        {resetStepUp && (
          <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-6 backdrop-blur-md" onClick={() => setResetStepUp(null)}>
             <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="w-full max-w-sm glass-card p-8 rounded-[3rem] space-y-6 text-center border-white/10" onClick={e => e.stopPropagation()}>
                <div className="size-16 rounded-full bg-destructive/10 flex items-center justify-center text-destructive mx-auto">
                   <Trash2 className="size-8" />
                </div>
                <div className="space-y-2">
                   <h3 className="text-xl font-black uppercase tracking-tight">Última Confirmación</h3>
                   <p className="text-xs text-muted-foreground font-bold leading-relaxed">
                     Re-introduce el código para eliminar TODO el palomar. Esta acción es irreversible. El código caduca en 10 minutos.
                   </p>
                   <div className="py-3 bg-muted/30 rounded-2xl">
                     <p className="text-[9px] text-muted-foreground/70 font-bold uppercase tracking-[0.2em] mb-1">Tu código de confirmación</p>
                     <p className="text-3xl font-black tracking-[0.3em] text-destructive">{resetStepUp.code}</p>
                   </div>
                </div>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  className="h-14 rounded-2xl bg-destructive/5 border-none shadow-none text-center font-black tracking-[0.3em] text-2xl text-destructive"
                  placeholder="······"
                  value={resetStepUp.input}
                  onChange={e => setResetStepUp({ ...resetStepUp, input: e.target.value.replace(/\D/g, '').slice(0, 6), error: '' })}
                />
                {resetStepUp.error && (
                  <p className="text-[10px] text-destructive font-black uppercase tracking-widest">{resetStepUp.error}</p>
                )}
                <div className="flex gap-3">
                   <Button variant="outline" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px]" onClick={() => setResetStepUp(null)}>Cancelar</Button>
                   <Button variant="destructive" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-destructive/20" disabled={resetStepUp.input.length !== 6} onClick={handleReset}>Borrar todo</Button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Step-up del export (v4.3.14, P1-07 3ª verificación): código de
          un solo uso que el servidor devuelve y el usuario re-introduce —
          un token robado no ve esta pantalla. Mismo patrón del RESET. */}
      <AnimatePresence>
        {stepUp && (
          <div className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-6 backdrop-blur-md" onClick={() => setStepUp(null)}>
             <motion.div initial={{ scale: 0.9, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} exit={{ scale: 0.9, opacity: 0 }} className="w-full max-w-sm glass-card p-8 rounded-[3rem] space-y-6 text-center border-white/10" onClick={e => e.stopPropagation()}>
                <div className="size-16 rounded-full bg-primary/10 flex items-center justify-center text-primary mx-auto">
                   <CloudDownload className="size-8" />
                </div>
                <div className="space-y-2">
                   <h3 className="text-xl font-black uppercase tracking-tight">Confirmar Exportación</h3>
                   <p className="text-xs text-muted-foreground font-bold leading-relaxed">
                     Para descargar tu respaldo completo, re-introduce el código de confirmación. Caduca en 10 minutos.
                   </p>
                   <div className="py-3 bg-muted/30 rounded-2xl">
                     <p className="text-[9px] text-muted-foreground/70 font-bold uppercase tracking-[0.2em] mb-1">Tu código de confirmación</p>
                     <p className="text-3xl font-black tracking-[0.3em] text-primary">{stepUp.code}</p>
                   </div>
                   <p className="text-[9px] text-muted-foreground/60 font-bold leading-relaxed">
                     El código se muestra solo en esta pantalla: la exportación exige confirmarlo, de modo que una sesión iniciada en otro dispositivo no puede descargar tus datos sin que tú lo confirmes aquí.
                   </p>
                </div>
                <Input
                  inputMode="numeric"
                  maxLength={6}
                  className="h-14 rounded-2xl bg-primary/5 border-none shadow-none text-center font-black tracking-[0.3em] text-2xl"
                  placeholder="······"
                  value={stepUp.input}
                  onChange={e => setStepUp({ ...stepUp, input: e.target.value.replace(/\D/g, '').slice(0, 6), error: '' })}
                />
                {stepUp.error && (
                  <p className="text-[10px] text-destructive font-black uppercase tracking-widest">{stepUp.error}</p>
                )}
                <div className="flex gap-3">
                   <Button variant="outline" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px]" onClick={() => setStepUp(null)}>Cancelar</Button>
                   <Button className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-primary/20" disabled={stepUp.input.length !== 6 || exporting} onClick={handleExportConfirm}>
                     {exporting ? 'Generando…' : 'Descargar respaldo'}
                   </Button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
