// ============================================
// COMPETICIONES SCREEN - PalomaGest
// Módulo social: competiciones globales + rankings + puntos
// ============================================
'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trophy, Plus, Calendar, MapPin, ChevronRight, Loader2,
  Flag, Zap, Medal, Target, Activity, X, Award, Crown,
  Star, TrendingUp, Gift, Coins, Bird, Users,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { useAppStore } from '@/store/app-store';
// V5 Fase E (P4-1): pestaña «Clubes» — liga digital del módulo
import { ClubsSection } from '@/components/competition/ClubsSection';
import { apiFetch } from '@/lib/api';
import { fetchAllPages } from '@/lib/list-pages';
import { readGlobalCache, writeGlobalCache } from '@/lib/sync/global-cache';
import { optimizedImageUrl } from '@/lib/image-url';
import { resolveUserKey } from '@/lib/sync/engine';
import { StaleDataBanner } from '@/components/shared/StaleDataBanner';
import { usePullToRefresh, PullIndicator } from '@/components/hooks/usePullToRefresh';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';

// ============================================
// Tipos
// ============================================
interface CompetitionResult {
  id: string;
  pigeonName: string;
  pigeonOwner: string | null;
  position: number | null;
  time: string | null;
  speed: number | null;
  points: number;
  ownerId: string | null;
}

interface Competition {
  id: string;
  name: string;
  type: string;
  status: string;
  date: string;
  location: string | null;
  distance: number | null;
  weather: string | null;
  notes: string | null;
  results: CompetitionResult[];
}

interface RankingEntry {
  rank: number;
  userId: string;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  captures: number;
  points: number;
  awardPoints: number;
  isCurrentUser: boolean;
}

interface PigeonRankingEntry {
  rank: number;
  pigeonId: string;
  pigeonName: string;
  pigeonPhoto: string | null;
  pigeonColor: string | null;
  pigeonRole: string | null;
  ownerName: string;
  ownerId: string | null;
  captures: number;
  points: number;
  isCurrentUser: boolean;
}

interface UserPointsData {
  points: { total: number; fromCompetitions: number; fromRankings: number; redeemed: number; available: number; };
  licenseProgress: { pointsNeeded: number; pointsCurrent: number; pointsRemaining: number; progressPercent: number; canRedeem: boolean; };
  transactions: { id: string; amount: number; reason: string; description: string | null; createdAt: string; }[];
}

const TYPE_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  VELOCITY: { label: 'Velocidad', icon: Zap, color: 'oklch(0.65 0.29 350)' },
  DISTANCE: { label: 'Distancia', icon: Target, color: 'oklch(0.78 0.18 200)' },
  ENDURANCE: { label: 'Resistencia', icon: Activity, color: 'oklch(0.65 0.22 160)' },
  CATEGORY: { label: 'Categoría', icon: Medal, color: 'oklch(0.82 0.20 85)' },
  FREESTYLE: { label: 'Libre', icon: Flag, color: 'oklch(0.55 0.25 295)' },
};

const STATUS_CONFIG: Record<string, { label: string; color: string }> = {
  SCHEDULED: { label: 'Programada', color: 'bg-blue-500/10 text-blue-500' },
  IN_PROGRESS: { label: 'En Curso', color: 'bg-amber-500/10 text-amber-500' },
  COMPLETED: { label: 'Finalizada', color: 'bg-success/10 text-success' },
  CANCELLED: { label: 'Cancelada', color: 'bg-destructive/10 text-destructive' },
};

const RANK_MEDALS = ['🥇', '🥈', '🥉'];

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

// ============================================
// Componente principal
// ============================================
export function CompeticionesScreen() {
  const [activeTab, setActiveTab] = useState('competitions');
  const [competitions, setCompetitions] = useState<Competition[]>([]);
  const [rankings, setRankings] = useState<RankingEntry[]>([]);
  const [palomoRankings, setPalomoRankings] = useState<PigeonRankingEntry[]>([]);
  const [topPigeon, setTopPigeon] = useState<PigeonRankingEntry | null>(null);
  const [pointsPerCapture, setPointsPerCapture] = useState(50);
  const [pointsData, setPointsData] = useState<UserPointsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [rankPeriod, setRankPeriod] = useState<'week' | 'month' | 'year' | 'all'>('month');
  // v4.3.1 (auditoría): estados de carga y error para las clasificaciones
  // (antes un fallo de red dejaba la pestaña Rankings vacía y sin reintento)
  const [rankingsLoading, setRankingsLoading] = useState(false);
  const [rankingsError, setRankingsError] = useState(false);
  // Fase C4 (v4.1.0): edad de la caché global por fuente (null = fresco)
  const [cacheAges, setCacheAges] = useState<Record<string, number | null>>({});

  const loadAll = useCallback(async () => {
    setLoading(true);
    // Fase C4 (v4.1.0): caché de solo-lectura con TTL 24 h — sin red las
    // pestañas muestran lo cacheado + aviso de antigüedad
    try {
      const cached = await readGlobalCache<Competition[]>('competitions');
      if (cached) {
        setCompetitions(cached.data);
        setCacheAges((prev) => ({ ...prev, competitions: cached.ageMs }));
      }
    } catch { /* sin caché */ }
    try {
      // Fase 3 (PG-21): feed global por páginas acotadas (cursor)
      const fresh: Competition[] = await fetchAllPages<Competition>('/api/competitions');
      setCompetitions(fresh);
      setCacheAges((prev) => ({ ...prev, competitions: null }));
      void writeGlobalCache('competitions', fresh);
    } catch { toast.error('Error al cargar'); }
    finally { setLoading(false); }
  }, []);

  // v4.3.3 (P2-07 del informe): secuencia de carga de rankings — al
  // cambiar de período rápido, una respuesta LENTA del período anterior
  // podía llegar después y sobrescribir la del período actual.
  const rankingsSeqRef = useRef(0);

  const loadRankings = useCallback(async (period: string) => {
    const seq = ++rankingsSeqRef.current;
    // Fase C4: caché por periodo (TTL 24 h)
    const cacheKey = `rankings:${period}`;
    try {
      const cached = await readGlobalCache<{
        criadorRankings?: RankingEntry[]; rankings?: RankingEntry[];
        palomoRankings?: PigeonRankingEntry[]; topPigeon?: PigeonRankingEntry | null;
        pointsPerCapture?: number;
      }>(cacheKey);
      if (cached && seq === rankingsSeqRef.current) {
        const d = cached.data;
        setRankings(d.criadorRankings || d.rankings || []);
        setPalomoRankings(d.palomoRankings || []);
        setTopPigeon(d.topPigeon || null);
        setPointsPerCapture(d.pointsPerCapture || 50);
        setCacheAges((prev) => ({ ...prev, rankings: cached.ageMs }));
      }
    } catch { /* sin caché */ }
    // v4.3.1 (auditoría): el fetch de clasificaciones ahora expone loading
    // y error — la pestaña Rankings muestra spinner y botón Reintentar
    if (seq !== rankingsSeqRef.current) return;
    setRankingsLoading(true);
    setRankingsError(false);
    try {
      const res = await apiFetch(`/api/rankings?period=${period}`);
      if (res.ok) {
        const data = await res.json();
        if (seq !== rankingsSeqRef.current) return; // período cambió: descartar
        setRankings(data.criadorRankings || data.rankings || []);
        setPalomoRankings(data.palomoRankings || []);
        setTopPigeon(data.topPigeon || null);
        setPointsPerCapture(data.pointsPerCapture || 50);
        setCacheAges((prev) => ({ ...prev, rankings: null }));
        void writeGlobalCache(cacheKey, {
          criadorRankings: data.criadorRankings || data.rankings || [],
          palomoRankings: data.palomoRankings || [],
          topPigeon: data.topPigeon || null,
          pointsPerCapture: data.pointsPerCapture || 50,
        });
      } else {
        // Respuesta no-ok: si la caché ya pintó datos siguen en pantalla
        // (con su banner de antigüedad); el error solo se señaliza
        if (seq === rankingsSeqRef.current) setRankingsError(true);
      }
    } catch {
      // Error de red: misma política — el estado de error se renderiza
      // solo cuando no hay datos cacheados que mostrar
      if (seq === rankingsSeqRef.current) setRankingsError(true);
    } finally {
      if (seq === rankingsSeqRef.current) setRankingsLoading(false);
    }
  }, []);

  const loadPoints = useCallback(async () => {
    // Fase C4: caché por usuario (TTL 24 h) — continuidad de la pestaña
    const cacheKey = `points:${resolveUserKey()}`;
    try {
      const cached = await readGlobalCache<UserPointsData>(cacheKey);
      if (cached) {
        setPointsData(cached.data);
        setCacheAges((prev) => ({ ...prev, points: cached.ageMs }));
      }
    } catch { /* sin caché */ }
    try {
      const res = await apiFetch('/api/points');
      if (res.ok) {
        const fresh: UserPointsData = await res.json();
        setPointsData(fresh);
        setCacheAges((prev) => ({ ...prev, points: null }));
        void writeGlobalCache(cacheKey, fresh);
      }
    } catch { /* silent */ }
  }, []);

  // v4.3.3 (P2-08 del informe): canje REAL de puntos por licencia —
  // el mensaje "ya puedes canjear" existía desde v3.5.0 sin botón ni
  // endpoint. 500 pts = 1 año (paridad con /api/points y el FAQ).
  const [redeeming, setRedeeming] = useState(false);
  const handleRedeem = useCallback(async () => {
    if (redeeming) return;
    setRedeeming(true);
    try {
      const res = await apiFetch('/api/license/redeem-points', { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        toast.success(data.message || '¡Licencia Pro activada por 1 año! 🎉', {
          description: 'Los puntos fueron descontados de tu saldo.',
        });
        void loadPoints();
      } else {
        toast.error(data.error || 'No se pudo completar el canje');
      }
    } catch {
      toast.error('Error de conexión. Revisa tu Internet.');
    } finally {
      setRedeeming(false);
    }
  }, [redeeming, loadPoints]);

  const { pullDistance, isRefreshing, pullProps } = usePullToRefresh(loadAll);

  // Microtask: difiere el setLoading síncrono del arranque de cada carga
  // fuera del cuerpo del effect (evita el render en cascada)
  useEffect(() => {
    queueMicrotask(() => {
      void loadAll();
    });
  }, [loadAll]);
  useEffect(() => {
    if (activeTab === 'rankings') {
      queueMicrotask(() => {
        void loadRankings(rankPeriod);
      });
    }
  }, [activeTab, rankPeriod, loadRankings]);
  useEffect(() => {
    if (activeTab === 'points') {
      queueMicrotask(() => {
        void loadPoints();
      });
    }
  }, [activeTab, loadPoints]);

  return (
    <div className="min-h-screen pb-32 relative" {...pullProps}>
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />
      <PullIndicator distance={pullDistance} refreshing={isRefreshing} />

      {/* Header */}
      <div className="px-5 sm:px-8 lg:px-12 pt-8 pb-4 relative z-10">
        <h1 className="text-2xl font-black text-foreground tracking-tighter uppercase flex items-center gap-2">
          Competiciones
          <Badge className="bg-amber-500/10 text-amber-500 border-none text-[8px] font-black px-1.5 py-0">GLOBAL</Badge>
        </h1>
        <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest opacity-50">Arena de Campeones</p>
      </div>

      {/* Tabs */}
      <div className="px-5 sm:px-8 lg:px-12 relative z-10">
        <Tabs value={activeTab} onValueChange={(v) => { haptic.tick(); setActiveTab(v); }}>
          <TabsList className="grid w-full grid-cols-4 mb-4">
            <TabsTrigger value="competitions" className="text-[9px] font-black uppercase tracking-wider">Competiciones</TabsTrigger>
            <TabsTrigger value="rankings" className="text-[9px] font-black uppercase tracking-wider">Rankings</TabsTrigger>
            <TabsTrigger value="points" className="text-[9px] font-black uppercase tracking-wider">Mis Puntos</TabsTrigger>
            <TabsTrigger value="clubs" className="text-[9px] font-black uppercase tracking-wider">Clubes</TabsTrigger>
          </TabsList>

          {/* TAB: COMPETICIONES */}
          <TabsContent value="competitions">
            {cacheAges.competitions != null && !loading && competitions.length > 0 && (
              <StaleDataBanner ageMs={cacheAges.competitions} className="mb-4" />
            )}
            {loading ? (
              <div className="flex justify-center py-20"><Loader2 className="size-8 text-primary animate-spin" /></div>
            ) : competitions.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="size-20 rounded-3xl bg-amber-500/10 flex items-center justify-center mb-4">
                  <Trophy className="size-10 text-amber-500/50" />
                </div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Sin competiciones activas</p>
                <p className="text-[10px] text-muted-foreground/60 mt-1">Las competiciones las publica el administrador</p>
              </div>
            ) : (
              <div className="responsive-grid">
                {competitions.map((comp, i) => {
                  const typeCfg = TYPE_CONFIG[comp.type] || TYPE_CONFIG.FREESTYLE;
                  const statusCfg = STATUS_CONFIG[comp.status] || STATUS_CONFIG.SCHEDULED;
                  const TypeIcon = typeCfg.icon;

                  return (
                    <motion.div
                      key={comp.id}
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05, type: 'spring' as const, stiffness: 100, damping: 15 }}
                      whileTap={{ scale: 0.97 }}
                      whileHover={{ y: -4 }}
                      // v4.3.1 (auditoría): sin onClick de detalle — se quita el
                      // cursor-pointer engañoso (la card no navega a ningún lado)
                      className="glass-card-premium group overflow-hidden holo-border"
                    >
                      <div className="p-4 relative z-10">
                        <div className="flex items-start justify-between mb-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <div className="size-10 rounded-xl flex items-center justify-center shrink-0"
                              // v4.3.3 (P1-18a del informe): oklch → oklch(/alpha)
                              // con .replace(')', ' / X)') — las plantillas
                              // `${color} / 0.15)` generaban un paréntesis
                              // extra y el navegador descartaba el estilo
                              style={{ background: `${typeCfg.color.replace(')', ' / 0.15)')}`, boxShadow: `0 0 12px -3px ${typeCfg.color.replace(')', ' / 0.4)')}` }}
                            >
                              <TypeIcon className="size-5" style={{ color: typeCfg.color }} />
                            </div>
                            <div className="min-w-0">
                              <h3 className="text-sm font-black text-foreground truncate uppercase tracking-tight">{comp.name}</h3>
                              <p className="text-[10px] font-bold text-muted-foreground uppercase opacity-50">{typeCfg.label}</p>
                            </div>
                          </div>
                          <Badge className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${statusCfg.color}`}>
                            {statusCfg.label}
                          </Badge>
                        </div>

                        <div className="flex items-center gap-3 text-[10px] font-bold text-muted-foreground mb-3">
                          <div className="flex items-center gap-1"><Calendar className="size-3" />{formatDate(comp.date)}</div>
                          {comp.location && <div className="flex items-center gap-1"><MapPin className="size-3" />{comp.location}</div>}
                          {comp.distance && <div className="flex items-center gap-1"><Target className="size-3" />{comp.distance}km</div>}
                        </div>

                        {/* Resultados top 3 */}
                        {comp.results.length > 0 && (
                          <div className="space-y-1.5 mt-3 pt-2 border-t border-border/20">
                            {comp.results.slice(0, 3).map((r) => (
                              <div key={r.id} className="flex items-center gap-2">
                                <span className="text-sm">{RANK_MEDALS[(r.position || 0) - 1] || '🏅'}</span>
                                <span className="text-[10px] font-bold text-foreground truncate flex-1">{r.pigeonName}</span>
                                {r.pigeonOwner && <span className="text-[9px] text-muted-foreground truncate">{r.pigeonOwner}</span>}
                                {r.points > 0 && <Badge className="bg-amber-500/10 text-amber-500 border-none text-[7px] h-3.5 px-1">+{r.points}pts</Badge>}
                              </div>
                            ))}
                            {comp.results.length > 3 && (
                              <p className="text-[9px] text-muted-foreground/50 text-center pt-1">+{comp.results.length - 3} participantes más</p>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="absolute bottom-0 left-0 h-[2px] w-0 group-hover:w-full transition-all duration-500"
                        style={{ background: typeCfg.color, boxShadow: `0 0 8px ${typeCfg.color}` }}
                      />
                    </motion.div>
                  );
                })}
              </div>
            )}
          </TabsContent>

          {/* TAB: RANKINGS */}
          <TabsContent value="rankings">
            {cacheAges.rankings != null && (rankings.length > 0 || palomoRankings.length > 0) && (
              <StaleDataBanner ageMs={cacheAges.rankings} className="mb-4" />
            )}
            {/* Selector de período */}
            <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
              {([
                { key: 'week', label: 'Semana' },
                { key: 'month', label: 'Mes' },
                { key: 'year', label: 'Año' },
                { key: 'all', label: 'Histórico' },
              ] as const).map(p => (
                <button
                  key={p.key}
                  onClick={() => { haptic.tick(); setRankPeriod(p.key); }}
                  className={`px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all whitespace-nowrap ${
                    rankPeriod === p.key
                      ? 'btn-neon text-white'
                      : 'glass-card-premium text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* v4.3.1 (auditoría): estado de carga/error de las clasificaciones */}
            {rankingsLoading && (
              <div className="flex justify-center py-16"><Loader2 className="size-8 text-primary animate-spin" /></div>
            )}
            {!rankingsLoading && rankingsError && rankings.length === 0 && (
              <div className="glass-card-premium rounded-2xl p-6 text-center space-y-3">
                <TrendingUp className="size-8 text-muted-foreground/50 mx-auto" />
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">No se pudieron cargar las clasificaciones</p>
                <p className="text-[10px] text-muted-foreground/60">Revisa tu conexión e inténtalo de nuevo</p>
                <Button size="sm" className="rounded-xl font-black uppercase tracking-widest text-[10px]" onClick={() => { haptic.tick(); void loadRankings(rankPeriod); }}>
                  Reintentar
                </Button>
              </div>
            )}

            {!rankingsLoading && !rankingsError && rankings.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 text-center">
                <div className="size-20 rounded-3xl bg-primary/10 flex items-center justify-center mb-4">
                  <TrendingUp className="size-10 text-primary/50" />
                </div>
                <p className="text-xs font-bold text-muted-foreground uppercase tracking-widest">Sin capturas en este período</p>
                <p className="text-[10px] text-muted-foreground/60 mt-1">Los rankings se calculan automáticamente</p>
                <p className="text-[10px] text-muted-foreground/60 mt-1">Registra capturas en el módulo Capturas para aparecer aquí</p>
              </div>
            ) : (
              <div className="space-y-4">
                {/* ============================================ */}
                {/* PODIO DE PREMIACIÓN - Adaptativo (1, 2 o 3) */}
                {/* ============================================ */}
                <div className="flex items-end justify-center gap-2 sm:gap-4 mb-4">
                  {/* 2º LUGAR (solo si hay 2+) */}
                  {rankings.length >= 2 && (
                    <motion.div
                      initial={{ opacity: 0, y: 30 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.1, type: 'spring' as const, stiffness: 100, damping: 15 }}
                      className={`flex-1 max-w-[120px] flex flex-col items-center ${rankings[1].isCurrentUser ? 'holo-border' : ''}`}
                    >
                      <div className="text-3xl mb-1">🥈</div>
                      <div className="glass-card-premium w-full rounded-t-2xl rounded-b-xl p-3 text-center"
                        style={{ minHeight: '100px', background: 'oklch(0.78 0.02 0 / 0.15)' }}
                      >
                        {rankings[1].loftPhoto ? (
                          <img src={optimizedImageUrl(rankings[1].loftPhoto, 200) ?? undefined} alt="" className="size-10 rounded-xl object-cover mx-auto mb-1" />
                        ) : (
                          <div className="size-10 rounded-xl bg-muted/30 mx-auto mb-1 flex items-center justify-center">
                            <Users className="size-5 text-muted-foreground/50" />
                          </div>
                        )}
                        <p className="text-[10px] font-black text-foreground truncate uppercase">{rankings[1].username}</p>
                        <p className="text-[9px] font-bold text-muted-foreground">{rankings[1].captures} capt.</p>
                        <p className="text-[10px] font-black text-amber-500 mt-0.5">{rankings[1].points} pts</p>
                      </div>
                      <div className="w-full h-6 rounded-b-lg" style={{ background: 'oklch(0.78 0.02 0 / 0.3)' }} />
                    </motion.div>
                  )}

                  {/* 1º LUGAR (siempre que haya al menos 1) */}
                  {rankings.length >= 1 && (
                    <motion.div
                      initial={{ opacity: 0, y: 30 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.2, type: 'spring' as const, stiffness: 100, damping: 15 }}
                      className={`flex-1 max-w-[130px] flex flex-col items-center ${rankings[0].isCurrentUser ? 'holo-border' : ''}`}
                    >
                      <motion.div animate={{ y: [0, -4, 0] }} transition={{ duration: 2, repeat: Infinity, ease: "easeInOut" as const }} className="text-4xl mb-1">🥇</motion.div>
                      <div className="glass-card-premium w-full rounded-t-2xl rounded-b-xl p-3 text-center relative overflow-hidden"
                        style={{ minHeight: '130px', boxShadow: '0 0 30px -5px oklch(0.82 0.20 85 / 0.5)' }}
                      >
                        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-full h-[3px]" style={{ background: 'oklch(0.82 0.20 85)', boxShadow: '0 0 10px oklch(0.82 0.20 85)' }} />
                        {rankings[0].loftPhoto ? (
                          <img src={optimizedImageUrl(rankings[0].loftPhoto, 200) ?? undefined} alt="" className="size-12 rounded-xl object-cover mx-auto mb-1" />
                        ) : (
                          <div className="size-12 rounded-xl bg-amber-500/10 mx-auto mb-1 flex items-center justify-center">
                            <Crown className="size-6 text-amber-500" />
                          </div>
                        )}
                        <p className="text-xs font-black text-foreground truncate uppercase">{rankings[0].username}</p>
                        <p className="text-[9px] font-bold text-muted-foreground">{rankings[0].captures} capt.</p>
                        <p className="text-sm font-black text-amber-500 mt-0.5">{rankings[0].points} pts</p>
                      </div>
                      <div className="w-full h-10 rounded-b-lg" style={{ background: 'oklch(0.82 0.20 85 / 0.4)', boxShadow: '0 0 15px oklch(0.82 0.20 85 / 0.3)' }} />
                    </motion.div>
                  )}

                  {/* 3º LUGAR (solo si hay 3+) */}
                  {rankings.length >= 3 && (
                    <motion.div
                      initial={{ opacity: 0, y: 30 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: 0.3, type: 'spring' as const, stiffness: 100, damping: 15 }}
                      className={`flex-1 max-w-[110px] flex flex-col items-center ${rankings[2].isCurrentUser ? 'holo-border' : ''}`}
                    >
                      <div className="text-3xl mb-1">🥉</div>
                      <div className="glass-card-premium w-full rounded-t-2xl rounded-b-xl p-3 text-center"
                        style={{ minHeight: '80px', background: 'oklch(0.65 0.15 50 / 0.15)' }}
                      >
                        {rankings[2].loftPhoto ? (
                          <img src={optimizedImageUrl(rankings[2].loftPhoto, 200) ?? undefined} alt="" className="size-8 rounded-lg object-cover mx-auto mb-1" />
                        ) : (
                          <div className="size-8 rounded-lg bg-muted/30 mx-auto mb-1 flex items-center justify-center">
                            <Users className="size-4 text-muted-foreground/50" />
                          </div>
                        )}
                        <p className="text-[9px] font-black text-foreground truncate uppercase">{rankings[2].username}</p>
                        <p className="text-[8px] font-bold text-muted-foreground">{rankings[2].captures} capt.</p>
                        <p className="text-[9px] font-black text-amber-500 mt-0.5">{rankings[2].points} pts</p>
                      </div>
                      <div className="w-full h-4 rounded-b-lg" style={{ background: 'oklch(0.65 0.15 50 / 0.3)' }} />
                    </motion.div>
                  )}
                </div>

                {/* Resto del ranking de criadores */}
                {rankings.slice(3).map((entry) => (
                  <div key={entry.userId} className={`glass-card p-3 rounded-xl flex items-center gap-3 ${entry.isCurrentUser ? 'border border-primary/30' : ''}`}>
                    <span className="text-[10px] font-black text-muted-foreground w-6 text-center">#{entry.rank}</span>
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-bold text-foreground truncate">
                        {entry.username}
                        {entry.isCurrentUser && <Badge className="ml-2 bg-primary/10 text-primary border-none text-[7px] h-3 px-1">TÚ</Badge>}
                      </p>
                      <p className="text-[9px] text-muted-foreground">{entry.captures} capturas · {entry.points} pts</p>
                    </div>
                  </div>
                ))}

                {/* ============================================ */}
                {/* PALOMO SEDUCTOR LÍDER DESTACADO */}
                {/* ============================================ */}
                {topPigeon && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ delay: 0.3 }}
                    className="glass-card-premium rounded-3xl p-5 mt-6 relative overflow-hidden holo-border"
                    style={{ boxShadow: '0 0 40px -10px oklch(0.82 0.20 85 / 0.4)' }}
                  >
                    <div className="flex items-center gap-2 mb-3">
                      <Crown className="size-4 text-amber-500" />
                      <h3 className="text-[10px] font-black uppercase tracking-widest text-amber-500">Palomo Seductor Líder</h3>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="size-16 rounded-2xl overflow-hidden shrink-0 border-2 border-amber-500/30"
                        style={{ boxShadow: '0 0 20px -5px oklch(0.82 0.20 85 / 0.5)' }}
                      >
                        {topPigeon.pigeonPhoto ? (
                          <img src={optimizedImageUrl(topPigeon.pigeonPhoto, 200) ?? undefined} alt={topPigeon.pigeonName} className="w-full h-full object-cover" />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg, oklch(0.18 0.03 280), oklch(0.22 0.04 295))' }}>
                            <Bird className="size-8 text-amber-500/50" strokeWidth={1} />
                          </div>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-base font-black text-foreground truncate uppercase tracking-tight">{topPigeon.pigeonName}</p>
                        <p className="text-[10px] font-bold text-muted-foreground truncate">de {topPigeon.ownerName}</p>
                        <div className="flex items-center gap-3 mt-1">
                          <Badge className="bg-amber-500/10 text-amber-500 border-none text-[8px] font-black h-4 px-1.5">
                            {topPigeon.captures} capturas
                          </Badge>
                          <span className="text-[10px] font-black text-amber-500">{topPigeon.points} pts</span>
                        </div>
                      </div>
                    </div>
                    <div className="absolute -bottom-4 -right-4 size-24 rounded-full blur-2xl opacity-50"
                      style={{ background: 'oklch(0.82 0.20 85 / 0.3)' }}
                    />
                  </motion.div>
                )}

                {/* ============================================ */}
                {/* RANKING POR PALOMOS SEDUCTORES */}
                {/* ============================================ */}
                {palomoRankings.length > 0 && (
                  <div className="mt-6">
                    <div className="flex items-center gap-2 mb-3">
                      <Bird className="size-3 text-primary" />
                      <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Ranking por Palomos</h3>
                      <Badge className="bg-primary/10 text-primary border-none text-[7px] h-3 px-1">{pointsPerCapture} pts/captura</Badge>
                    </div>
                    <div className="space-y-2">
                      {palomoRankings.slice(0, 10).map((entry, i) => (
                        <motion.div
                          key={entry.pigeonId}
                          initial={{ opacity: 0, x: -10 }}
                          animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: i * 0.03 }}
                          className={`glass-card p-3 rounded-xl flex items-center gap-3 ${entry.isCurrentUser ? 'border border-primary/30' : ''}`}
                        >
                          <span className="text-sm shrink-0 w-6 text-center">
                            {i < 3 ? RANK_MEDALS[i] : <span className="text-[10px] font-black text-muted-foreground">#{entry.rank}</span>}
                          </span>
                          <div className="size-8 rounded-lg overflow-hidden shrink-0 bg-muted/30">
                            {entry.pigeonPhoto ? (
                              <img src={optimizedImageUrl(entry.pigeonPhoto, 200) ?? undefined} alt="" className="w-full h-full object-cover" />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center">
                                <Bird className="size-4 text-muted-foreground/50" strokeWidth={1} />
                              </div>
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{entry.pigeonName}</p>
                            <p className="text-[9px] text-muted-foreground truncate">de {entry.ownerName}</p>
                          </div>
                          <div className="text-right shrink-0">
                            <p className="text-xs font-black text-foreground">{entry.captures}</p>
                            <p className="text-[8px] text-muted-foreground">{entry.points} pts</p>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* TAB: MIS PUNTOS */}
          <TabsContent value="points">
            {cacheAges.points != null && pointsData && (
              <StaleDataBanner ageMs={cacheAges.points} className="mb-4" />
            )}
            {!pointsData ? (
              <div className="flex justify-center py-20"><Loader2 className="size-8 text-primary animate-spin" /></div>
            ) : (
              <div className="space-y-4">
                {/* Card de puntos totales */}
                <motion.div
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="glass-card-premium rounded-3xl p-6 relative overflow-hidden holo-border"
                >
                  <div className="flex items-center gap-4 mb-4 relative z-10">
                    <div className="size-16 rounded-3xl flex items-center justify-center neon-magenta"
                      style={{ background: 'linear-gradient(135deg, oklch(0.82 0.20 85 / 0.3), oklch(0.65 0.29 350 / 0.3))' }}
                    >
                      <Crown className="size-8 text-amber-500" />
                    </div>
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Puntos Acumulados</p>
                      <p className="text-4xl font-black text-foreground tracking-tighter">{pointsData.points.available}</p>
                      <p className="text-[9px] font-bold text-muted-foreground uppercase">pts disponibles</p>
                    </div>
                  </div>

                  {/* Desglose */}
                  <div className="grid grid-cols-2 gap-3 mb-4">
                    <div className="glass-card p-3 rounded-xl text-center">
                      <Trophy className="size-4 text-amber-500 mx-auto mb-1" />
                      <p className="text-lg font-black text-foreground">{pointsData.points.fromCompetitions}</p>
                      <p className="text-[8px] font-black uppercase text-muted-foreground">Competiciones</p>
                    </div>
                    <div className="glass-card p-3 rounded-xl text-center">
                      <TrendingUp className="size-4 text-cyan-500 mx-auto mb-1" />
                      <p className="text-lg font-black text-foreground">{pointsData.points.fromRankings}</p>
                      <p className="text-[8px] font-black uppercase text-muted-foreground">Rankings</p>
                    </div>
                  </div>

                  {/* Progreso hacia licencia */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-widest">
                      <span className="text-muted-foreground flex items-center gap-1"><Gift className="size-3" /> Licencia Gratis</span>
                      <span className="text-amber-500">{pointsData.licenseProgress.pointsCurrent}/{pointsData.licenseProgress.pointsNeeded} pts</span>
                    </div>
                    <div className="h-3 bg-muted/50 rounded-full overflow-hidden">
                      <motion.div
                        initial={{ width: 0 }}
                        animate={{ width: `${pointsData.licenseProgress.progressPercent}%` }}
                        transition={{ duration: 1, ease: 'easeOut' }}
                        className="h-full rounded-full"
                        style={{
                          background: 'linear-gradient(90deg, oklch(0.82 0.20 85), oklch(0.65 0.29 350))',
                          boxShadow: '0 0 10px oklch(0.82 0.20 85 / 0.5)',
                        }}
                      />
                    </div>
                    <p className="text-[9px] text-muted-foreground text-center">
                    {pointsData.licenseProgress.canRedeem
                      ? '¡Ya puedes canjear 1 año de licencia gratis! 🎉'
                      : `Te faltan ${pointsData.licenseProgress.pointsRemaining} pts para 1 año gratis`}
                    </p>
                    {pointsData.licenseProgress.canRedeem && (
                      <Button
                        className="w-full h-11 rounded-xl font-black uppercase tracking-widest text-[10px] text-white shadow-lg border-none"
                        style={{
                          background: 'linear-gradient(90deg, oklch(0.82 0.20 85), oklch(0.65 0.29 350))',
                        }}
                        onClick={handleRedeem}
                        disabled={redeeming}
                      >
                        {redeeming
                          ? <Loader2 className="size-4 mr-2 animate-spin" />
                          : <Gift className="size-4 mr-2" />}
                        {redeeming ? 'Canjeando...' : 'Canjear 1 año de licencia'}
                      </Button>
                    )}
                  </div>
                </motion.div>

                {/* Historial de transacciones */}
                {pointsData.transactions.length > 0 && (
                  <div className="glass-card-premium rounded-2xl overflow-hidden">
                    <div className="p-4 border-b border-border/20">
                      <h3 className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Historial de Puntos</h3>
                    </div>
                    <div className="divide-y divide-border/20 max-h-[300px] overflow-y-auto premium-scrollbar">
                      {pointsData.transactions.map((tx) => (
                        <div key={tx.id} className="p-3 flex items-center gap-3">
                          <div className={`size-8 rounded-lg flex items-center justify-center shrink-0 ${
                            tx.amount > 0 ? 'bg-success/10' : 'bg-destructive/10'
                          }`}>
                            {tx.amount > 0 ? <Plus className="size-4 text-success" /> : <X className="size-4 text-destructive" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-bold text-foreground truncate">{tx.description || tx.reason}</p>
                            <p className="text-[9px] text-muted-foreground">{formatDate(tx.createdAt)}</p>
                          </div>
                          <span className={`text-sm font-black ${tx.amount > 0 ? 'text-success' : 'text-destructive'}`}>
                            {tx.amount > 0 ? '+' : ''}{tx.amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </TabsContent>

          {/* TAB: CLUBES (V5 Fase E — liga digital y clubes, P4) */}
          <TabsContent value="clubs">
            <ClubsSection />
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}
