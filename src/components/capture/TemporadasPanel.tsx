// ============================================
// TEMPORADAS PANEL — V5 Fase D «Capturas pro» (P3-1/P3-2/P3-4)
// ============================================
// Pestaña de Capturas: temporadas → jornadas → ranking de velocidad.
// Offline-first (criterio de salida de la fase «ciclo offline de
// jornada»): crear temporada, abrir/cerrar jornada y el ranking se
// computan sobre el ESPEJO local con el MOTOR PURO de velocidad
// (src/lib/speed.ts — la misma fórmula del servidor: cero deriva);
// las mutaciones van al outbox por syncMutate y sincronizan solas al
// reconectar. La «temporada por omisión» (capturas sin jornada — la
// historia v4) se materializa como tarjeta virtual.
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Calendar, Flag, MapPin, Plus, Timer, Trash2, Trophy, Wind, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { useAppStore } from '@/store/app-store';
import { getCachedRows, cacheRows, syncMutate } from '@/lib/sync/engine';
import { genId, type SyncRow } from '@/lib/sync/types';
import { computeVelocityMPerMin, aggregateVelocity, formatVelocity } from '@/lib/speed';
import { fetchAllPages } from '@/lib/list-pages';

// ============================================
// Tipos del panel (espejo + REST — mismas filas)
// ============================================
interface RoundData {
  id: string;
  seasonId: string | null;
  number: number;
  date: string;
  releasePoint: string | null;
  distanceKm: number | null;
  releaseTime: string | null;
  status: string;
  notes: string | null;
}

interface SeasonData {
  id: string;
  name: string;
  startDate: string | null;
  endDate: string | null;
  notes: string | null;
}

interface CaptureLite {
  id: string;
  capturerPigeonId: string;
  roundId: string | null;
  captureTime: string | null;
}

interface RankingRow {
  pigeonId: string;
  name: string;
  captures: number;
  avgVelocity: number | null;
  bestVelocity: number | null;
}

// ============================================
// Utilidades puras del panel
// ============================================
function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

// ============================================
// Diálogo: Nueva temporada (offline-first por syncMutate)
// ============================================
function NewSeasonDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (!name.trim()) {
      toast.error('Ponle un nombre a la temporada');
      return;
    }
    setSubmitting(true);
    try {
      // Offline-first: al outbox por syncMutate (online = push inmediato)
      const result = await syncMutate('seasons', 'create', {
        data: {
          name: name.trim(),
          startDate: startDate || null,
          endDate: endDate || null,
        },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Temporada guardada offline — sincroniza al reconectar' : 'Temporada creada');
        onCreated();
        onClose();
      } else {
        toast.error(result.error || 'Error al crear la temporada');
      }
    } catch {
      toast.error('Error al procesar el registro');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-6">
      <motion.div
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="glass-card w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-4 bg-background"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black uppercase tracking-tighter">Nueva Temporada</h3>
          <button onClick={onClose} className="size-9 rounded-xl glass-card flex items-center justify-center">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Nombre *</label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Temporada 2027"
              maxLength={80}
              className="h-12 rounded-2xl glass-card border-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Inicio</label>
              <Input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Cierre</label>
              <Input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
          </div>
        </div>
        <Button
          onClick={submit}
          disabled={submitting}
          className="w-full h-12 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white font-black uppercase tracking-tight"
        >
          {submitting ? 'Guardando…' : 'Crear temporada'}
        </Button>
      </motion.div>
    </div>
  );
}

// ============================================
// Diálogo: Nueva jornada (offline-first)
// ============================================
function NewRoundDialog({
  seasonId,
  nextNumber,
  onClose,
  onCreated,
}: {
  seasonId: string | null;
  nextNumber: number;
  onClose: () => void;
  onCreated: () => void;
}) {
  const [number, setNumber] = useState(String(nextNumber));
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [releasePoint, setReleasePoint] = useState('');
  const [distanceKm, setDistanceKm] = useState('');
  const [releaseTime, setReleaseTime] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    const n = Number(number);
    if (!Number.isInteger(n) || n < 1) {
      toast.error('El número de jornada debe ser un entero positivo');
      return;
    }
    if (!date) {
      toast.error('La fecha de la jornada es obligatoria');
      return;
    }
    if (distanceKm && (Number(distanceKm) <= 0 || Number.isNaN(Number(distanceKm)))) {
      toast.error('La distancia debe ser un número positivo (km)');
      return;
    }
    setSubmitting(true);
    try {
      // Offline-first: jornada al outbox — el ciclo jornada→captura
      // corre completo sin red (criterio de salida de la fase)
      const result = await syncMutate('rounds', 'create', {
        data: {
          seasonId,
          number: n,
          date: new Date(date).toISOString(),
          releasePoint: releasePoint.trim() || null,
          distanceKm: distanceKm ? Number(distanceKm) : null,
          releaseTime: releaseTime || null,
        },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Jornada abierta offline — sincroniza al reconectar' : 'Jornada abierta');
        onCreated();
        onClose();
      } else {
        toast.error(result.error || 'Error al abrir la jornada');
      }
    } catch {
      toast.error('Error al procesar el registro');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-6">
      <motion.div
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="glass-card w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-4 bg-background"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black uppercase tracking-tighter">Nueva Jornada</h3>
          <button onClick={onClose} className="size-9 rounded-xl glass-card flex items-center justify-center">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Nº jornada *</label>
              <Input
                type="number"
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fecha *</label>
              <Input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Punto de suelta</label>
            <Input
              value={releasePoint}
              onChange={(e) => setReleasePoint(e.target.value)}
              placeholder="Ej: Loma del Sur"
              maxLength={120}
              className="h-12 rounded-2xl glass-card border-none"
            />
            <p className="text-[9px] text-muted-foreground mt-1">
              Solo el nombre — sin coordenadas (privacidad por defecto)
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Distancia (km)</label>
              <Input
                type="number"
                inputMode="decimal"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                placeholder="Ej: 12.5"
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Hora suelta</label>
              <Input
                type="time"
                value={releaseTime}
                onChange={(e) => setReleaseTime(e.target.value)}
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
          </div>
          <p className="text-[9px] text-muted-foreground">
            Con distancia y hora de suelta, cada captura de la jornada computa su VELOCIDAD (m/min) — el ranking de la temporada.
          </p>
        </div>
        <Button
          onClick={submit}
          disabled={submitting}
          className="w-full h-12 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white font-black uppercase tracking-tight"
        >
          {submitting ? 'Guardando…' : 'Abrir jornada'}
        </Button>
      </motion.div>
    </div>
  );
}

// ============================================
// Panel principal
// ============================================
export function TemporadasPanel() {
  const [loading, setLoading] = useState(true);
  const [seasons, setSeasons] = useState<SeasonData[]>([]);
  const [rounds, setRounds] = useState<RoundData[]>([]);
  const [captures, setCaptures] = useState<CaptureLite[]>([]);
  const [pigeonNames, setPigeonNames] = useState<Map<string, string>>(new Map());
  const [showNewSeason, setShowNewSeason] = useState(false);
  const [expandedSeason, setExpandedSeason] = useState<string | null>(null);
  const [showNewRoundFor, setShowNewRoundFor] = useState<string | null>(null);
  const [showRankingFor, setShowRankingFor] = useState<string | null>(null);

  // Carga: espejo al instante (offline) → refresco online (actualiza espejo)
  useEffect(() => {
    async function load() {
      // 1. Espejo local (offline-first): temporadas + jornadas + capturas
      try {
        const [seasonRows, roundRows, captureRows, pigeonRows] = await Promise.all([
          getCachedRows('seasons'),
          getCachedRows('rounds'),
          getCachedRows('captures'),
          getCachedRows('pigeons'),
        ]);
        if (seasonRows.length > 0 || roundRows.length > 0) {
          setSeasons(seasonRows.map((s) => ({
            id: String(s.id),
            name: String(s.name ?? ''),
            startDate: (s.startDate as string | null) ?? null,
            endDate: (s.endDate as string | null) ?? null,
            notes: (s.notes as string | null) ?? null,
          })));
          setRounds(roundRows.map((r) => ({
            id: String(r.id),
            seasonId: (r.seasonId as string | null) ?? null,
            number: Number(r.number ?? 1),
            date: String(r.date ?? ''),
            releasePoint: (r.releasePoint as string | null) ?? null,
            distanceKm: (r.distanceKm as number | null) ?? null,
            releaseTime: (r.releaseTime as string | null) ?? null,
            status: String(r.status ?? 'OPEN'),
            notes: (r.notes as string | null) ?? null,
          })));
        }
        if (captureRows.length > 0) {
          setCaptures(captureRows.map((c) => ({
            id: String(c.id),
            capturerPigeonId: String(c.capturerPigeonId ?? ''),
            roundId: (c.roundId as string | null) ?? null,
            captureTime: (c.captureTime as string | null) ?? null,
          })));
        }
        if (pigeonRows.length > 0) {
          setPigeonNames(new Map(pigeonRows.map((p) => [String(p.id), String(p.name ?? '—')])));
        }
      } catch { /* espejo no disponible */ }

      // 2. Refresco online (espejo fresco para la próxima)
      setLoading(true);
      try {
        const [seasonRows, roundRows, captureRows] = await Promise.all([
          fetchAllPages<SeasonData & { id: string }>('/api/seasons'),
          fetchAllPages<RoundData>('/api/rounds'),
          fetchAllPages<CaptureLite & Record<string, unknown>>('/api/captures'),
        ]);
        // La lista online trae la temporada por omisión (id 'default') —
        // el panel la computa del espejo igual; se descarta la virtual
        setSeasons(seasonRows.filter((s) => s.id !== 'default'));
        setRounds(roundRows);
        setCaptures(captureRows);
        void cacheRows('seasons', seasonRows.filter((s) => s.id !== 'default'));
        void cacheRows('rounds', roundRows);
      } catch {
        // Sin red: el espejo (si cargó) queda en pantalla
      } finally {
        setLoading(false);
      }
    }
    load();
  }, []);

  // «Temporada por omisión»: capturas sin jornada + jornadas sueltas
  const defaultBucket = useMemo(() => {
    const defaultRounds = rounds.filter((r) => !r.seasonId);
    const defaultCaptures = captures.filter((c) => !c.roundId);
    return { rounds: defaultRounds, captures: defaultCaptures };
  }, [rounds, captures]);

  // Conteos por temporada
  const seasonStats = useMemo(() => {
    const stats = new Map<string, { roundCount: number; captureCount: number; openRounds: number }>();
    for (const r of rounds) {
      if (!r.seasonId) continue;
      const s = stats.get(r.seasonId) ?? { roundCount: 0, captureCount: 0, openRounds: 0 };
      s.roundCount += 1;
      if (r.status === 'OPEN') s.openRounds += 1;
      stats.set(r.seasonId, s);
    }
    for (const c of captures) {
      if (!c.roundId) continue;
      const round = rounds.find((r) => r.id === c.roundId);
      if (!round?.seasonId) continue;
      const s = stats.get(round.seasonId) ?? { roundCount: 0, captureCount: 0, openRounds: 0 };
      s.captureCount += 1;
      stats.set(round.seasonId, s);
    }
    return stats;
  }, [rounds, captures]);

  // Ranking de velocidad de una temporada (motor puro — mismo número
  // que el servidor; computable SIN RED sobre el espejo)
  const buildRanking = (seasonId: string | null): RankingRow[] => {
    const seasonRounds = rounds.filter((r) =>
      seasonId === 'default' ? !r.seasonId : r.seasonId === seasonId,
    );
    const roundById = new Map(seasonRounds.map((r) => [r.id, r]));
    const byCaptor = new Map<string, { captures: number; velocities: Array<number | null> }>();
    for (const c of captures) {
      if (!c.roundId) continue;
      const round = roundById.get(c.roundId);
      if (!round) continue;
      const entry = byCaptor.get(c.capturerPigeonId) ?? { captures: 0, velocities: [] };
      entry.captures += 1;
      entry.velocities.push(computeVelocityMPerMin(round.distanceKm, round.releaseTime, c.captureTime));
      byCaptor.set(c.capturerPigeonId, entry);
    }
    const ranking = [...byCaptor.entries()].map(([pigeonId, v]) => {
      const { avg, best } = aggregateVelocity(v.velocities);
      return {
        pigeonId,
        name: pigeonNames.get(pigeonId) ?? '—',
        captures: v.captures,
        avgVelocity: avg,
        bestVelocity: best,
      };
    });
    ranking.sort((a, b) => {
      if (a.avgVelocity !== null && b.avgVelocity !== null) return b.avgVelocity - a.avgVelocity;
      if (a.avgVelocity !== null) return -1;
      if (b.avgVelocity !== null) return 1;
      return b.captures - a.captures;
    });
    return ranking;
  };

  // Mutaciones offline-first: cerrar jornada / borrar jornada / borrar temporada
  const closeRound = async (round: RoundData) => {
    const result = await syncMutate('rounds', 'update', {
      id: round.id,
      data: { status: 'CLOSED' },
    });
    if (result.ok) {
      setRounds((prev) => prev.map((r) => (r.id === round.id ? { ...r, status: 'CLOSED' } : r)));
      toast.success(result.queued ? 'Jornada cerrada offline — sincroniza al reconectar' : 'Jornada cerrada');
    } else {
      toast.error(result.error || 'Error al cerrar la jornada');
    }
  };

  const deleteRound = async (round: RoundData) => {
    const result = await syncMutate('rounds', 'delete', { id: round.id });
    if (result.ok) {
      setRounds((prev) => prev.filter((r) => r.id !== round.id));
      setCaptures((prev) => prev.map((c) => (c.roundId === round.id ? { ...c, roundId: null } : c)));
      toast.success('Jornada eliminada — sus capturas pasan a la temporada por omisión');
    } else {
      toast.error(result.error || 'Error al eliminar la jornada');
    }
  };

  const deleteSeason = async (season: SeasonData) => {
    const result = await syncMutate('seasons', 'delete', { id: season.id });
    if (result.ok) {
      setSeasons((prev) => prev.filter((s) => s.id !== season.id));
      setRounds((prev) => prev.map((r) => (r.seasonId === season.id ? { ...r, seasonId: null } : r)));
      toast.success('Temporada eliminada — las capturas no se tocan');
    } else {
      toast.error(result.error || 'Error al eliminar la temporada');
    }
  };

  const refreshAfterMutation = () => {
    // Re-leer el espejo (la proyección optimista ya corrió en syncMutate)
    void (async () => {
      try {
        const [seasonRows, roundRows] = await Promise.all([getCachedRows('seasons'), getCachedRows('rounds')]);
        setSeasons(seasonRows.map((s) => ({
          id: String(s.id), name: String(s.name ?? ''),
          startDate: (s.startDate as string | null) ?? null,
          endDate: (s.endDate as string | null) ?? null,
          notes: (s.notes as string | null) ?? null,
        })));
        setRounds(roundRows.map((r) => ({
          id: String(r.id), seasonId: (r.seasonId as string | null) ?? null,
          number: Number(r.number ?? 1), date: String(r.date ?? ''),
          releasePoint: (r.releasePoint as string | null) ?? null,
          distanceKm: (r.distanceKm as number | null) ?? null,
          releaseTime: (r.releaseTime as string | null) ?? null,
          status: String(r.status ?? 'OPEN'), notes: (r.notes as string | null) ?? null,
        })));
      } catch { /* espejo no disponible */ }
    })();
  };

  const renderSeasonCard = (season: SeasonData, isDefault: boolean) => {
    const stats = isDefault
      ? { roundCount: defaultBucket.rounds.length, captureCount: defaultBucket.captures.length, openRounds: defaultBucket.rounds.filter((r) => r.status === 'OPEN').length }
      : seasonStats.get(season.id) ?? { roundCount: 0, captureCount: 0, openRounds: 0 };
    const expanded = expandedSeason === season.id;
    const seasonRounds = (isDefault ? defaultBucket.rounds : rounds.filter((r) => r.seasonId === season.id))
      .slice()
      .sort((a, b) => (a.date < b.date ? 1 : -1));

    return (
      <motion.div layout className="glass-card rounded-3xl p-5 space-y-4">
        <button className="w-full text-left" onClick={() => setExpandedSeason(expanded ? null : season.id)}>
          <div className="flex items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-black uppercase tracking-tight truncate">{season.name}</h3>
                {isDefault && <Badge className="bg-muted/50 text-muted-foreground text-[8px] font-black">POR OMISSIÓN</Badge>}
              </div>
              <p className="text-[10px] text-muted-foreground">
                {fmtDate(season.startDate)} — {fmtDate(season.endDate)}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0 text-center">
              <div className="px-2">
                <p className="text-base font-black">{stats.roundCount}</p>
                <p className="text-[8px] font-black uppercase text-muted-foreground">Jornadas</p>
              </div>
              <div className="px-2">
                <p className="text-base font-black">{stats.captureCount}</p>
                <p className="text-[8px] font-black uppercase text-muted-foreground">Capturas</p>
              </div>
            </div>
          </div>
        </button>

        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="space-y-3 overflow-hidden"
            >
              {seasonRounds.map((r) => {
                const roundCaptures = captures.filter((c) => c.roundId === r.id);
                const { avg, best } = aggregateVelocity(
                  roundCaptures.map((c) =>
                    computeVelocityMPerMin(r.distanceKm, r.releaseTime, c.captureTime),
                  ),
                );
                return (
                  <div key={r.id} className="rounded-2xl bg-muted/20 p-4 space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-black uppercase tracking-widest text-cyan-500">JORNADA {r.number}</span>
                        <span className="text-[10px] text-muted-foreground">{fmtDate(r.date)}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        {r.status === 'OPEN' ? (
                          <Badge className="bg-emerald-500/10 text-emerald-500 text-[8px] font-black border-none">ABIERTA</Badge>
                        ) : (
                          <Badge className="bg-muted/50 text-muted-foreground text-[8px] font-black border-none">CERRADA</Badge>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-4 flex-wrap text-[10px] text-muted-foreground">
                      {r.releasePoint && (
                        <span className="flex items-center gap-1"><MapPin className="size-3" />{r.releasePoint}</span>
                      )}
                      {r.distanceKm != null && (
                        <span className="flex items-center gap-1"><Flag className="size-3" />{r.distanceKm} km</span>
                      )}
                      {r.releaseTime && (
                        <span className="flex items-center gap-1"><Timer className="size-3" />Suelta {r.releaseTime}</span>
                      )}
                      <span className="flex items-center gap-1"><Zap className="size-3" />{roundCaptures.length} capturas</span>
                    </div>
                    {(avg !== null || best !== null) && (
                      <p className="text-[10px] font-bold text-cyan-400">
                        Velocidad: prom {formatVelocity(avg)} · mejor {formatVelocity(best)}
                      </p>
                    )}
                    <div className="flex gap-2 pt-1">
                      {r.status === 'OPEN' && (
                        <button
                          onClick={() => closeRound(r)}
                          className="text-[9px] font-black uppercase tracking-widest px-3 py-1.5 rounded-xl bg-muted/40 hover:bg-muted/60 transition-colors"
                        >
                          Cerrar jornada
                        </button>
                      )}
                      <button
                        onClick={() => deleteRound(r)}
                        className="text-[9px] font-black uppercase tracking-widest px-3 py-1.5 rounded-xl text-red-400/80 hover:text-red-400 transition-colors flex items-center gap-1"
                      >
                        <Trash2 className="size-3" /> Eliminar
                      </button>
                    </div>
                  </div>
                );
              })}
              {seasonRounds.length === 0 && (
                <p className="text-[10px] text-muted-foreground text-center py-4">
                  Sin jornadas todavía — abre la primera.
                </p>
              )}
              <div className="flex gap-2 flex-wrap">
                {!isDefault && (
                  <button
                    onClick={() => setShowNewRoundFor(season.id)}
                    className="text-[9px] font-black uppercase tracking-widest px-4 py-2 rounded-xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white"
                  >
                    + Jornada
                  </button>
                )}
                <button
                  onClick={() => setShowRankingFor(showRankingFor === season.id ? null : season.id)}
                  className="text-[9px] font-black uppercase tracking-widest px-4 py-2 rounded-xl bg-muted/40 hover:bg-muted/60 transition-colors flex items-center gap-1"
                >
                  <Trophy className="size-3" /> Ranking velocidad
                </button>
                {!isDefault && (
                  <button
                    onClick={() => deleteSeason(season)}
                    className="text-[9px] font-black uppercase tracking-widest px-4 py-2 rounded-xl text-red-400/80 hover:text-red-400 transition-colors ml-auto flex items-center gap-1"
                  >
                    <Trash2 className="size-3" /> Eliminar temporada
                  </button>
                )}
              </div>
              {showRankingFor === season.id && (
                <div className="rounded-2xl bg-muted/20 p-4 space-y-2">
                  {buildRanking(isDefault ? 'default' : season.id).map((row, i) => (
                    <div key={row.pigeonId} className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[10px] font-black text-cyan-500 w-4">{i + 1}.</span>
                        <span className="text-xs font-bold truncate">{row.name}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 text-[10px]">
                        <span className="text-muted-foreground">{row.captures} cap.</span>
                        <span className="font-black text-cyan-400">{formatVelocity(row.avgVelocity)}</span>
                      </div>
                    </div>
                  ))}
                  {buildRanking(isDefault ? 'default' : season.id).length === 0 && (
                    <p className="text-[10px] text-muted-foreground text-center py-2">
                      Sin capturas en jornadas todavía — el ranking vive de las capturas con jornada.
                    </p>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    );
  };

  return (
    <div className="space-y-4">
      {/* Cabecera de acción */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 opacity-50">
          <Calendar className="size-3 text-cyan-500" />
          <h2 className="text-[10px] font-black uppercase tracking-widest">Temporadas y Jornadas</h2>
        </div>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => setShowNewSeason(true)}
          className="size-9 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white shadow-lg flex items-center justify-center"
        >
          <Plus className="size-5" />
        </motion.button>
      </div>

      {loading && seasons.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map((i) => <Skeleton key={i} className="h-24 w-full rounded-3xl" />)}
        </div>
      ) : seasons.length === 0 && defaultBucket.rounds.length === 0 && defaultBucket.captures.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
          <div className="size-16 rounded-3xl bg-muted/30 flex items-center justify-center">
            <Calendar className="size-8 text-muted-foreground/30" />
          </div>
          <h3 className="text-sm font-black uppercase">Sin Temporadas</h3>
          <p className="text-xs text-muted-foreground max-w-[240px]">
            Crea tu primera temporada, abre jornadas con distancia y hora de suelta, y el ranking de velocidad nace solo.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {seasons.map((s) => <div key={s.id}>{renderSeasonCard(s, false)}</div>)}
          {/* La «temporada por omisión» siempre visible al final */}
          <div>{renderSeasonCard(
            {
              id: 'default',
              name: 'Capturas sin temporada',
              startDate: null,
              endDate: null,
              notes: null,
            },
            true,
          )}</div>
        </div>
      )}

      {/* Diálogos */}
      {showNewSeason && (
        <NewSeasonDialog
          onClose={() => setShowNewSeason(false)}
          onCreated={refreshAfterMutation}
        />
      )}
      {showNewRoundFor && (
        <NewRoundDialog
          seasonId={showNewRoundFor === 'default' ? null : showNewRoundFor}
          nextNumber={
            (showNewRoundFor === 'default'
              ? defaultBucket.rounds.length
              : rounds.filter((r) => r.seasonId === showNewRoundFor).length) + 1
          }
          onClose={() => setShowNewRoundFor(null)}
          onCreated={refreshAfterMutation}
        />
      )}
    </div>
  );
}
