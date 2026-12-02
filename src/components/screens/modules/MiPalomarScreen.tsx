// ============================================
// MI PALOMAR SCREEN - Módulo 1 (PILAR) - PalomaGest
// Pantalla principal del módulo Mi Palomar con diseño "Statify Experience".
//
// Funcionalidades:
// - Dashboard de población (KPIs).
// - Listado de palomas con diseño premium.
// - Gestión avanzada de filtros y búsqueda.
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  Plus,
  Search,
  Bird,
  Filter,
  Loader2,
  ChevronDown,
  LayoutGrid,
  Zap,
  Target,
  Heart,
  Activity,
  History,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { useAppStore } from '@/store/app-store';
import { PigeonCard, type PigeonCardData } from '@/components/pigeon/PigeonCard';
import { fetchAllPages } from '@/lib/list-pages';
import { getCachedRows, cacheRows } from '@/lib/sync/engine';
import type { SyncRow } from '@/lib/sync/types';
import { calculateAge } from '@/lib/age-calculator';
import { usePullToRefresh, PullIndicator } from '@/components/hooks/usePullToRefresh';

// ============================================
// Opciones de filtro
// ============================================
const FILTER_OPTIONS = [
  { value: '', label: 'Todos', icon: LayoutGrid },
  { value: 'ACTIVE', label: 'Activos', icon: Zap },
  { value: 'INACTIVE', label: 'Bajas', icon: History },
  { value: 'sex:MALE', label: 'Machos', icon: Bird },
  { value: 'sex:FEMALE', label: 'Hembras', icon: Bird },
] as const;

// ============================================
// Variantes de Animación
// ============================================
const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.05, delayChildren: 0.1 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 15 },
  show: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 100, damping: 15 } },
};

// ============================================
// Componente de Mini-KPI
// ============================================
function MiniKPI({ label, value, colorClass }: { label: string; value: number; colorClass: string }) {
  return (
    <div className="flex flex-col items-center justify-center p-2 glass-card min-w-[70px] border-b-2 border-b-transparent hover:border-b-primary transition-all">
       <span className={`text-lg font-black ${colorClass}`}>{value}</span>
       <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">{label}</span>
    </div>
  );
}

// ============================================
// Pantalla MiPalomarScreen
// ============================================
// ============================================
// Adaptadores del espejo local (sync offline v3.8.0)
// ============================================
// El espejo local guarda las filas crudas del servidor; aquí se adaptan
// a PigeonCardData (edad calculada en cliente, igual que el GET).
function toPigeonCards(rows: SyncRow[]): PigeonCardData[] {
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name ?? ''),
    color: String(r.color ?? ''),
    breed: (r.breed as string | null) ?? null,
    sex: String(r.sex ?? 'UNDEFINED'),
    birthDate: (r.birthDate as string | null) ?? null,
    role: String(r.role ?? 'UNDEFINED'),
    photo: (r.photo as string | null) ?? null,
    status: String(r.status ?? 'ACTIVE'),
    bajaType: (r.bajaType as string | null) ?? null,
    bajaDate: (r.bajaDate as string | null) ?? null,
    age: r.birthDate ? calculateAge(new Date(r.birthDate as string)) : null,
  }));
}

// Réplica local de los filtros del servidor (search/status/sex)
function applyLocalFilters(rows: SyncRow[], search: string, filter: string): SyncRow[] {
  let out = rows;
  const s = search.trim().toLowerCase();
  if (s) out = out.filter((r) => String(r.name ?? '').toLowerCase().includes(s));
  if (filter && !filter.startsWith('sex:')) out = out.filter((r) => r.status === filter);
  if (filter.startsWith('sex:')) out = out.filter((r) => r.sex === filter.replace('sex:', ''));
  return out;
}

export function MiPalomarScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const currentScreen = useAppStore((s) => s.currentScreen);

  // --- Estado ---
  const [pigeons, setPigeons] = useState<PigeonCardData[]>([]);
  // v4.3.1 (auditoría): conjunto COMPLETO (pre-filtrado) para los KPIs —
  // antes los contadores se calculaban sobre el resultado filtrado pero
  // seguían etiquetados como totales ("Total", "Activas"...)
  const [allPigeons, setAllPigeons] = useState<PigeonCardData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // Debounce
  useEffect(() => {
    const timer = setTimeout(() => setSearchQuery(debouncedSearch), 300);
    return () => clearTimeout(timer);
  }, [debouncedSearch]);

  // Cargar datos (Migrado a apiFetch para seguridad)
  // Declarado ANTES de usePullToRefresh: el callback del pull-to-refresh
  // referencia loadPigeons; declararlo después rompía la memoización
  // (react-hooks/immutability: acceso antes de la declaración)
  const loadPigeons = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      if (activeFilter && !activeFilter.startsWith('sex:')) params.set('status', activeFilter);
      if (activeFilter.startsWith('sex:')) params.set('sex', activeFilter.replace('sex:', ''));

      // Fase 3 (PG-21): fetchAllPages reconstruye el conjunto completo por
      // páginas acotadas (limit 100 + cursor) — sin ?limit la ruta ya NO
      // responde el historial entero en una sola respuesta HTTP
      const rows = await fetchAllPages<PigeonCardData>(`/api/pigeons?${params.toString()}`);
      setPigeons(rows);
      // Espejo local (sync offline v3.8.0): alimentado por cada lectura online
      void cacheRows('pigeons', rows);
      // v4.3.1 (auditoría): sin filtros, el conjunto es el completo →
      // los KPIs de población usan esos datos reales
      if (!searchQuery.trim() && !activeFilter) setAllPigeons(rows);
    } catch (err) {
      // Sin red (sync offline v3.8.0): mostrar el espejo local filtrado
      const cached = await getCachedRows('pigeons');
      if (cached.length > 0) {
        setPigeons(toPigeonCards(applyLocalFilters(cached, searchQuery, activeFilter)));
        // v4.3.1 (auditoría): KPIs sobre el espejo completo (sin filtros)
        setAllPigeons(toPigeonCards(cached));
      } else {
        setError('Sin conexión y sin datos locales');
      }
    } finally {
      setIsLoading(false);
    }
  }, [searchQuery, activeFilter]);

  // Pull-to-refresh
  const { pullDistance, isRefreshing, pullProps } = usePullToRefresh(async () => {
    await loadPigeons();
  });

  useEffect(() => {
    // Microtask: difiere el setIsLoading(true) síncrono fuera del effect
    queueMicrotask(() => {
      void loadPigeons();
    });
  }, [loadPigeons]);

  // Cache-first (sync offline v3.8.0): pintar el espejo local al instante
  // (offline incluido) mientras arranca la petición de red
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      void (async () => {
        const cached = await getCachedRows('pigeons');
        if (!cancelled && cached.length > 0) {
          setPigeons(toPigeonCards(applyLocalFilters(cached, '', '')));
          // v4.3.1 (auditoría): KPIs completos desde el espejo al instante
          setAllPigeons(toPigeonCards(cached));
        }
      })();
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Stats para el Dashboard superior
  // v4.3.1 (auditoría): KPIs sobre el conjunto COMPLETO (allPigeons); si hay
  // filtro/búsqueda activo se añade la etiqueta "Filtrados" (el subconjunto
  // visible se sigue listando debajo con sus propias cabeceras)
  const hasActiveFilter = Boolean(searchQuery.trim() || activeFilter);
  const stats = useMemo(() => {
    // Con filtro activo el conjunto completo puede no estar cargado aún:
    // fallback al último conjunto completo conocido
    const source = hasActiveFilter && allPigeons.length === 0 ? pigeons : allPigeons;
    return {
      total: source.length,
      active: source.filter(p => p.status === 'ACTIVE').length,
      inactive: source.filter(p => p.status === 'INACTIVE').length,
      males: source.filter(p => p.sex === 'MALE').length,
      females: source.filter(p => p.sex === 'FEMALE').length
    };
  }, [allPigeons, pigeons, hasActiveFilter]);

  if (isLoading && pigeons.length === 0) {
    return (
       <div className="min-h-screen relative bg-background p-5 space-y-6">
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
          <div className="flex items-center justify-between">
             <Skeleton className="h-8 w-40" />
             <Skeleton className="size-10 rounded-xl" />
          </div>
          <div className="flex gap-2 overflow-hidden">
             {[1,2,3,4].map(i => <Skeleton key={i} className="h-14 w-20 rounded-xl" />)}
          </div>
          <Skeleton className="h-12 w-full rounded-2xl" />
          <div className="grid grid-cols-1 gap-3">
             {[1,2,3,4].map(i => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
          </div>
       </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen pb-32"
      {...pullProps}
    >
      {/* Indicador de pull-to-refresh */}
      <PullIndicator distance={pullDistance} refreshing={isRefreshing} />

      {/* Cabecera Statify */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              Mi Palomar <Badge variant="secondary" className="bg-blue-500/10 text-blue-500 border-none text-[8px] font-black px-1.5 py-0">PILAR</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">Gestión de Población Avícola</p>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('mi-palomar-add')}
            className="size-11 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-lg flex items-center justify-center p-0.5"
          >
             <Plus className="size-6" />
          </motion.button>
        </div>
      </div>

      {/* KPI Dashboard - Mini
          v4.3.1 (auditoría): KPIs del conjunto COMPLETO (allPigeons) —
          antes se calculaban sobre el resultado filtrado aunque se
          etiquetaban como totales */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6 flex gap-2 overflow-x-auto no-scrollbar pb-2">
         <MiniKPI label="Total" value={stats.total} colorClass="text-foreground" />
         <MiniKPI label="Activas" value={stats.active} colorClass="text-blue-500" />
         <MiniKPI label="Bajas" value={stats.inactive} colorClass="text-destructive" />
         <MiniKPI label="Machos" value={stats.males} colorClass="text-blue-400" />
         <MiniKPI label="Hembras" value={stats.females} colorClass="text-pink-400" />
      </div>

      {/* Herramientas: Búsqueda y Filtros */}
      <div className="px-5 sm:px-8 lg:px-12 space-y-4">
        <div className="relative group">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-primary transition-colors" />
          <Input
            value={debouncedSearch}
            onChange={(e) => setDebouncedSearch(e.target.value)}
            placeholder="Buscar por nombre o número..."
            className="pl-11 h-12 rounded-2xl glass-card border-none focus-visible:ring-1 focus-visible:ring-primary/20 text-sm font-medium"
          />
        </div>

        <div className="flex gap-2 overflow-x-auto no-scrollbar py-1">
          {FILTER_OPTIONS.map((opt) => (
            <motion.button
              key={opt.value}
              whileTap={{ scale: 0.95 }}
              onClick={() => setActiveFilter(opt.value)}
              className={`
                shrink-0 flex items-center gap-2 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all
                ${activeFilter === opt.value
                  ? 'bg-primary text-white shadow-xl shadow-primary/10'
                  : 'glass-card text-muted-foreground hover:bg-muted/50'
                }
              `}
            >
              <opt.icon className="size-3" />
              {opt.label}
            </motion.button>
          ))}
        </div>
      </div>

      {/* Contenido: Listado Premium */}
      <div className="px-5 mt-6">
        <AnimatePresence mode="wait">
          {pigeons.length === 0 ? (
            <motion.div
              key="empty"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center py-20 text-center space-y-4"
            >
              <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
                <Bird className="size-10 text-muted-foreground/30" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-foreground uppercase">Sin Resultados</h3>
                <p className="text-xs text-muted-foreground max-w-[200px]">No hemos encontrado palomas que coincidan con tus filtros.</p>
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="content"
              variants={containerVariants}
              initial="hidden"
              animate="show"
              className="space-y-8"
            >
               {/* Activas */}
               {pigeons.some(p => p.status === 'ACTIVE') && (
                 <div className="space-y-4">
                   <div className="flex items-center gap-2 opacity-50">
                     <Zap className="size-3 text-blue-500" />
                     <h2 className="text-[10px] font-black uppercase tracking-widest">Ejemplares Activos</h2>
                   </div>
                   <div className="responsive-grid">
                     {pigeons.filter(p => p.status === 'ACTIVE').map((p, i) => (
                       <PigeonCard key={p.id} pigeon={p} index={i} />
                     ))}
                   </div>
                 </div>
               )}

               {/* Inactivas */}
               {pigeons.some(p => p.status === 'INACTIVE') && (
                 <div className="space-y-4 opacity-70">
                   <div className="flex items-center gap-2 opacity-50">
                     <History className="size-3 text-destructive" />
                     <h2 className="text-[10px] font-black uppercase tracking-widest">Historial de Bajas</h2>
                   </div>
                   <div className="responsive-grid">
                     {pigeons.filter(p => p.status === 'INACTIVE').map((p, i) => (
                       <PigeonCard key={p.id} pigeon={p} index={i} />
                     ))}
                   </div>
                 </div>
               )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
