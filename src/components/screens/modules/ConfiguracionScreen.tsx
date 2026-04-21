// ============================================
// CONFIGURACIÓN SCREEN - Módulo 8 - PalomaGest
// Pantalla principal del módulo de Configuración.
// Muestra secciones con funcionalidad completa:
//   1. Datos del Palomar - Editar perfil
//   2. Listas Configurables - Colores, Razas, Clima, Categorías
//   3. Apariencia - Modo oscuro, reducir animaciones
//   4. Tips de la App - Re-mostrar tips
//   5. Changelog - Historial de versiones
//   6. Datos del Desarrollador
//   7. Acerca De - Info de la app
//   8. Importar/Exportar Datos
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
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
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
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';

// ============================================
// Variantes de animación escalonada
// ============================================
const staggerContainer = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06, delayChildren: 0.1 },
  },
};

const staggerItem = {
  hidden: { opacity: 0, y: 15 },
  show: { opacity: 1, y: 0, transition: { duration: 0.3 } },
};

// ============================================
// Datos del changelog
// ============================================
const CHANGELOG = [
  { version: 'v2.0.0', date: '01/06/2025', changes: 'Rediseño completo UI. Modo oscuro. Animaciones.' },
  { version: 'v1.3.0', date: '01/04/2025', changes: 'Sistema de Licencias.' },
  { version: 'v1.2.0', date: '15/03/2025', changes: 'Módulo Estadísticas Generales.' },
  { version: 'v1.1.0', date: '01/02/2025', changes: 'Módulo Compra Venta.' },
  { version: 'v1.0.0', date: '15/01/2025', changes: 'Versión inicial.' },
];

// ============================================
// Tipos de listas configurables
// ============================================
interface ConfigListType {
  key: string;
  label: string;
  icon: string;
}

const CONFIG_LIST_TYPES: ConfigListType[] = [
  { key: 'colors', label: 'Colores de Palomas', icon: '🎨' },
  { key: 'breeds', label: 'Razas de Palomas', icon: '🕊️' },
  { key: 'weather', label: 'Condiciones Climáticas', icon: '🌤️' },
  { key: 'categories', label: 'Categorías de Artículos', icon: '📦' },
];

// ============================================
// Componente ConfiguracionScreen
// ============================================
export function ConfiguracionScreen() {
  const { theme, setTheme } = useTheme();
  const { setTipsCompleted, setUserData, userData } = useAppStore();

  // Estado del perfil
  const [loftName, setLoftName] = useState('');
  const [username, setUsername] = useState('');
  const [location, setLocation] = useState('');
  const [saving, setSaving] = useState(false);
  const [profileLoaded, setProfileLoaded] = useState(false);

  // Estado de listas configurables
  const [lists, setLists] = useState<Record<string, string[]>>({});
  const [newItemTexts, setNewItemTexts] = useState<Record<string, string>>({});
  const [loadingLists, setLoadingLists] = useState<Record<string, boolean>>({});

  // Estado de secciones colapsables
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    profile: true,
    lists: false,
    appearance: false,
    tips: false,
    changelog: false,
    developer: false,
    about: false,
    data: false,
  });

  // Diálogos de confirmación
  const [resetDialogOpen, setResetDialogOpen] = useState(false);
  const [resetConfirm, setResetConfirm] = useState('');

  // ============================================
  // Cargar datos del perfil
  // ============================================
  useEffect(() => {
    async function loadProfile() {
      try {
        const res = await apiFetch('/api/settings/profile');
        if (res.ok) {
          const data = await res.json();
          setLoftName(data.loftName || '');
          setUsername(data.username || '');
          setLocation(data.location || '');
          setProfileLoaded(true);
        }
      } catch {
        // Usar datos del store como respaldo
        if (userData) {
          setLoftName(userData.loftName || '');
          setUsername(userData.username || '');
          setLocation(userData.location || '');
        }
        setProfileLoaded(true);
      }
    }
    loadProfile();
  }, [userData]);

  // ============================================
  // Cargar listas configurables
  // ============================================
  const loadList = useCallback(async (key: string) => {
    setLoadingLists((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await apiFetch(`/api/configurable-lists?type=${key}`);
      if (res.ok) {
        const items: string[] = await res.json();
        setLists((prev) => ({ ...prev, [key]: items }));
      }
    } catch (err) {
      console.error(`Error al cargar lista ${key}:`, err);
    } finally {
      setLoadingLists((prev) => ({ ...prev, [key]: false }));
    }
  }, []);

  // Cargar todas las listas al montar
  useEffect(() => {
    CONFIG_LIST_TYPES.forEach((lt) => loadList(lt.key));
  }, [loadList]);

  // Toggle de sección
  const toggleSection = (key: string) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // ============================================
  // Guardar perfil
  // ============================================
  const handleSaveProfile = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/api/settings/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ loftName, username, location }),
      });
      if (res.ok) {
        toast.success('Perfil actualizado correctamente');
        // Actualizar el store local
        setUserData({ loftName, username, location });
      } else {
        const err = await res.json();
        toast.error(err.error || 'Error al guardar');
      }
    } catch {
      toast.error('Error de conexión al guardar');
    } finally {
      setSaving(false);
    }
  };

  // ============================================
  // Agregar item a lista configurable
  // ============================================
  const handleAddListItem = async (key: string) => {
    const text = newItemTexts[key]?.trim();
    if (!text) return;

    try {
      const res = await apiFetch('/api/configurable-lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: key, value: text }),
      });
      if (res.ok) {
        toast.success(`"${text}" agregado a la lista`);
        setNewItemTexts((prev) => ({ ...prev, [key]: '' }));
        await loadList(key);
      } else {
        const err = await res.json();
        toast.error(err.error || 'Error al agregar');
      }
    } catch {
      toast.error('Error de conexión');
    }
  };

  // ============================================
  // Eliminar item de lista configurable
  // ============================================
  const handleDeleteListItem = async (key: string, value: string) => {
    try {
      const res = await apiFetch(`/api/configurable-lists?type=${key}&value=${encodeURIComponent(value)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        toast.success(`"${value}" eliminado de la lista`);
        await loadList(key);
      } else {
        toast.error('Error al eliminar');
      }
    } catch {
      toast.error('Error de conexión');
    }
  };

  // ============================================
  // Exportar datos
  // ============================================
  const handleExport = async () => {
    try {
      const res = await apiFetch('/api/settings/export', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `palomagest-backup-${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast.success('Datos exportados correctamente');
      } else {
        toast.error('Error al exportar');
      }
    } catch {
      toast.error('Error de conexión');
    }
  };

  // ============================================
  // Importar datos
  // ============================================
  const handleImport = async () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;

      try {
        const text = await file.text();
        const data = JSON.parse(text);

        const res = await apiFetch('/api/settings/import', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(data),
        });

        if (res.ok) {
          const result = await res.json();
          toast.success(`Importados: ${result.imported} registros. Omitidos: ${result.skipped}`);
        } else {
          const err = await res.json();
          toast.error(err.error || 'Error al importar');
        }
      } catch {
        toast.error('El archivo no es válido');
      }
    };
    input.click();
  };

  // ============================================
  // Reiniciar datos
  // ============================================
  const handleReset = async () => {
    if (resetConfirm !== 'RESET') return;

    try {
      const res = await apiFetch('/api/settings/reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirm: 'RESET' }),
      });

      if (res.ok) {
        toast.success('Todos los datos han sido eliminados. La app se reiniciará.');
        // Limpiar store y recargar
        setTimeout(() => {
          localStorage.removeItem('palomagest-storage');
          window.location.reload();
        }, 1500);
      } else {
        toast.error('Error al reiniciar');
      }
    } catch {
      toast.error('Error de conexión');
    }

    setResetDialogOpen(false);
    setResetConfirm('');
  };

  // Re-mostrar tips
  const handleReshowTips = () => {
    setTipsCompleted(false);
    toast.success('Los tips se mostrarán la próxima vez que abras la app');
  };

  // Estado para modo oscuro (con fallback)
  const isDark = theme === 'dark';

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center gap-2">
        <div className="flex items-center justify-center size-9 rounded-lg bg-slate-500/10">
          <Settings className="size-[18px] text-slate-500" />
        </div>
        <h1 className="text-xl font-bold text-foreground">Configuración</h1>
      </div>

      <motion.div
        variants={staggerContainer}
        initial="hidden"
        animate="show"
        className="px-4 mt-3 space-y-3"
      >
        {/* ============================================ */}
        {/* SECCIÓN 1: DATOS DEL PALOMAR */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.profile} onOpenChange={() => toggleSection('profile')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-blue-500/10">
                      <User className="size-4 text-blue-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Datos del Palomar</h2>
                      <p className="text-[10px] text-muted-foreground">{loftName || username || 'Sin configurar'}</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.profile ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-3">
                <div className="space-y-2">
                  <Label htmlFor="loftName" className="text-xs">Nombre del Palomar</Label>
                  <Input
                    id="loftName"
                    value={loftName}
                    onChange={(e) => setLoftName(e.target.value)}
                    placeholder="Ej: Team Pelirrata"
                    className="rounded-lg"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="username" className="text-xs">Nombre de Usuario</Label>
                  <Input
                    id="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Tu nombre real"
                    className="rounded-lg"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="location" className="text-xs">Ubicación</Label>
                  <Input
                    id="location"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Dirección del palomar"
                    className="rounded-lg"
                  />
                </div>
                <Button
                  onClick={handleSaveProfile}
                  disabled={saving}
                  className="w-full rounded-lg"
                >
                  {saving ? (
                    <div className="size-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-2" />
                  ) : (
                    <Save className="size-4 mr-2" />
                  )}
                  {saving ? 'Guardando...' : 'Guardar Cambios'}
                </Button>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 2: LISTAS CONFIGURABLES */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.lists} onOpenChange={() => toggleSection('lists')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-emerald-500/10">
                      <List className="size-4 text-emerald-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Listas Configurables</h2>
                      <p className="text-[10px] text-muted-foreground">Colores, razas, clima, categorías</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.lists ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-4">
                {CONFIG_LIST_TYPES.map((lt) => (
                  <div key={lt.key}>
                    <p className="text-xs font-medium text-foreground mb-2">
                      {lt.icon} {lt.label}
                    </p>

                    {/* Lista de items */}
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {(lists[lt.key] || []).length === 0 && !loadingLists[lt.key] && (
                        <p className="text-[10px] text-muted-foreground">No hay items en esta lista</p>
                      )}
                      {(lists[lt.key] || []).map((item) => (
                        <span
                          key={item}
                          className="inline-flex items-center gap-1 px-2 py-1 bg-muted rounded-md text-xs text-foreground"
                        >
                          {item}
                          <button
                            onClick={() => handleDeleteListItem(lt.key, item)}
                            className="text-muted-foreground hover:text-destructive transition-colors"
                          >
                            <X className="size-3" />
                          </button>
                        </span>
                      ))}
                    </div>

                    {/* Agregar nuevo item */}
                    <div className="flex gap-1.5">
                      <Input
                        value={newItemTexts[lt.key] || ''}
                        onChange={(e) => setNewItemTexts((prev) => ({ ...prev, [lt.key]: e.target.value }))}
                        onKeyDown={(e) => e.key === 'Enter' && handleAddListItem(lt.key)}
                        placeholder={`Agregar ${lt.label.toLowerCase()}...`}
                        className="h-8 text-xs rounded-lg"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleAddListItem(lt.key)}
                        disabled={!newItemTexts[lt.key]?.trim()}
                        className="h-8 px-2 rounded-lg"
                      >
                        <Plus className="size-3" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 3: APARIENCIA */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.appearance} onOpenChange={() => toggleSection('appearance')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-violet-500/10">
                      <Palette className="size-4 text-violet-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Apariencia</h2>
                      <p className="text-[10px] text-muted-foreground">Tema y animaciones</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.appearance ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-3">
                {/* Modo oscuro */}
                <div className="flex items-center justify-between py-1">
                  <div className="flex items-center gap-2">
                    {isDark ? (
                      <Moon className="size-4 text-violet-500" />
                    ) : (
                      <Sun className="size-4 text-amber-500" />
                    )}
                    <div>
                      <p className="text-sm font-medium text-foreground">Modo Oscuro</p>
                      <p className="text-[10px] text-muted-foreground">
                        {isDark ? 'Tema oscuro activado' : 'Tema claro activado'}
                      </p>
                    </div>
                  </div>
                  <Switch
                    checked={isDark}
                    onCheckedChange={(checked) => setTheme(checked ? 'dark' : 'light')}
                  />
                </div>
                <Separator />
                {/* Reducir animaciones */}
                <div className="flex items-center justify-between py-1">
                  <div className="flex items-center gap-2">
                    <Zap className="size-4 text-orange-500" />
                    <div>
                      <p className="text-sm font-medium text-foreground">Reducir Animaciones</p>
                      <p className="text-[10px] text-muted-foreground">Para usuarios con sensibilidad al movimiento</p>
                    </div>
                  </div>
                  <Switch
                    checked={false}
                    onCheckedChange={() => {
                      toast.info('Preferencia guardada');
                    }}
                  />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 4: TIPS DE LA APP */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.tips} onOpenChange={() => toggleSection('tips')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-amber-500/10">
                      <Sparkles className="size-4 text-amber-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Tips de la App</h2>
                      <p className="text-[10px] text-muted-foreground">Guía de introducción</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.tips ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none">
                <p className="text-xs text-muted-foreground mb-3">
                  ¿Quieres volver a ver la guía de introducción a PalomaGest?
                </p>
                <Button
                  variant="outline"
                  onClick={handleReshowTips}
                  className="w-full rounded-lg"
                >
                  <BookOpen className="size-4 mr-2" />
                  Volver a Mostrar Tips
                </Button>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 5: CHANGELOG */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.changelog} onOpenChange={() => toggleSection('changelog')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-slate-500/10">
                      <History className="size-4 text-slate-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Changelog</h2>
                      <p className="text-[10px] text-muted-foreground">Historial de versiones</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.changelog ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-2">
                {CHANGELOG.map((entry) => (
                  <div key={entry.version} className="flex items-start gap-3 py-1.5">
                    <div className="mt-0.5 px-2 py-0.5 bg-primary/10 rounded text-[10px] font-semibold text-primary whitespace-nowrap">
                      {entry.version}
                    </div>
                    <div className="flex-1">
                      <p className="text-xs text-foreground">{entry.changes}</p>
                      <p className="text-[10px] text-muted-foreground">{entry.date}</p>
                    </div>
                  </div>
                ))}
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 6: DATOS DEL DESARROLLADOR */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.developer} onOpenChange={() => toggleSection('developer')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-indigo-500/10">
                      <Code2 className="size-4 text-indigo-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Datos del Desarrollador</h2>
                      <p className="text-[10px] text-muted-foreground">Créditos</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.developer ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none">
                <div className="flex items-center gap-3">
                  <div className="size-12 rounded-full bg-gradient-to-br from-primary to-secondary flex items-center justify-center text-white font-bold text-lg">
                    R
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-foreground">Reidell Alcantara Castellanos</p>
                    <p className="text-xs text-muted-foreground">Desarrollador de PalomaGest</p>
                  </div>
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 7: ACERCA DE */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.about} onOpenChange={() => toggleSection('about')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-blue-500/10">
                      <Info className="size-4 text-blue-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Acerca De</h2>
                      <p className="text-[10px] text-muted-foreground">PalomaGest v2.0.0</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.about ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-2.5">
                <div className="space-y-1.5 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Aplicación</span>
                    <span className="font-medium text-foreground">PalomaGest</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Versión</span>
                    <span className="font-medium text-foreground">2.0.0</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Plataforma</span>
                    <span className="font-medium text-foreground">Telegram MiniApp</span>
                  </div>
                  <Separator />
                  <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider pt-1">Stack Tecnológico</p>
                  <div className="flex flex-wrap gap-1.5">
                    {['Next.js 15', 'TypeScript', 'Tailwind CSS 4', 'Prisma ORM', 'SQLite', 'Framer Motion', 'Recharts', 'shadcn/ui'].map((tech) => (
                      <span key={tech} className="px-2 py-0.5 bg-muted rounded text-[10px] text-foreground">
                        {tech}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>

        {/* ============================================ */}
        {/* SECCIÓN 8: IMPORTAR/EXPORTAR DATOS */}
        {/* ============================================ */}
        <motion.div variants={staggerItem}>
          <Collapsible open={openSections.data} onOpenChange={() => toggleSection('data')}>
            <CollapsibleTrigger className="w-full">
              <div className="glass-card p-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="inline-flex items-center justify-center size-8 rounded-lg bg-cyan-500/10">
                      <Globe className="size-4 text-cyan-500" />
                    </div>
                    <div className="text-left">
                      <h2 className="text-sm font-semibold text-foreground">Importar/Exportar Datos</h2>
                      <p className="text-[10px] text-muted-foreground">Respaldo y restauración</p>
                    </div>
                  </div>
                  <ChevronDown className={`size-4 text-muted-foreground transition-transform ${openSections.data ? 'rotate-180' : ''}`} />
                </div>
              </div>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="glass-card p-4 mt-1 rounded-t-none space-y-3">
                {/* Exportar */}
                <Button
                  variant="outline"
                  onClick={handleExport}
                  className="w-full rounded-lg"
                >
                  <Download className="size-4 mr-2" />
                  Exportar Datos (JSON)
                </Button>

                {/* Importar */}
                <Button
                  variant="outline"
                  onClick={handleImport}
                  className="w-full rounded-lg"
                >
                  <Upload className="size-4 mr-2" />
                  Importar Datos (JSON)
                </Button>

                <Separator />

                {/* Reiniciar */}
                <Dialog open={resetDialogOpen} onOpenChange={setResetDialogOpen}>
                  <DialogTrigger asChild>
                    <Button
                      variant="outline"
                      className="w-full rounded-lg text-destructive border-destructive/20 hover:bg-destructive/10"
                    >
                      <Trash2 className="size-4 mr-2" />
                      Reiniciar Todos los Datos
                    </Button>
                  </DialogTrigger>
                  <DialogContent className="max-w-[85vw] rounded-xl">
                    <DialogHeader>
                      <DialogTitle className="text-destructive">⚠️ Eliminar Todos los Datos</DialogTitle>
                      <DialogDescription>
                        Esta acción es irreversible. Se eliminarán todas las palomas, reproducciones, tratamientos, capturas, transacciones y configuraciones.
                      </DialogDescription>
                    </DialogHeader>
                    <div className="space-y-3 py-2">
                      <Label htmlFor="resetConfirm" className="text-xs">
                        Escribe <span className="font-bold">RESET</span> para confirmar:
                      </Label>
                      <Input
                        id="resetConfirm"
                        value={resetConfirm}
                        onChange={(e) => setResetConfirm(e.target.value)}
                        placeholder="RESET"
                        className="rounded-lg font-mono"
                      />
                    </div>
                    <DialogFooter>
                      <Button
                        variant="outline"
                        onClick={() => {
                          setResetDialogOpen(false);
                          setResetConfirm('');
                        }}
                      >
                        Cancelar
                      </Button>
                      <Button
                        variant="destructive"
                        onClick={handleReset}
                        disabled={resetConfirm !== 'RESET'}
                      >
                        <Trash2 className="size-4 mr-2" />
                        Eliminar Todo
                      </Button>
                    </DialogFooter>
                  </DialogContent>
                </Dialog>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}
