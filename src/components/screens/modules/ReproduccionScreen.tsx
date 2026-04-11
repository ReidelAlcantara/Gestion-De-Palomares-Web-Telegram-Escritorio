// ============================================
// REPRODUCCIÓN SCREEN - Módulo 2 - PalomaGest
// Pantalla principal del módulo de Reproducción.
// Muestra:
// - Cabecera con título y botón de agregar (+)
// - Búsqueda con debounce
// - Tabs: "Activas" y "Completadas"
// - Tarjetas de reproducción con datos reales de la API
// - Tarjetas de estadísticas: activas, pichones nacidos, completadas
// - Estado vacío cuando no hay reproducciones
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Heart, Plus, Search, Baby, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/store/app-store';
import { BreedingCard, type BreedingCardData } from '@/components/breeding/BreedingCard';
import { Skeleton } from '@/components/ui/skeleton';

export function ReproduccionScreen() {
  const navigate = useAppStore((s) => s.navigate);

  // --- Estado de datos ---
  const [breedings, setBreedings] = useState<BreedingCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // --- Estado de tabs ---
  const [activeTab, setActiveTab] = useState<'active' | 'completed'>('active');

  // ============================================
  // Cargar reproducciones desde la API
  // ============================================
  const loadBreedings = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      const res = await fetch(`/api/breedings?${params.toString()}`);
      if (res.ok) {
        const data: BreedingCardData[] = await res.json();
        setBreedings(data);
      }
    } catch (error) {
      console.error('Error al cargar reproducciones:', error);
    } finally {
      setLoading(false);
    }
  }, [search]);

  useEffect(() => {
    loadBreedings();
  }, [loadBreedings]);

  // ============================================
  // Filtrar reproducciones según tab activo
  // ============================================
  const filteredBreedings = useMemo(() => {
    if (activeTab === 'active') {
      return breedings.filter(
        (b) => b.state !== 'COMPLETED' && b.state !== 'FAILED'
      );
    }
    return breedings.filter(
      (b) => b.state === 'COMPLETED' || b.state === 'FAILED'
    );
  }, [breedings, activeTab]);

  // ============================================
  // Estadísticas
  // ============================================
  const stats = useMemo(() => {
    const activeCount = breedings.filter(
      (b) => b.state !== 'COMPLETED' && b.state !== 'FAILED'
    ).length;
    const completedCount = breedings.filter(
      (b) => b.state === 'COMPLETED'
    ).length;
    const failedCount = breedings.filter(
      (b) => b.state === 'FAILED'
    ).length;
    const totalChicks = breedings.reduce((sum, b) => sum + b.chickCount, 0);
    return { activeCount, completedCount, failedCount, totalChicks };
  }, [breedings]);

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.3 }}
      className="min-h-screen pb-6"
    >
      {/* Cabecera del módulo */}
      <div className="px-4 pt-4 pb-2 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex items-center justify-center size-9 rounded-lg bg-pink-500/10">
            <Heart className="size-[18px] text-pink-500" />
          </div>
          <h1 className="text-xl font-bold text-foreground">Reproducción</h1>
        </div>
        <motion.div whileTap={{ scale: 0.9 }}>
          <Button
            size="icon"
            className="rounded-lg bg-gradient-to-br from-pink-500 to-rose-500 text-white"
            onClick={() => navigate('reproduccion-add')}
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
            placeholder="Buscar por nombre de paloma..."
            className="pl-9 rounded-lg glass-card border-0"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      {/* Tarjetas de estadísticas */}
      {!loading && breedings.length > 0 && (
        <div className="px-4 mt-3 grid grid-cols-3 gap-2">
          <div className="glass-card rounded-xl p-2.5 text-center">
            <Heart className="size-4 text-pink-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{stats.activeCount}</p>
            <p className="text-[10px] text-muted-foreground">Activas</p>
          </div>
          <div className="glass-card rounded-xl p-2.5 text-center">
            <Baby className="size-4 text-green-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{stats.totalChicks}</p>
            <p className="text-[10px] text-muted-foreground">Pichones</p>
          </div>
          <div className="glass-card rounded-xl p-2.5 text-center">
            <CheckCircle2 className="size-4 text-emerald-500 mx-auto mb-1" />
            <p className="text-lg font-bold text-foreground">{stats.completedCount}</p>
            <p className="text-[10px] text-muted-foreground">Completadas</p>
          </div>
        </div>
      )}

      {/* Tabs: Activas / Completadas */}
      {!loading && breedings.length > 0 && (
        <div className="px-4 mt-4 flex gap-1">
          <button
            onClick={() => setActiveTab('active')}
            className={`
              px-4 py-1.5 rounded-full text-xs font-medium transition-all
              ${activeTab === 'active'
                ? 'bg-pink-500 text-white'
                : 'bg-muted text-muted-foreground hover:text-foreground'}
            `}
          >
            Activas ({stats.activeCount})
          </button>
          <button
            onClick={() => setActiveTab('completed')}
            className={`
              px-4 py-1.5 rounded-full text-xs font-medium transition-all
              ${activeTab === 'completed'
                ? 'bg-pink-500 text-white'
                : 'bg-muted text-muted-foreground hover:text-foreground'}
            `}
          >
            Completadas ({stats.completedCount + stats.failedCount})
          </button>
        </div>
      )}

      {/* Contenido: cargando, datos o vacío */}
      <div className="px-4 mt-3">
        {loading ? (
          // Skeleton de carga
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="glass-card rounded-xl p-3">
                <div className="flex items-center gap-2">
                  <Skeleton className="size-9 rounded-lg" />
                  <div className="space-y-1.5 flex-1">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                  <Skeleton className="h-5 w-20 rounded-md" />
                </div>
              </div>
            ))}
          </div>
        ) : breedings.length === 0 && !search ? (
          // Estado vacío
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.3 }}
            className="flex flex-col items-center justify-center mt-16"
          >
            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 3, repeat: Infinity, ease: 'easeInOut' }}
              className="size-20 rounded-2xl bg-gradient-to-br from-pink-500/10 to-rose-500/10 flex items-center justify-center mb-4"
            >
              <Heart className="size-10 text-pink-500/40" strokeWidth={1.5} />
            </motion.div>
            <h2 className="text-lg font-semibold text-foreground">No hay reproducciones</h2>
            <p className="text-sm text-muted-foreground text-center mt-1 max-w-[250px]">
              Registra tu primera reproducción para gestionar cruces y nacimientos
            </p>
            <Button
              className="mt-4 rounded-lg bg-gradient-to-r from-pink-500 to-rose-500 text-white"
              onClick={() => navigate('reproduccion-add')}
            >
              <Plus className="size-4 mr-1" />
              Nueva Reproducción
            </Button>
          </motion.div>
        ) : filteredBreedings.length === 0 ? (
          // Sin resultados para la búsqueda/tab
          <div className="flex flex-col items-center justify-center mt-12">
            <XCircle className="size-10 text-muted-foreground/30 mb-3" />
            <p className="text-sm text-muted-foreground">
              {search ? 'No se encontraron resultados' : 'No hay reproducciones en esta sección'}
            </p>
          </div>
        ) : (
          // Lista de reproducciones
          <div className="space-y-3">
            {filteredBreedings.map((breeding, index) => (
              <BreedingCard
                key={breeding.id}
                breeding={breeding}
                index={index}
              />
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
