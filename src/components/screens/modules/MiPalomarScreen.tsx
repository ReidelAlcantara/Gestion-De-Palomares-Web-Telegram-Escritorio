// ============================================
// MI PALOMAR SCREEN - Módulo 1 (PILAR) - PalomaGest
// Pantalla principal del módulo Mi Palomar.
//
// Funcionalidades:
// - Carga dinámica de palomas desde la API /api/pigeons
// - Barra de búsqueda que filtra por nombre
// - Chips de filtro: Todos, Activos, Inactivos, Macho, Hembra
// - Grilla de tarjetas de paloma (2 columnas en pantallas anchas, 1 en estrechas)
// - Animación escalonada (stagger) con Framer Motion
// - Skeleton de carga mientras se obtienen datos
// - Estado vacío cuando no hay palomas registradas
// - Botón flotante (FAB) para agregar nueva paloma
// - Eliminación del historial de navegación al cargar
// ============================================
'use client';

import { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Home,
  Plus,
  Search,
  Bird,
  Filter,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/app-store';
import { PigeonCard, type PigeonCardData } from '@/components/pigeon/PigeonCard';

// ============================================
// Opciones de filtro disponibles
// Cada filtro tiene un valor para la query param y una etiqueta
// ============================================
const FILTER_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'ACTIVE', label: 'Activos' },
  { value: 'INACTIVE', label: 'Inactivos' },
  { value: 'sex:MALE', label: '♂ Macho' },
  { value: 'sex:FEMALE', label: '♀ Hembra' },
] as const;

export function MiPalomarScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const currentScreen = useAppStore((s) => s.currentScreen);

  // --- Estado de datos ---
  const [pigeons, setPigeons] = useState<PigeonCardData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // --- Estado de búsqueda y filtros ---
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState('');
  // Control de debounce para la búsqueda
  const [debouncedSearch, setDebouncedSearch] = useState('');

  // ============================================
  // Debounce de la búsqueda para evitar peticiones
  // excesivas al escribir rápidamente
  // ============================================
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // ============================================
  // Cargar palomas desde la API
  // Se ejecuta cada vez que cambian los filtros o la búsqueda
  // ============================================
  const loadPigeons = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Construir parámetros de query
      const params = new URLSearchParams();
      if (debouncedSearch.trim()) {
        params.set('search', debouncedSearch.trim());
      }
      if (activeFilter && !activeFilter.startsWith('sex:')) {
        params.set('status', activeFilter);
      }
      if (activeFilter.startsWith('sex:')) {
        params.set('sex', activeFilter.replace('sex:', ''));
      }

      const queryStr = params.toString();
      const url = `/api/pigeons${queryStr ? `?${queryStr}` : ''}`;
      const res = await fetch(url);
      const data = await res.json();

      if (!res.ok) {
        setError(data.error || 'Error al cargar las palomas');
        setPigeons([]);
      } else {
        setPigeons(data);
      }
    } catch (err) {
      console.error('Error al cargar palomas:', err);
      setError('Error de conexión');
      setPigeons([]);
    } finally {
      setIsLoading(false);
    }
  }, [debouncedSearch, activeFilter]);

  // Cargar datos al montar y cuando cambien los filtros/búsqueda
  useEffect(() => {
    loadPigeons();
  }, [loadPigeons]);

  // Limpiar el historial de navegación al volver al listado
  // Esto evita que el botón "volver" navegue a pantallas que no
  // deberían estar en el historial
  useEffect(() => {
    if (currentScreen === 'mi-palomar') {
      useAppStore.setState({
        navigationHistory: ['splash', 'dashboard', 'mi-palomar'],
      });
    }
  }, [currentScreen]);

  // ============================================
  // Renderizado de skeleton de carga
  // Se muestran 4 tarjetas placeholder mientras cargan
  // ============================================
  if (isLoading) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="min-h-screen pb-6"
      >
        {/* Cabecera */}
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center">
              <Home className="size-[18px] text-primary" />
            </div>
            <h1 className="text-xl font-bold text-foreground">Mi Palomar</h1>
          </div>
          <Skeleton className="size-9 rounded-lg" />
        </div>

        {/* Barra de búsqueda */}
        <div className="px-4 mt-2">
          <Skeleton className="h-10 rounded-lg w-full" />
        </div>

        {/* Filtros */}
        <div className="px-4 mt-3 flex gap-2">
          {[...Array(5)].map((_, i) => (
            <Skeleton key={i} className="h-8 rounded-full w-16" />
          ))}
        </div>

        {/* Grid de tarjetas skeleton */}
        <div className="grid grid-cols-2 gap-3 px-4 mt-4">
          {[...Array(4)].map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </motion.div>
    );
  }

  // ============================================
  // Renderizado de error
  // ============================================
  if (error) {
    return (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        className="min-h-screen pb-6"
      >
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="size-9 rounded-lg bg-primary/10 flex items-center justify-center">
              <Home className="size-[18px] text-primary" />
            </div>
            <h1 className="text-xl font-bold text-foreground">Mi Palomar</h1>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center px-4 mt-16">
          <Bird className="size-12 text-destructive/30 mb-3" />
          <p className="text-sm text-muted-foreground text-center">{error}</p>
          <Button
            variant="outline"
            className="mt-4 rounded-lg"
            onClick={loadPigeons}
          >
            Reintentar
          </Button>
        </div>
      </motion.div>
    );
  }

  // ============================================
  // Renderizado principal
  // ============================================
  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-24"
    >
      {/* Cabecera del módulo con botón de agregar */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center size-9 rounded-lg bg-primary/10">
            <Home className="size-[18px] text-primary" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Mi Palomar</h1>
          {/* Contador de palomas */}
          <span className="text-xs text-muted-foreground bg-muted rounded-full px-2 py-0.5">
            {pigeons.length}
          </span>
        </div>
        <motion.div whileTap={{ scale: 0.9 }}>
          <Button
            size="icon"
            className="rounded-lg bg-gradient-to-br from-primary to-secondary text-white"
            onClick={() => navigate('mi-palomar-add')}
          >
            <Plus className="size-5" />
          </Button>
        </motion.div>
      </div>

      {/* Barra de búsqueda */}
      <div className="px-4 mt-2">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar paloma por nombre..."
            className="pl-9 rounded-lg glass-card border-0"
          />
          {/* Botón para limpiar búsqueda */}
          {searchQuery && (
            <motion.button
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              onClick={() => setSearchQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 size-5 flex items-center justify-center rounded-full bg-muted hover:bg-muted/80"
            >
              <span className="text-xs text-muted-foreground">×</span>
            </motion.button>
          )}
        </div>
      </div>

      {/* Chips de filtro */}
      <div className="px-4 mt-3 flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
        {FILTER_OPTIONS.map((filter) => (
          <motion.button
            key={filter.value}
            whileTap={{ scale: 0.95 }}
            onClick={() => setActiveFilter(filter.value)}
            className={`
              flex-shrink-0 flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium transition-all
              ${activeFilter === filter.value
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'glass-card text-muted-foreground hover:text-foreground'
              }
            `}
          >
            <Filter className="size-3" />
            {filter.label}
          </motion.button>
        ))}
      </div>

      {/* Contenido principal: grilla de tarjetas o estado vacío */}
      <div className="px-4 mt-4">
        <AnimatePresence mode="wait">
          {pigeons.length === 0 ? (
            // ============================================
            // Estado vacío: no hay palomas que coincidan
            // ============================================
            <motion.div
              key="empty"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="flex flex-col items-center justify-center py-12"
            >
              <motion.div
                animate={{ y: [0, -8, 0] }}
                transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
                className="size-20 rounded-2xl bg-gradient-to-br from-primary/10 to-secondary/10 flex items-center justify-center mb-4"
              >
                <Bird className="size-10 text-primary/40" strokeWidth={1.5} />
              </motion.div>
              {searchQuery || activeFilter ? (
                <>
                  <h2 className="text-lg font-semibold text-foreground">Sin resultados</h2>
                  <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
                    No se encontraron palomas con los filtros actuales
                  </p>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-foreground">No hay datos aún</h2>
                  <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
                    Agrega tu primera paloma para comenzar a gestionar tu palomar
                  </p>
                  <Button
                    className="mt-4 rounded-lg bg-gradient-to-r from-primary to-secondary text-white"
                    onClick={() => navigate('mi-palomar-add')}
                  >
                    <Plus className="size-4 mr-1" />
                    Agregar Paloma
                  </Button>
                </>
              )}
            </motion.div>
          ) : (
            // ============================================
            // Grilla de tarjetas de paloma - Separada por estado
            // ============================================
            <div className="flex flex-col gap-6">
              {/* Sección de Palomas Activas */}
              {pigeons.filter(p => p.status === 'ACTIVE').length > 0 && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 px-1">
                    <div className="size-1.5 rounded-full bg-success animate-pulse" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Activas en el palomar
                    </h2>
                  </div>
                  <motion.div
                    key="active-grid"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    <AnimatePresence>
                      {pigeons
                        .filter(p => p.status === 'ACTIVE')
                        .map((pigeon, index) => (
                          <PigeonCard
                            key={pigeon.id}
                            pigeon={pigeon}
                            index={index}
                          />
                        ))}
                    </AnimatePresence>
                  </motion.div>
                </div>
              )}

              {/* Sección de Palomas Inactivas (Bajas) */}
              {pigeons.filter(p => p.status === 'INACTIVE').length > 0 && (
                <div className="space-y-3 pt-2 border-t border-dashed border-muted">
                  <div className="flex items-center gap-2 px-1">
                    <div className="size-1.5 rounded-full bg-destructive" />
                    <h2 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Bajas / Inactivas
                    </h2>
                  </div>
                  <motion.div
                    key="inactive-grid"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                  >
                    <AnimatePresence>
                      {pigeons
                        .filter(p => p.status === 'INACTIVE')
                        .map((pigeon, index) => (
                          <PigeonCard
                            key={pigeon.id}
                            pigeon={pigeon}
                            index={index}
                          />
                        ))}
                    </AnimatePresence>
                  </motion.div>
                </div>
              )}
            </div>
          )}
        </AnimatePresence>
      </div>

      {/* ============================================
          Botón Flotante de Acción (FAB)
          Se muestra en la esquina inferior derecha para
          acceso rápido a agregar una nueva paloma
          ============================================ */}
      <AnimatePresence>
        {pigeons.length > 0 && !searchQuery && !activeFilter && (
          <motion.div
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 260, damping: 20 }}
            className="fixed bottom-6 right-4 z-30"
          >
            <motion.button
              whileTap={{ scale: 0.9 }}
              whileHover={{ scale: 1.05 }}
              onClick={() => navigate('mi-palomar-add')}
              className="size-14 rounded-full bg-gradient-to-br from-primary to-secondary text-white shadow-lg flex items-center justify-center"
            >
              <Plus className="size-6" />
            </motion.button>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
