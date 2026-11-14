// ============================================
// CONFIGURACIÓN "STATIFY ALPHA" - PalomaGest
// Centro de control premium para tu palomar.
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Settings,
  User,
  Palette,
  List,
  BookOpen,
  Download,
  Upload,
  Info,
  ChevronRight,
  ChevronDown,
  Moon,
  Sun,
  FileText,
  Trash2,
  Plus,
  X,
  Sparkles,
  Code2,
  Globe,
  Zap,
  History,
  Save,
  Check,
  ShieldAlert,
  CloudUpload,
  CloudDownload,
  Database,
  Building2,
  MapPin,
  Github,
  Monitor,
  RefreshCw,
  Loader2,
  Camera,
  Feather,
  CloudSun,
  Package,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { useTheme } from 'next-themes';
import { APP_VERSION } from '@/lib/version';
import { useAppStore } from '@/store/app-store';
import { useAuth } from '@/components/providers/AuthProvider';
// F5+F6: sección "Vincular sesión" — solo visible dentro de la
// mini-app de QvaPay (el componente devuelve null en otras plataformas).
// El código lo puede pedir la web, la APK o la mini-app de Telegram.
import { QvaPayWebLinkCard } from './QvaPayWebLinkCard';
import { useTelegram } from '@/components/providers/TelegramProvider';
import { toast } from 'sonner';
import { useOfflineSync } from '@/lib/offline-queue';
import { apiFetch } from '@/lib/api';
import { optimizedImageUrl } from '@/lib/image-url';
import { getProfileMirror, syncMutate } from '@/lib/sync/engine';
import { getCatalogValues, catalogCreate, catalogDelete, type CatalogListType } from '@/lib/sync/catalog';

// ============================================
// Config
// ============================================
const CHANGELOG = [
  { version: 'v4.1.0', date: '07/09/2026', changes: 'Modo Offline para los contornos: catálogos y perfil del palomar editables sin conexión, onboarding 100% offline, calendario de tratamientos y baja de pacientes offline, competiciones/rankings/mercado en lectura con caché de 24 h. 158 tests automáticos.' },
  { version: 'v4.0.0', date: '06/09/2026', changes: 'Nueva generación: flujo de alta correcto (cuenta con correo/Google/Telegram primero, configuración del palomar después, con logo elegido por el usuario), barra inferior flotante + hoja Más en web/PWA (drawer solo en APK y Telegram), landing renovado, Configuración reorganizada con color por lista y administración también por email. 136 tests automáticos.' },
  { version: 'v3.10.0', date: '06/09/2026', changes: 'Cuentas con Google: botón "Continuar con Google" en el login (crea cuenta o entra sin contraseña; vincula tu cuenta email existente conservando la contraseña). Edición y borrado de capturas sin conexión, historial de éxitos por palomo instantáneo desde la copia local. 131 tests automáticos.' },
  { version: 'v3.9.0', date: '06/09/2026', changes: 'Modo Offline COMPLETO: Tratamientos (alta con pacientes y cierre de ciclo), Reproducción (cruces, evolución de fases, fallidas y pichones) y Compra-Venta (compras/ventas de palomas y artículos con balance local) funcionan sin conexión. Las reglas de negocio se validan al sincronizar. 118 tests automáticos.' },
  { version: 'v3.8.0', date: '06/09/2026', changes: 'Modo Offline: consulta de palomas y capturas sin conexión, registro de capturas en campo, edición y baja offline, sincronización bidireccional automática e idempotente al reconectar, panel de sync en Configuración.' },
  { version: 'v3.7.0', date: '05/09/2026', changes: 'Auditoría de seguridad en 5 fases: autenticación en todas las rutas API, anti fuerza bruta en el login, sesiones revocables, 8 cabeceras de seguridad y rate limit global. Monitorización Sentry, FIX MiniApp de Telegram, migración a Prisma 7 y 26 correcciones de renderizado.' },
  { version: 'v3.6.2', date: '01/09/2026', changes: 'FIX Android: el botón de retroceso del sistema ahora retrocede a la pantalla anterior en vez de cerrar la app. Cierra el menú lateral si está abierto y en la pantalla principal sale con doble pulsación.' },
  { version: 'v3.6.1', date: '01/09/2026', changes: 'FIX Android: "Registro no encontrado" al abrir capturas de un palomo (auth y URL del backend), chips de rol/estado ya no se recortan en el perfil. Icono oficial de la APK unificado en web, PWA y Telegram.' },
  { version: 'v3.6.0', date: '31/08/2026', changes: 'Auto-actualización de la APK: comprobación contra GitHub Releases al iniciar, dialog Actualizar/Después, descarga con progreso e instalación nativa. Botón de comprobación manual en Configuración.' },
  { version: 'v3.5.3', date: '30/08/2026', changes: 'Nuevo icono de la app, fix safe-area Android (barras del sistema), landing con descarga APK directa, migraciones Prisma formales.' },
  { version: 'v3.5.2', date: '30/08/2026', changes: 'Endurecimiento de seguridad: auth en rutas expuestas, rate limiting, cron protegidos. FIX subida de fotos y licencias Stars. Código muerto eliminado.' },
  { version: 'v3.5.1', date: '17/08/2026', changes: 'Mercado: vinculación de palomas del palomar, baja automática al vender. Dialog de actualización en cada release. Progreso mensual rediseñado. Podio adaptativo.' },
  { version: 'v3.5.0', date: '16/08/2026', changes: 'Plataforma Social: Competiciones globales, Rankings de capturas, Mercado común, Sistema de puntos canjeables por licencia. Dialog de actualización automática.' },
  { version: 'v3.4.0', date: '15/08/2026', changes: 'Bottom Navigation Bar, Pull-to-refresh, Haptic feedback APK, Búsqueda global de palomas (Ctrl+K), Cola offline, Skeletons premium.' },
  { version: 'v3.3.0', date: '15/08/2026', changes: 'Aurora Synthwave completo en todas las pantallas. Cards holográficas, Drawer con color por módulo, Charts neón, Toasts premium.' },
  { version: 'v3.2.0', date: '14/08/2026', changes: 'Rediseño Aurora Synthwave: paleta neón magenta/cian/violeta, fondos aurora boreal, efectos holo-border y glow neón.' },
  { version: 'v3.1.0', date: '14/08/2026', changes: 'Command Palette (Ctrl+K), Responsive desktop/tablet, 18 efectos CSS premium, contadores animados.' },
  { version: 'v3.0.0', date: '13/08/2026', changes: 'Migración a PWA, Landing ultramoderna, Notificaciones automáticas, Pago Telegram Stars, Rate limiting, Testing Vitest, Capacitor APK.' },
  { version: 'v2.1.0', date: '12/04/2026', changes: 'App original con Tauri: 9 módulos, genealogía, reproducción, tratamientos, capturas, finanzas, estadísticas, licencias.' },
];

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

// ============================================
// Componente Principal
// ============================================
export function ConfiguracionScreen() {
  const { theme, setTheme } = useTheme();
  const { setTipsCompleted, setUserData, userData, setRegistered, setLicenseStatus, navigate } = useAppStore();
  const { user } = useAuth();
  const telegram = useTelegram();

  // ============================================
  // Verificación de admin via backend (segura)
  // El ID del admin está en la variable de entorno ADMIN_TELEGRAM_ID
  // de Vercel y nunca se expone al cliente.
  // ============================================
  const [isAdmin, setIsAdmin] = useState(false);

  useEffect(() => {
    async function checkAdmin() {
      try {
        const res = await apiFetch('/api/auth/admin-check');
        if (res.ok) {
          const data = await res.json();
          setIsAdmin(data.isAdmin === true);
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
      const reader = new FileReader();
      const base64 = await new Promise<string>((resolve, reject) => {
        reader.onloadend = () => resolve(reader.result as string);
        reader.onerror = () => reject(new Error('read-error'));
        reader.readAsDataURL(file);
      });
      const res = await apiFetch('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: base64, filename: `loft-${Date.now()}` }),
      });
      if (res.ok) {
        const data = await res.json();
        setLogoUrl(data.url);
        setUserData({ loftPhoto: data.url });
        toast.success('Logo del palomar actualizado');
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
  const [activeTab, setActiveTab] = useState<'profile' | 'lists' | 'appearance' | 'system'>('profile');

  // Diálogos
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');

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
    try {
      const res = await apiFetch(`/api/configurable-lists?type=${key}`);
      if (res.ok) {
        const data = await res.json();
        setLists(prev => ({ ...prev, [key]: data }));
      }
    } finally { setLoadingLists(prev => ({ ...prev, [key]: false })); }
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

  const handleReset = async () => {
    try {
      const res = await apiFetch('/api/settings/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'RESET' }),
      });
      if (res.ok) {
        toast.success('Todos los datos han sido eliminados');
        // Limpiar store local
        setUserData({ loftName: null, username: '', loftPhoto: null, location: null });
        setRegistered(false);
        setTipsCompleted(false);
        setLicenseStatus(false, null, null, false, undefined);
        // Cerrar diálogo y navegar
        setResetDialogOpen(false);
        navigate('splash');
      } else {
        const errorData = await res.json();
        toast.error(errorData.error || 'Error al reiniciar datos');
      }
    } catch (error) {
      toast.error('Error de conexión al servidor');
    }
  };

  const handleExport = async () => {
    const res = await apiFetch('/api/settings/export', { method: 'POST' });
    if (res.ok) {
      const data = await res.json();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `palomagest-backup.json`;
      a.click();
      toast.success('Exportación completada');
    }
  };

  const isDark = theme === 'dark';

  return (
    <div className="min-h-screen relative pb-32">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Header Premium */}
      <div className="relative px-5 pt-8 pb-12 overflow-hidden">
        <div className="absolute top-0 right-0 size-64 bg-primary/5 rounded-full blur-3xl -mr-32 -mt-32" />
        <div className="relative z-10 flex items-center justify-between mb-8">
           <div className="flex items-center gap-3">
              <div className="size-12 rounded-2xl bg-primary flex items-center justify-center shadow-lg shadow-primary/20">
                 <Settings className="size-6 text-white" />
              </div>
              <div>
                 <h1 className="text-2xl font-black tracking-tighter uppercase">Panel Control</h1>
                 <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground opacity-50">Configuración Global</p>
              </div>
           </div>
           <div className="flex items-center gap-2">
              <Badge variant="outline" className="text-[8px] font-black tracking-widest uppercase border-primary/20 text-primary">v2.1 Prime</Badge>
           </div>
        </div>

        {/* User Card */}
        <motion.div 
          initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
          className="glass-card p-5 rounded-[2.5rem] flex items-center gap-5 border border-white/10 shadow-2xl"
        >
           <div className="size-20 rounded-3xl overflow-hidden bg-gradient-to-br from-primary to-secondary p-1 shadow-lg">
              {userData?.loftPhoto ? (
                <img src={optimizedImageUrl(userData.loftPhoto, 200) ?? undefined} className="size-full object-cover rounded-[1.4rem]" alt="" />
              ) : (
                <div className="size-full bg-background/20 backdrop-blur-md rounded-[1.4rem] flex items-center justify-center">
                   <User className="size-8 text-white/50" />
                </div>
              )}
           </div>
           <div className="flex-1 min-w-0">
              <h2 className="text-lg font-black tracking-tight truncate leading-tight uppercase">{userData?.loftName || 'Mi Palomar'}</h2>
              <p className="text-xs font-bold text-muted-foreground truncate">{userData?.username || 'Usuario'}</p>
              <div className="flex items-center gap-2 mt-2">
                 <div className="flex items-center gap-1 bg-primary/10 px-2 py-0.5 rounded-full transform scale-90 origin-left">
                    <div className="size-1.5 bg-primary rounded-full" />
                    <span className="text-[9px] font-black text-primary uppercase tracking-widest">Cuenta Activa</span>
                 </div>
              </div>
           </div>
        </motion.div>
      </div>

      {/* Grid de Secciones */}
      <div className="px-5 grid grid-cols-2 gap-3 mb-8">
         {[
           { id: 'profile', label: 'Mi Perfil', icon: User, color: 'text-blue-500', bg: 'bg-blue-500/10' },
           { id: 'lists', label: 'Listas', icon: List, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
           { id: 'appearance', label: 'Diseño', icon: Palette, color: 'text-pink-500', bg: 'bg-pink-500/10' },
           { id: 'system', label: 'Sistema', icon: Zap, color: 'text-amber-500', bg: 'bg-amber-500/10' }
         ].map(tab => (
           <motion.button
             key={tab.id}
             whileTap={{ scale: 0.95 }}
             onClick={() => setActiveTab(tab.id as any)}
             className={`flex flex-col items-center justify-center p-6 rounded-[2rem] border-2 transition-all gap-3 ${
               activeTab === tab.id ? 'border-primary bg-primary/5 shadow-inner' : 'glass-card border-transparent'
             }`}
           >
              <div className={`size-12 rounded-2xl ${tab.bg} flex items-center justify-center ${tab.color}`}>
                 <tab.icon className="size-6" />
              </div>
              <span className={`text-[10px] font-black uppercase tracking-widest ${activeTab === tab.id ? 'text-primary' : 'text-muted-foreground'}`}>
                {tab.label}
              </span>
           </motion.button>
         ))}
      </div>

      {/* Contenido Dinámico */}
      <div className="px-5">
         <AnimatePresence mode="wait">
            {activeTab === 'profile' && (
              <motion.div key="profile" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 <div className="glass-card p-6 rounded-[2rem] space-y-6">
                    {/* Logo del palomar (v4.0.0): elegido por el usuario */}
                    <div className="flex flex-col items-center gap-3 pb-2">
                      <label className="relative group cursor-pointer" aria-label="Cambiar logo del palomar">
                        <input type="file" accept="image/*" className="hidden" onChange={handleLogoChange} />
                        <div className="size-24 rounded-3xl overflow-hidden bg-gradient-to-br from-primary to-secondary p-1 shadow-lg shadow-primary/20 transition-transform group-hover:scale-105">
                          {(logoPreview || logoUrl) ? (
                            <img src={optimizedImageUrl(logoPreview || logoUrl, 200) ?? undefined} alt="Logo" className="size-full object-cover rounded-[1.4rem]" />
                          ) : uploadingLogo ? (
                            <div className="size-full bg-background/20 backdrop-blur-md rounded-[1.4rem] flex items-center justify-center">
                              <Loader2 className="size-7 animate-spin text-white/70" />
                            </div>
                          ) : (
                            <div className="size-full bg-background/20 backdrop-blur-md rounded-[1.4rem] flex items-center justify-center">
                              <Camera className="size-7 text-white/60" />
                            </div>
                          )}
                        </div>
                        <div className="absolute bottom-0 right-0 size-7 rounded-xl bg-primary text-white flex items-center justify-center shadow-lg border-2 border-background">
                          <Camera className="size-3.5" />
                        </div>
                      </label>
                      <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground text-center">
                        {uploadingLogo ? 'Subiendo logo…' : 'Toca para cambiar el logo de tu palomar'}
                      </p>
                    </div>

                    <div className="space-y-4">
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Nombre Palomar</Label>
                          <div className="relative group">
                             <Building2 className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold" value={loftName} onChange={e => setLoftName(e.target.value)} />
                          </div>
                       </div>
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Tu Nombre</Label>
                          <div className="relative group">
                             <User className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold" value={username} onChange={e => setUsername(e.target.value)} />
                          </div>
                       </div>
                       <div className="space-y-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest ml-1 opacity-50">Ubicación</Label>
                          <div className="relative group">
                             <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground opacity-50 group-focus-within:text-primary transition-colors" />
                             <Input className="h-14 pl-12 rounded-2xl bg-background/50 border-none shadow-sm font-bold" value={location} onChange={e => setLocation(e.target.value)} />
                          </div>
                       </div>
                    </div>
                    <Button className="w-full btn-auto h-14 rounded-2xl bg-primary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/20 group" onClick={handleSaveProfile} disabled={saving}>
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
                   <div key={lt.key} className="glass-card p-6 rounded-[2rem] space-y-4"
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
                           className="h-12 rounded-xl bg-background/50 border-none shadow-sm text-xs font-bold" 
                           placeholder={`Nuevo ${lt.label.toLowerCase()}...`}
                           value={newItemTexts[lt.key] || ''}
                           onChange={e => setNewItemTexts(prev => ({ ...prev, [lt.key]: e.target.value }))}
                           style={{ color: 'var(--foreground)' }}
                         />
                         <Button size="icon" className="size-12 rounded-xl"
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

            {activeTab === 'appearance' && (
              <motion.div key="appearance" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
                 <div className="glass-card p-6 rounded-[2.5rem] space-y-6">
                    <div className="flex items-center justify-between p-4 rounded-2xl bg-muted/10 border border-white/5">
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
                    <div className="flex items-center justify-between p-4 rounded-2xl bg-muted/10 border border-white/5 opacity-50">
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

                 <div className="glass-card p-6 rounded-[2.5rem] space-y-4">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-2">Historial Cambios</h3>
                    <div className="space-y-3">
                       {CHANGELOG.map(entry => (
                         <div key={entry.version} className="p-3 rounded-2xl bg-muted/10 flex items-start gap-3">
                            <Badge className="bg-primary/10 text-primary border-none text-[8px] font-black tracking-widest uppercase">{entry.version}</Badge>
                            <div className="min-w-0">
                               <p className="text-[11px] font-bold leading-tight">{entry.changes}</p>
                               <p className="text-[8px] font-black uppercase opacity-30 mt-1">{entry.date}</p>
                            </div>
                         </div>
                       ))}
                    </div>
                 </div>
              </motion.div>
            )}

            {activeTab === 'system' && (
              <motion.div key="system" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
                 {/* F5: canjear códigos de vinculación web/APK (solo mini-app) */}
                 <QvaPayWebLinkCard />

                 <div className="grid grid-cols-2 gap-3">
                    <Button variant="outline" className="h-32 rounded-[2rem] flex flex-col gap-2" onClick={handleExport}>
                       <CloudDownload className="size-6 text-primary" />
                       <span className="text-[10px] font-black uppercase">Respaldo</span>
                    </Button>
                    <Button variant="outline" className="h-32 rounded-[2rem] flex flex-col gap-2">
                       <CloudUpload className="size-6 text-cyan-500" />
                       <span className="text-[10px] font-black uppercase">Restaurar</span>
                    </Button>
                 </div>

                 <div className="glass-card p-6 rounded-[2.5rem] space-y-4">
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
                      className="w-full btn-auto h-12 rounded-2xl bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white font-black uppercase tracking-widest text-[10px] transition-all"
                    >
                      {checkingUpdate ? (
                        <><Loader2 className="size-4 mr-2 animate-spin" /> Comprobando...</>
                      ) : (
                        <><Sparkles className="size-4 mr-2" /> Comprobar actualizaciones</>
                      )}
                    </Button>
                 </div>

                 <div className="glass-card p-6 rounded-[2.5rem] space-y-4">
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
                    <Button
                      onClick={handleSyncNow}
                      disabled={!online || syncing || syncNow}
                      className="w-full btn-auto h-12 rounded-2xl bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white font-black uppercase tracking-widest text-[10px] transition-all"
                    >
                      {(syncing || syncNow) ? (
                        <><Loader2 className="size-4 mr-2 animate-spin" /> Sincronizando...</>
                      ) : (
                        <><RefreshCw className="size-4 mr-2" /> Sincronizar ahora</>
                      )}
                    </Button>
                 </div>

                 <div className="glass-card p-6 rounded-[2.5rem] space-y-4">
                    <h3 className="text-[10px] font-black uppercase tracking-[0.2em] opacity-30 ml-2">Desarrollador</h3>
                    <div className="flex items-center gap-4 p-4 rounded-[1.5rem] bg-background/40">
                       <div className="size-12 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white font-black text-xl">R</div>
                       <div className="flex-1">
                          <p className="text-sm font-black tracking-tight leading-none uppercase">Reidell Alcantara</p>
                          <p className="text-[9px] font-bold text-muted-foreground uppercase mt-1 opacity-70">Project Architect</p>
                       </div>
                       <motion.button whileTap={{ scale: 0.9 }} className="size-10 rounded-xl bg-muted/50 flex items-center justify-center">
                          <Github className="size-5" />
                       </motion.button>
                    </div>
                 </div>

                 {isAdmin && (
                    <div className="glass-card p-6 rounded-[2.5rem] border-primary/20 space-y-4">
                       <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-primary ml-2">Modo Dios</h3>
                       <Button onClick={() => navigate('admin')} className="w-full btn-auto h-14 rounded-2xl bg-primary text-white font-black uppercase tracking-widest text-[11px] shadow-xl shadow-primary/20">
                          Acceder al Panel Admin
                       </Button>
                    </div>
                 )}

                 <div className="p-6 rounded-[2.5rem] bg-destructive/5 border border-destructive/10 space-y-4">
                    <div className="flex items-center gap-3">
                       <div className="size-10 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center">
                          <ShieldAlert className="size-5" />
                       </div>
                       <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-destructive">Nivel de Seguridad</h3>
                    </div>
                    <p className="text-[10px] font-bold text-destructive/60 italic">Cuidado: Las acciones de esta sección eliminan datos de forma permanente en el ecosistema PalomaGest.</p>
                    <Button variant="destructive" className="w-full h-12 rounded-2xl text-[10px] font-black uppercase tracking-widest bg-destructive/10 border-none text-destructive hover:bg-destructive hover:text-white transition-all shadow-none" onClick={() => setResetDialogOpen(true)}>
                       Borrar Todo el Palomar
                    </Button>
                 </div>
              </motion.div>
            )}
         </AnimatePresence>
      </div>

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
                </div>
                <Input className="h-14 rounded-2xl bg-destructive/5 border-none shadow-none text-center font-black tracking-widest text-destructive" placeholder="RESET" value={resetConfirm} onChange={e => setResetConfirm(e.target.value)} />
                <div className="flex gap-3">
                   <Button variant="outline" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px]" onClick={() => setResetDialogOpen(false)}>Abortar</Button>
                   <Button variant="destructive" className="flex-1 h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-destructive/20" disabled={resetConfirm !== 'RESET'} onClick={handleReset}>Proceder</Button>
                </div>
             </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
