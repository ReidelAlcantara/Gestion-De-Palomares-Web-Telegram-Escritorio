// ============================================
// REPRODUCCIÓN SCREEN - Módulo 2 - PalomaGest
// Pantalla principal con diseño "Statify Experience".
// ============================================
'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Heart, Plus, Search, Baby, Egg, History, Activity, Calendar, Dna } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { BreedingCard, type BreedingCardData } from '@/components/breeding/BreedingCard';
import { fetchAllPages } from '@/lib/list-pages';
import { getCachedRows, cacheRows } from '@/lib/sync/engine';
import { toBreedingData, breedingChicks, pigeonsByIdMap } from '@/lib/sync/adapters';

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

export function ReproduccionScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const [breedings, setBreedings] = useState<BreedingCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  // Cargar datos (sync offline v3.9.0: cache-first + espejo en cada lectura)
  const loadBreedings = useCallback(async () => {
    // 1. Espejo local al instante (offline incluido): pareja y pichones se
    //    resuelven desde el espejo de palomas (chicks vía birthBreedingId)
    try {
      const [breedingRows, pigeonRows] = await Promise.all([
        getCachedRows('breedings'),
        getCachedRows('pigeons'),
      ]);
      if (breedingRows.length > 0) {
        const byId = pigeonsByIdMap(pigeonRows);
        setBreedings(
          breedingRows.map((b) => {
            const data = toBreedingData(b, byId);
            return { ...data, chickCount: breedingChicks(pigeonRows, data.id).length };
          })
        );
      }
    } catch { /* espejo no disponible */ }

    // 2. Refresco online
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      // Fase 3 (PG-21): conjunto completo por páginas acotadas (cursor)
      const rows = await fetchAllPages<BreedingCardData>(`/api/breedings?${params.toString()}`);
      setBreedings(rows);
      void cacheRows('breedings', rows);
    } catch (error) {
      // Sin red: el espejo local (si se cargó arriba) queda en pantalla
      console.error(error);
    } finally {
      setLoading(false);
    }
  }, [search]);

  // Microtask: difiere el setLoading(true) síncrono del arranque de la
  // carga fuera del cuerpo del effect (evita el render en cascada)
  useEffect(() => {
    queueMicrotask(() => {
      void loadBreedings();
    });
  }, [loadBreedings]);

  // Estadísticas Premium
  const stats = useMemo(() => {
    const active = breedings.filter(b => !['COMPLETED', 'FAILED'].includes(b.state));
    const eggs = breedings.filter(b => b.state === 'EGGS_LAID' || b.state === 'INCUBATING').length * 2; // Estimado
    const chicks = breedings.reduce((sum, b) => sum + b.chickCount, 0);
    return { activeCount: active.length, eggs, chicks };
  }, [breedings]);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative pb-32"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* Cabecera Statify */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              Reproducción <Badge variant="secondary" className="bg-pink-500/10 text-pink-500 border-none text-[8px] font-black px-1.5 py-0">MÓDULO 2</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">Gestión de Cruces y Linajes</p>
          </div>
          <div className="flex items-center gap-2">
            {/* V5 Fase B (P1): planificador de cruces — evalúa parejas por
                COI esperado de la descendencia con explicación de cada
                recomendación (criterio de salida de la Fase B) */}
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => navigate('reproduccion-plan')}
              title="Planificador de cruces (COI)"
              className="size-11 rounded-2xl glass-card border border-pink-500/20 text-pink-500 flex items-center justify-center"
            >
              <Dna className="size-5" />
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.9 }}
              onClick={() => navigate('reproduccion-add')}
              className="size-11 rounded-2xl bg-gradient-to-br from-pink-600 to-rose-600 text-white shadow-lg flex items-center justify-center p-0.5"
            >
              <Plus className="size-6" />
            </motion.button>
          </div>
        </div>
      </div>

      {/* KPI Dashboard - Mini */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6 grid grid-cols-3 gap-3">
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Activity className="size-3.5 text-pink-500 mb-1" />
            <span className="text-lg font-black text-foregroundLeading ">{stats.activeCount}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Activas</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Egg className="size-3.5 text-amber-500 mb-1" />
            {/* v4.3.3 (P2-06 del informe): es una ESTIMACIÓN (2 huevos por
                nidada en puesta/incubación), no un conteo registrado —
                etiquetarlo evita que el criador lo tome como dato real */}
            <span className="text-lg font-black text-foreground">≈{stats.eggs}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Huevos (est.)</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Baby className="size-3.5 text-green-500 mb-1" />
            <span className="text-lg font-black text-foreground">{stats.chicks}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Pichones</span>
         </div>
      </div>

      {/* Tabs Modernas */}
      <div className="px-5">
        <Tabs defaultValue="active" className="space-y-6">
          <TabsList className="w-full h-12 bg-muted/30 p-1.5 rounded-2xl border border-border/10 backdrop-blur-sm">
            <TabsTrigger 
              value="active" 
              className="flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              En Proceso
            </TabsTrigger>
            <TabsTrigger 
              value="history" 
              className="flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-background data-[state=active]:text-primary data-[state=active]:shadow-sm"
            >
              Historial
            </TabsTrigger>
          </TabsList>

          <div className="space-y-4">
             <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-pink-500 transition-colors" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Buscar por pareja o linaje..."
                  className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
                />
             </div>

             <TabsContent value="active" className="mt-0">
                <AnimatePresence mode="wait">
                  {loading ? (
                    <div className="space-y-3">
                      {[1,2,3].map(i => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
                    </div>
                  ) : breedings.filter(b => !['COMPLETED', 'FAILED'].includes(b.state)).length === 0 ? (
                    <EmptyState text="No hay reproducciones en curso" icon={Heart} />
                  ) : (
                    <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                      {breedings
                        .filter(b => !['COMPLETED', 'FAILED'].includes(b.state))
                        .map((b, i) => <BreedingCard key={b.id} breeding={b} index={i} />)}
                    </motion.div>
                  )}
                </AnimatePresence>
             </TabsContent>

             <TabsContent value="history" className="mt-0">
                <AnimatePresence mode="wait">
                  {loading ? (
                    <div className="space-y-3">
                      {[1,2,3].map(i => <Skeleton key={i} className="h-28 w-full rounded-2xl" />)}
                    </div>
                  ) : breedings.filter(b => ['COMPLETED', 'FAILED'].includes(b.state)).length === 0 ? (
                    <EmptyState text="Historial vacío" icon={History} />
                  ) : (
                    <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid opacity-80">
                      {breedings
                        .filter(b => ['COMPLETED', 'FAILED'].includes(b.state))
                        .map((b, i) => <BreedingCard key={b.id} breeding={b} index={i} />)}
                    </motion.div>
                  )}
                </AnimatePresence>
             </TabsContent>
          </div>
        </Tabs>
      </div>

      {/* FAB Smart */}
      <AnimatePresence>
        {breedings.length > 3 && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('reproduccion-add')}
            className="fixed bottom-24 right-5 z-40 size-14 rounded-2xl bg-gradient-to-br from-pink-600 to-rose-600 text-white shadow-2xl shadow-pink-500/40 flex items-center justify-center"
          >
            <Plus className="size-7" />
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

function EmptyState({ text, icon: Icon }: any) {
  return (
    <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
      <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
        <Icon className="size-10 text-muted-foreground/30" />
      </div>
      <div className="space-y-1">
        <h3 className="text-sm font-black text-foreground uppercase">Sin Datos</h3>
        <p className="text-xs text-muted-foreground max-w-[200px]">{text}</p>
      </div>
    </div>
  );
}
