// ============================================
// CAPTURAS SCREEN - Módulo 4 - PalomaGest
// Pantalla principal con diseño "Statify Experience".
// Registro y gestión de capturas con estilo premium.
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, Plus, Search, Trophy, TrendingUp, Calendar, Zap, LayoutGrid, Activity, Dumbbell, Route } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
import { CaptureGroupCard } from '@/components/capture/CaptureGroupCard';
// V5 Fase D (P3): pestañas de Capturas pro — temporadas/jornadas con
// ranking de velocidad offline y registro de entrenamientos
import { TemporadasPanel } from '@/components/capture/TemporadasPanel';
import { EntrenamientosPanel } from '@/components/capture/EntrenamientosPanel';
import { TelemetriaPanel } from '@/components/capture/TelemetriaPanel';
import { fetchAllPages } from '@/lib/list-pages';
import { getCachedRows, cacheRows } from '@/lib/sync/engine';
import type { SyncRow } from '@/lib/sync/types';
// V5 Fase A (P8-1/P8-2): modo cuidador (capturas del dueño vía loftFetch,
// online declarado) + idioma para el aviso del modo
import { useLoftContextStore, loftFetch } from '@/lib/loft-context-store';
import { useI18n } from '@/lib/i18n-store';

// ============================================
// Tipos
// ============================================
interface CaptureData {
  id: string;
  capturerPigeonId: string;
  capturedName: string;
  ringNumber: string | null;
  capturedColor: string;
  capturedSex: string;
  capturedBreed: string | null;
  captureDate: string;
  captureTime: string | null;
  weatherConditions: string | null;
  observations: string | null;
  capturerPigeon: {
    id: string;
    name: string;
    color: string;
    role: string;
    sex: string;
    photo: string | null;
    status: string;
  };
}

interface CaptureGroup {
  pigeonId: string;
  pigeonName: string;
  pigeonPhoto: string | null;
  pigeonRole: string;
  pigeonSex: string;
  pigeonColor: string;
  captureCount: number;
  lastCaptureDate: string | null;
}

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

// ============================================
// Pantalla principal CapturasScreen
// ============================================
// Adaptador del espejo local (sync offline v3.8.0): fila cruda → CaptureData,
// resolviendo la paloma captora desde el espejo local de palomas
function toCaptureData(c: SyncRow, pigeonsById: Map<string, SyncRow>): CaptureData {
  const capturer = c.capturerPigeonId ? pigeonsById.get(String(c.capturerPigeonId)) : undefined;
  return {
    id: String(c.id),
    capturerPigeonId: String(c.capturerPigeonId ?? ''),
    capturedName: String(c.capturedName ?? ''),
    ringNumber: (c.ringNumber as string | null) ?? null,
    capturedColor: String(c.capturedColor ?? ''),
    capturedSex: String(c.capturedSex ?? 'UNDEFINED'),
    capturedBreed: (c.capturedBreed as string | null) ?? null,
    captureDate: String(c.captureDate ?? ''),
    captureTime: (c.captureTime as string | null) ?? null,
    weatherConditions: (c.weatherConditions as string | null) ?? null,
    observations: (c.observations as string | null) ?? null,
    capturerPigeon: capturer
      ? {
          id: String(capturer.id),
          name: String(capturer.name ?? ''),
          color: String(capturer.color ?? ''),
          role: String(capturer.role ?? 'UNDEFINED'),
          sex: String(capturer.sex ?? 'UNDEFINED'),
          photo: (capturer.photo as string | null) ?? null,
          status: String(capturer.status ?? 'ACTIVE'),
        }
      : { id: String(c.capturerPigeonId ?? ''), name: '—', color: '', role: '', sex: '', photo: null, status: '' },
  };
}

export function CapturasScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);
  // V5 Fase A (P8-1): contexto de cuidador + idioma para el aviso
  const activeLoft = useLoftContextStore((s) => s.activeLoft);
  const { t } = useI18n();

  const [loading, setLoading] = useState(true);
  const [captures, setCaptures] = useState<CaptureData[]>([]);
  const [searchTerm, setSearchTerm] = useState('');

  // Cargar datos (sync offline v3.8.0: cache-first + espejo en cada lectura)
  useEffect(() => {
    async function loadCaptures() {
      // V5 Fase A (P8-1): MODO CUIDADOR — las capturas del palomar del
      // dueño se sirven ONLINE (loftFetch inyecta el header que el
      // servidor valida contra la membresía ACTIVA). El espejo Dexie del
      // cuidador NO se toca en este modo: sus datos offline propios
      // siguen siendo SUYOS (privacy by design) y los del dueño no se
      // mezclan en él. Sin conexión → estado vacío con aviso (plan V5
      // §7.5: las operaciones que exigen red lo declaran explícito).
      if (activeLoft) {
        setLoading(true);
        try {
          const rows = await fetchAllPages<CaptureData>('/api/captures', {
            fetcher: loftFetch,
          });
          setCaptures(rows);
        } catch (error) {
          // Sin red o acceso revocado: se limpia la vista del modo (los
          // datos del dueño jamás se mezclan con los del cuidador)
          console.error(error);
          setCaptures([]);
        } finally {
          setLoading(false);
        }
        return;
      }

      // 1. Espejo local al instante (offline incluido): resolver el nombre
      //    de la paloma captora desde el espejo local de palomas
      try {
        const [captureRows, pigeonRows] = await Promise.all([
          getCachedRows('captures'),
          getCachedRows('pigeons'),
        ]);
        if (captureRows.length > 0) {
          const byId = new Map(pigeonRows.map((p) => [p.id, p]));
          setCaptures(captureRows.map((c) => toCaptureData(c, byId)));
        }
      } catch { /* espejo no disponible */ }

      // 2. Refresco online
      setLoading(true);
      try {
        // Fase 3 (PG-21): conjunto completo por páginas acotadas (cursor)
        const rows = await fetchAllPages<CaptureData>('/api/captures');
        setCaptures(rows);
        void cacheRows('captures', rows);
      } catch (error) {
        // Sin red: el espejo local (si se cargó arriba) queda en pantalla
        console.error(error);
      } finally {
        setLoading(false);
      }
    }
    loadCaptures();
  }, [activeLoft?.loftId]); // re-carga al cambiar de contexto (propietario ↔ cuidador)

  // Agrupar capturas
  const groups = useMemo(() => {
    const filtered = searchTerm.trim()
      ? captures.filter(
          (c) =>
            c.capturedName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            c.capturerPigeon.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
            (c.ringNumber && c.ringNumber.toLowerCase().includes(searchTerm.toLowerCase()))
        )
      : captures;

    const groupMap = new Map<string, CaptureGroup>();
    for (const c of filtered) {
      const key = c.capturerPigeonId;
      const existing = groupMap.get(key);
      if (existing) {
        existing.captureCount++;
        if (c.captureDate > (existing.lastCaptureDate || '')) {
          existing.lastCaptureDate = c.captureDate;
        }
      } else {
        groupMap.set(key, {
          pigeonId: c.capturerPigeonId,
          pigeonName: c.capturerPigeon.name,
          pigeonPhoto: c.capturerPigeon.photo,
          pigeonRole: c.capturerPigeon.role,
          pigeonSex: c.capturerPigeon.sex,
          pigeonColor: c.capturerPigeon.color,
          captureCount: 1,
          lastCaptureDate: c.captureDate,
        });
      }
    }
    return Array.from(groupMap.values()).sort((a, b) => b.captureCount - a.captureCount);
  }, [captures, searchTerm]);

  // Estadísticas Premium
  const stats = useMemo(() => {
    const total = captures.length;
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();
    const thisMonth = captures.filter((c) => {
      const date = new Date(c.captureDate);
      return date.getMonth() === currentMonth && date.getFullYear() === currentYear;
    }).length;
    const bestCaptor = groups.length > 0 ? groups[0] : null;
    return { total, thisMonth, bestCaptor };
  }, [captures, groups]);

  const handleGroupClick = (pigeonId: string) => {
    setSelectedPigeonId(pigeonId);
    navigate('capturas-detail');
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="min-h-screen relative pb-32"
    >
      {/* Fondo aurora boreal */}
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      {/* V5 Fase A (P8-1): aviso del modo cuidador — capturas del dueño,
          registro online (conexión necesaria) */}
      {activeLoft && (
        <div className="mx-5 mt-4 rounded-2xl border border-violet-500/30 bg-violet-500/10 px-4 py-3 flex items-center gap-3">
          <Target className="size-4 text-violet-400 shrink-0" />
          <p className="text-[10px] font-bold text-violet-300 leading-relaxed">
            {t('capture.caregiverNotice', { name: activeLoft.ownerUsername })}
          </p>
        </div>
      )}
      {/* Cabecera Statify */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center justify-between">
          <div className="space-y-0.5">
            <h1 className="text-2xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              Capturas <Badge variant="secondary" className="bg-cyan-500/10 text-cyan-500 border-none text-[8px] font-black px-1.5 py-0">MÓDULO 4</Badge>
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">Registro de Conquistas</p>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('capturas-add')}
            className="size-11 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white shadow-lg flex items-center justify-center p-0.5"
          >
             <Plus className="size-6" />
          </motion.button>
        </div>
      </div>

      {/* KPI Dashboard - Mini */}
      <div className="px-5 sm:px-8 lg:px-12 mb-6 grid grid-cols-3 gap-3">
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <Target className="size-3.5 text-cyan-500 mb-1" />
            <span className="text-lg font-black text-foreground">{stats.total}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Total</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center">
            <TrendingUp className="size-3.5 text-emerald-500 mb-1" />
            <span className="text-lg font-black text-foreground">{stats.thisMonth}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Mes</span>
         </div>
         <div className="flex flex-col items-center justify-center p-3 glass-card text-center col-span-1 overflow-hidden">
            <Trophy className="size-3.5 text-amber-500 mb-1" />
            <span className="text-[10px] font-black text-foreground truncate w-full">{stats.bestCaptor?.pigeonName || '—'}</span>
            <span className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Líder</span>
         </div>
      </div>

      {/* V5 Fase D (P3): pestañas del módulo — Capturas (la de siempre) +
          Temporadas y Entrenamientos (nuevas, modo dueño). El cuidador
          invitado ve SOLO la lista de capturas del dueño (permiso P8-1
          de registro; las temporadas son gestión del dueño). */}
      {/* V5 Fase H (P7-2): pestaña Telemetría — pistas GPS importadas
          del reloj del criador (función online declarada). */}
      {!activeLoft ? (
        <Tabs defaultValue="captures" className="px-5">
          <TabsList className="w-full h-12 bg-muted/30 p-1.5 rounded-2xl border border-border/10 backdrop-blur-sm grid grid-cols-4 gap-1">
            <TabsTrigger value="captures" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-cyan-500/15 data-[state=active]:text-cyan-400">
              Capturas
            </TabsTrigger>
            <TabsTrigger value="temporadas" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-cyan-500/15 data-[state=active]:text-cyan-400">
              <Calendar className="size-3 mr-1" />
              Temporadas
            </TabsTrigger>
            <TabsTrigger value="entrenamientos" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-cyan-500/15 data-[state=active]:text-cyan-400">
              <Dumbbell className="size-3 mr-1" />
              Entrena.
            </TabsTrigger>
            <TabsTrigger value="telemetria" className="rounded-xl text-[10px] font-black uppercase tracking-widest data-[state=active]:bg-cyan-500/15 data-[state=active]:text-cyan-400">
              <Route className="size-3 mr-1" />
              Telemetría
            </TabsTrigger>
          </TabsList>

          {/* Pestaña clásica: búsqueda + leaderboard de captores */}
          <TabsContent value="captures" className="mt-4">
            {/* Herramientas */}
            <div className="space-y-4">
              <div className="relative group">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-cyan-500 transition-colors" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Buscar por captor o paloma..."
                  className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
                />
              </div>
            </div>

            {/* Listado Leaderboard */}
            <div className="mt-6">
              <AnimatePresence mode="wait">
                {loading ? (
                  <div className="space-y-3">
                    {[1,2,3].map(i => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
                  </div>
                ) : groups.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
                    <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
                      <Target className="size-10 text-muted-foreground/30" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-sm font-black text-foreground uppercase">Sin Capturas</h3>
                      <p className="text-xs text-muted-foreground max-w-[200px]">Comienza a registrar las conquistas de tus palomos.</p>
                    </div>
                  </div>
                ) : (
                  <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                    {groups.map((group, i) => (
                      <CaptureGroupCard
                        key={group.pigeonId}
                        {...group}
                        onClick={() => handleGroupClick(group.pigeonId)}
                      />
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </TabsContent>

          {/* P3-1/P3-2/P3-4: temporadas → jornadas → ranking de velocidad
              (ciclo offline completo, criterio de salida de la fase) */}
          <TabsContent value="temporadas" className="mt-4">
            <TemporadasPanel />
          </TabsContent>

          {/* P3-5: registro de entrenamientos con el grupo del tirón */}
          <TabsContent value="entrenamientos" className="mt-4">
            <EntrenamientosPanel />
          </TabsContent>
          {/* V5 Fase H (P7-2): telemetría GPS de las sueltas (GPX/KML) */}
          <TabsContent value="telemetria" className="mt-4">
            <TelemetriaPanel />
          </TabsContent>
        </Tabs>
      ) : (
        // MODO CUIDADOR (V5 Fase A): solo la lista de capturas del dueño
        <div className="px-5 space-y-4">
          <div className="relative group">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 size-4 text-muted-foreground group-focus-within:text-cyan-500 transition-colors" />
            <Input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por captor o paloma..."
              className="pl-11 h-12 rounded-2xl glass-card border-none text-sm font-medium"
            />
          </div>
          <div className="mt-2">
            <AnimatePresence mode="wait">
              {loading ? (
                <div className="space-y-3">
                  {[1,2,3].map(i => <Skeleton key={i} className="h-24 w-full rounded-2xl" />)}
                </div>
              ) : groups.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20 text-center space-y-4">
                  <div className="size-20 rounded-3xl bg-muted/30 flex items-center justify-center">
                    <Target className="size-10 text-muted-foreground/30" />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-foreground uppercase">Sin Capturas</h3>
                    <p className="text-xs text-muted-foreground max-w-[200px]">Comienza a registrar las conquistas de tus palomos.</p>
                  </div>
                </div>
              ) : (
                <motion.div variants={containerVariants} initial="hidden" animate="show" className="responsive-grid">
                  {groups.map((group, i) => (
                    <CaptureGroupCard
                      key={group.pigeonId}
                      {...group}
                      onClick={() => handleGroupClick(group.pigeonId)}
                    />
                  ))}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      )}

      {/* FAB Smart */}
      <AnimatePresence>
        {groups.length > 3 && (
          <motion.button
            initial={{ scale: 0, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0, opacity: 0 }}
            whileTap={{ scale: 0.9 }}
            onClick={() => navigate('capturas-add')}
            className="fixed bottom-24 right-5 z-40 size-14 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white shadow-2xl shadow-cyan-500/40 flex items-center justify-center"
          >
            <Plus className="size-7" />
          </motion.button>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
