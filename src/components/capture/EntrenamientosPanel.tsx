// ============================================
// ENTRENAMIENTOS PANEL — V5 Fase D «Capturas pro» (P3-5)
// ============================================
// Pestaña de Capturas: registro de las tiradas de entrenamiento con el
// grupo de ejemplares que participó. Offline-first: crear/eliminar van
// al outbox por syncMutate (entidad sincronizada) y el grupo viaja como
// pigeonIds en la op — el push del servidor lo convierte en filas del
// pivote (patrón pacientes de tratamientos).
// ============================================
'use client';

import { useState, useEffect, useMemo } from 'react';
import { motion } from 'framer-motion';
import { Dumbbell, Plus, Timer, Trash2, Users, X, Flag } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { getCachedRows, cacheRows, syncMutate } from '@/lib/sync/engine';
import type { SyncRow } from '@/lib/sync/types';
import { fetchAllPages } from '@/lib/list-pages';

// ============================================
// Tipos del panel (espejo + REST — mismas filas)
// ============================================
interface TrainingData {
  id: string;
  date: string;
  distanceKm: number | null;
  durationMin: number | null;
  notes: string | null;
  pigeonIds: string[];
}

interface ExistingPigeon {
  id: string;
  name: string;
  role: string;
  photo: string | null;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  } catch {
    return '—';
  }
}

// ============================================
// Diálogo: Nuevo entrenamiento (offline-first)
// ============================================
function NewTrainingDialog({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [distanceKm, setDistanceKm] = useState('');
  const [durationMin, setDurationMin] = useState('');
  const [notes, setNotes] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pigeons, setPigeons] = useState<ExistingPigeon[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    // Elegibles: espejo local (offline-first) + refresco online
    void (async () => {
      try {
        const rows = await getCachedRows('pigeons');
        const alive = rows.filter((p) => p.status === 'ACTIVE');
        if (alive.length > 0) {
          setPigeons(alive.map((p) => ({
            id: String(p.id),
            name: String(p.name ?? ''),
            role: String(p.role ?? 'UNDEFINED'),
            photo: (p.photo as string | null) ?? null,
          })));
        }
      } catch { /* espejo no disponible */ }
      try {
        const rows = await fetchAllPages<ExistingPigeon>('/api/pigeons?status=ACTIVE');
        setPigeons(rows);
      } catch { /* sin red: espejo */ }
    })();
  }, []);

  const togglePigeon = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (!date) {
      toast.error('La fecha del entrenamiento es obligatoria');
      return;
    }
    setSubmitting(true);
    try {
      // Offline-first: entrenamiento al outbox con su grupo (pigeonIds —
      // el push del sync lo materializa como filas del pivote)
      const result = await syncMutate('trainings', 'create', {
        data: {
          date: new Date(date).toISOString(),
          distanceKm: distanceKm ? Number(distanceKm) : null,
          durationMin: durationMin ? Number(durationMin) : null,
          notes: notes.trim() || null,
          pigeonIds: selectedIds,
        },
      });
      if (result.ok) {
        toast.success(result.queued ? 'Entrenamiento guardado offline — sincroniza al reconectar' : 'Entrenamiento registrado');
        onCreated();
        onClose();
      } else {
        toast.error(result.error || 'Error al registrar el entrenamiento');
      }
    } catch {
      toast.error('Error al procesar el registro');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto no-scrollbar bg-black/60 backdrop-blur-sm p-0 sm:p-6 flex items-end sm:items-center justify-center">
      <motion.div
        initial={{ y: 60, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        className="glass-card w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl p-6 space-y-4 bg-background max-h-[90vh] overflow-y-auto no-scrollbar"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black uppercase tracking-tighter">Nuevo Entrenamiento</h3>
          <button onClick={onClose} className="size-9 rounded-xl glass-card flex items-center justify-center">
            <X className="size-4" />
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Fecha *</label>
            <Input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="h-12 rounded-2xl glass-card border-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Distancia (km)</label>
              <Input
                type="number"
                inputMode="decimal"
                value={distanceKm}
                onChange={(e) => setDistanceKm(e.target.value)}
                placeholder="Ej: 15"
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
            <div>
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Duración (min)</label>
              <Input
                type="number"
                inputMode="numeric"
                value={durationMin}
                onChange={(e) => setDurationMin(e.target.value)}
                placeholder="Ej: 90"
                className="h-12 rounded-2xl glass-card border-none"
              />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Notas</label>
            <Input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observaciones del tirón"
              maxLength={500}
              className="h-12 rounded-2xl glass-card border-none"
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Grupo del tirón ({selectedIds.length})
              </label>
              {selectedIds.length > 0 && (
                <button
                  onClick={() => setSelectedIds([])}
                  className="text-[9px] font-black uppercase text-muted-foreground"
                >
                  Limpiar
                </button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto no-scrollbar">
              {pigeons.map((p) => (
                <button
                  key={p.id}
                  onClick={() => togglePigeon(p.id)}
                  className={`rounded-xl px-3 py-2 text-left text-[10px] font-bold transition-colors border ${
                    selectedIds.includes(p.id)
                      ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                      : 'bg-muted/20 border-transparent text-foreground/70'
                  }`}
                >
                  {p.name}
                </button>
              ))}
              {pigeons.length === 0 && (
                <p className="col-span-2 text-[10px] text-muted-foreground text-center py-3">
                  Sin palomas activas — registra ejemplares primero.
                </p>
              )}
            </div>
          </div>
        </div>
        <Button
          onClick={submit}
          disabled={submitting}
          className="w-full h-12 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white font-black uppercase tracking-tight"
        >
          {submitting ? 'Guardando…' : 'Registrar entrenamiento'}
        </Button>
      </motion.div>
    </div>
  );
}

// ============================================
// Panel principal
// ============================================
export function EntrenamientosPanel() {
  const [loading, setLoading] = useState(true);
  const [trainings, setTrainings] = useState<TrainingData[]>([]);
  const [pigeonNames, setPigeonNames] = useState<Map<string, string>>(new Map());
  const [showNew, setShowNew] = useState(false);

  const loadMirror = () => {
    void (async () => {
      try {
        const [trainingRows, pigeonRows] = await Promise.all([
          getCachedRows('trainings'),
          getCachedRows('pigeons'),
        ]);
        setTrainings(trainingRows.map((t) => ({
          id: String(t.id),
          date: String(t.date ?? ''),
          distanceKm: (t.distanceKm as number | null) ?? null,
          durationMin: (t.durationMin as number | null) ?? null,
          notes: (t.notes as string | null) ?? null,
          pigeonIds: Array.isArray(t.pigeonIds) ? t.pigeonIds.map(String) : [],
        })));
        if (pigeonRows.length > 0) {
          setPigeonNames(new Map(pigeonRows.map((p) => [String(p.id), String(p.name ?? '—')])));
        }
      } catch { /* espejo no disponible */ }
    })();
  };

  useEffect(() => {
    loadMirror();
    void (async () => {
      setLoading(true);
      try {
        const rows = await fetchAllPages<TrainingData>('/api/trainings');
        setTrainings(rows);
        void cacheRows('trainings', rows);
      } catch {
        // Sin red: el espejo queda en pantalla
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const sorted = useMemo(
    () => trainings.slice().sort((a, b) => (a.date < b.date ? 1 : -1)),
    [trainings],
  );

  const deleteTraining = async (t: TrainingData) => {
    const result = await syncMutate('trainings', 'delete', { id: t.id });
    if (result.ok) {
      setTrainings((prev) => prev.filter((x) => x.id !== t.id));
      toast.success('Entrenamiento eliminado');
    } else {
      toast.error(result.error || 'Error al eliminar el entrenamiento');
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabecera de acción */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 opacity-50">
          <Dumbbell className="size-3 text-cyan-500" />
          <h2 className="text-[10px] font-black uppercase tracking-widest">Entrenamientos</h2>
        </div>
        <motion.button
          whileTap={{ scale: 0.9 }}
          onClick={() => setShowNew(true)}
          className="size-9 rounded-2xl bg-gradient-to-br from-cyan-600 to-teal-600 text-white shadow-lg flex items-center justify-center"
        >
          <Plus className="size-5" />
        </motion.button>
      </div>

      {loading && trainings.length === 0 ? (
        <div className="space-y-3">
          {[1, 2].map((i) => <Skeleton key={i} className="h-20 w-full rounded-3xl" />)}
        </div>
      ) : sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-14 text-center space-y-3">
          <div className="size-16 rounded-3xl bg-muted/30 flex items-center justify-center">
            <Dumbbell className="size-8 text-muted-foreground/30" />
          </div>
          <h3 className="text-sm font-black uppercase">Sin Entrenamientos</h3>
          <p className="text-xs text-muted-foreground max-w-[240px]">
            Registra las tiradas de preparación con el grupo que participó — tu diario de entrenamiento.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {sorted.map((t) => (
            <div key={t.id} className="glass-card rounded-3xl p-5 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-tight">{fmtDate(t.date)}</span>
                  {t.pigeonIds.length > 0 && (
                    <Badge className="bg-cyan-500/10 text-cyan-500 text-[8px] font-black border-none">
                      <Users className="size-2.5 mr-1" />
                      {t.pigeonIds.length}
                    </Badge>
                  )}
                </div>
                <button
                  onClick={() => deleteTraining(t)}
                  className="text-red-400/60 hover:text-red-400 transition-colors"
                >
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-4 flex-wrap text-[10px] text-muted-foreground">
                {t.distanceKm != null && (
                  <span className="flex items-center gap-1"><Flag className="size-3" />{t.distanceKm} km</span>
                )}
                {t.durationMin != null && (
                  <span className="flex items-center gap-1"><Timer className="size-3" />{t.durationMin} min</span>
                )}
              </div>
              {t.notes && <p className="text-[10px] text-muted-foreground leading-relaxed">{t.notes}</p>}
              {t.pigeonIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {t.pigeonIds.map((id) => (
                    <span key={id} className="rounded-full bg-muted/30 px-2.5 py-0.5 text-[9px] font-bold">
                      {pigeonNames.get(id) ?? '—'}
                    </span>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showNew && <NewTrainingDialog onClose={() => setShowNew(false)} onCreated={loadMirror} />}
    </div>
  );
}
