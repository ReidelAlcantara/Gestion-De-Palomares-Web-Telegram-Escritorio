'use client';

// ============================================
// SECCIÓN DE DEAD-LETTER + RESOLUTOR DE CONFLICTOS
// (PG-02 + PG-04, auditoría 2026-11-28)
// v4.15.0 (plan fase 2 §2.5): resolución campo a campo
// ============================================
// Muestra las operaciones que el servidor rechazó (validación tras 3
// intentos) o que entraron en conflicto con el estado del servidor.
//
// v4.9.0 conservaba la operación con opciones de reintentar o descartar
// — el conflicto ya no se perdía en silencio, pero el usuario no podía
// COMPARAR su versión con la del servidor.
//
// v4.15.0 (PG-04, plan fase 2 §2.5): el conflicto con estado servidor
// abre el RESOLUTOR — diff campo a campo ("tu versión" vs "versión del
// servidor", campos iguales colapsados) con tres decisiones explícitas:
// conservar servidor / conservar lo mío / resolver campo a campo (con
// selector por campo). Toda decisión queda registrada en la entrada
// (resolution + resolvedAt) como auditoría.
// ============================================
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, RefreshCw, Trash2, Columns3, Eye, EyeOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { deadLetterList, deadLetterRetry, deadLetterDiscard, resolveDeadLetter, type ResolveConflictResult } from '@/lib/sync/engine';
import {
  DEAD_LETTER_ACTION_LABELS,
  DEAD_LETTER_ENTITY_LABELS,
  type DeadLetterRow,
} from '@/lib/sync/types';
import { useOfflineSync } from '@/lib/offline-queue';
import { toast } from 'sonner';

/** Tope de rondas del merge (paridad con el motor — §2.4). */
const MAX_CONFLICT_ROUNDS = 3;

/** Etiquetas legibles de los campos habituales del diff (fallback: la clave). */
const FIELD_LABELS: Record<string, string> = {
  name: 'Nombre',
  ringNumber: 'Anilla',
  color: 'Color',
  breed: 'Raza',
  sex: 'Sexo',
  role: 'Rol',
  observations: 'Observaciones',
  photo: 'Foto',
  birthDate: 'Fecha de nacimiento',
  motherId: 'Madre',
  fatherId: 'Padre',
  status: 'Estado',
  bajaType: 'Tipo de baja',
  bajaDate: 'Fecha de baja',
  bajaReason: 'Motivo de baja',
  state: 'Estado del proceso',
  firstEggDate: '1er huevo',
  secondEggDate: '2do huevo',
  notes: 'Notas',
  failedReason: 'Motivo del fallo',
  useFosters: 'Con corredores',
  disease: 'Enfermedad',
  medication: 'Medicación',
  dosage: 'Dosis',
  frequency: 'Frecuencia',
  startDate: 'Inicio',
  endDate: 'Fin',
  veterinarian: 'Veterinario',
  isAllLoft: 'Todo el palomar',
  pigeonIds: 'Pacientes',
  type: 'Tipo',
  itemType: 'Tipo de ítem',
  value: 'Valor',
  contact: 'Contacto',
  articleName: 'Artículo',
  articleCategory: 'Categoría',
  articleDescription: 'Descripción',
  capturedName: 'Nombre capturado',
  capturedColor: 'Color capturado',
  capturedSex: 'Sexo capturado',
  capturedBreed: 'Raza capturada',
  captureDate: 'Fecha de captura',
  captureTime: 'Hora de captura',
  weatherConditions: 'Clima',
  loftName: 'Nombre del palomar',
  username: 'Usuario',
  location: 'Ubicación',
  loftPhoto: 'Foto del palomar',
};

/** Claves técnicas/enriquecimiento que no aportan al diff (§2.5: solo datos). */
const DIFF_HIDDEN_KEYS = new Set([
  'id', 'userId', 'createdAt', 'updatedAt', 'deletedAt',
  // enriquecimiento local de tratamientos (cacheado del GET online):
  // no es un campo real de la entidad
  'pigeons', 'pigeonCount', 'progress', 'isActive', 'duration',
]);

function formatDate(ms: number): string {
  try {
    return new Date(ms).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

/** Resumen legible de una op: "Alta de Paloma" / "Edición de Tratamiento". */
function describeOp(row: DeadLetterRow): string {
  const action = DEAD_LETTER_ACTION_LABELS[row.action] ?? row.action;
  const entity = DEAD_LETTER_ENTITY_LABELS[row.entity] ?? row.entity;
  const name =
    (typeof row.data?.name === 'string' && row.data.name) ||
    (typeof row.data?.capturedName === 'string' && row.data.capturedName) ||
    (typeof row.data?.disease === 'string' && row.data.disease) ||
    (typeof row.data?.value === 'string' && row.data.value) ||
    (typeof row.data?.loftName === 'string' && row.data.loftName) ||
    '';
  return `${action} de ${entity}${name ? `: "${name}"` : ''}`;
}

function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

/** Valor legible para el diff (escalares; estructuras en JSON compacto). */
function formatValue(v: unknown): string {
  if (v === null || v === undefined) return '(vacío)';
  if (typeof v === 'boolean') return v ? 'Sí' : 'No';
  if (typeof v === 'string') {
    // Fechas ISO → fecha corta legible; el resto tal cual
    if (/^\d{4}-\d{2}-\d{2}T/.test(v)) {
      try {
        return new Date(v).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
      } catch {
        return v;
      }
    }
    return v.length > 60 ? `${v.slice(0, 57)}…` : v;
  }
  if (typeof v === 'number') return String(v);
  try {
    const s = JSON.stringify(v);
    return s && s.length > 60 ? `${s.slice(0, 57)}…` : (s ?? '(vacío)');
  } catch {
    return String(v);
  }
}

function valuesEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

/** Fila del diff: un campo con sus dos versiones. */
interface DiffField {
  key: string;
  local: unknown;
  server: unknown;
  differs: boolean;
}

/**
 * Difiere localState vs serverState campo a campo (§2.5.2). Solo campos de
 * datos (las claves técnicas/enriquecimiento quedan fuera); los iguales se
 * reportan colapsados (differs=false) y solo los DISTINTOS se expanden.
 */
function buildDiff(local: Record<string, unknown> | null, server: Record<string, unknown> | null): DiffField[] {
  const keys = new Set<string>([...Object.keys(local ?? {}), ...Object.keys(server ?? {})]);
  const fields: DiffField[] = [];
  for (const key of keys) {
    if (DIFF_HIDDEN_KEYS.has(key)) continue;
    const l = local?.[key];
    const s = server?.[key];
    fields.push({ key, local: l, server: s, differs: !valuesEqual(l, s) });
  }
  return fields.sort((a, b) => Number(b.differs) - Number(a.differs));
}

/** ¿Esta entrada admite el RESOLUTOR (conflicto con estado servidor)? */
function isResolvable(row: DeadLetterRow): boolean {
  return row.reason === 'conflict' && (row.serverDeleted === true || row.serverState != null);
}

export function SyncDeadLetterSection() {
  const { failed } = useOfflineSync();
  const [rows, setRows] = useState<DeadLetterRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'retry-all' | 'discard-all' | string | null>(null);
  // v4.15.0: entrada cuyo diff está expandido (campo a campo) + selección
  // por campo (true = mi versión, false = la del servidor)
  const [diffOpenFor, setDiffOpenFor] = useState<string | null>(null);
  const [pickLocal, setPickLocal] = useState<Record<string, boolean>>({});
  const [showEqualFields, setShowEqualFields] = useState<Record<string, boolean>>({});

  const reload = useCallback(async () => {
    try {
      setRows(await deadLetterList());
    } catch {
      /* sin almacenamiento local: no hay dead-letter que gestionar */
    }
  }, []);

  // Cargar al montar, al cambiar el contador y al abrir el desplegable.
  // El setState vive en la continuación de la promesa (asíncrona), no
  // en el cuerpo síncrono del effect (regla set-state-in-effect de
  // react-hooks v6): el effect solo DISPARA la carga externa.
  useEffect(() => {
    let cancelled = false;
    deadLetterList()
      .then((all) => {
        if (!cancelled) setRows(all);
      })
      .catch(() => {
        /* sin almacenamiento local: no hay dead-letter que gestionar */
      });
    return () => {
      cancelled = true;
    };
  }, [failed, open]);

  // Nada que mostrar hasta que existan operaciones activas (las resueltas
  // se conservan como auditoría en la DLQ, no mantienen la sección abierta)
  if (failed === 0) return null;

  const activeRows = (rows ?? []).filter((r) => (r.resolution ?? null) === null);
  const resolvedRows = (rows ?? []).filter((r) => (r.resolution ?? null) !== null);

  const handleRetry = async (clientOpId?: string) => {
    setBusy(clientOpId ?? 'retry-all');
    try {
      const n = await deadLetterRetry(clientOpId ? [clientOpId] : undefined);
      toast.success(n === 1 ? 'Operación devuelta a la cola de sincronización' : `${n} operaciones devueltas a la cola`);
      await reload();
    } catch {
      toast.error('No se pudo reintentar la operación');
    } finally {
      setBusy(null);
    }
  };

  const handleDiscard = async (clientOpId?: string) => {
    setBusy(clientOpId ?? 'discard-all');
    try {
      const n = await deadLetterDiscard(clientOpId ? [clientOpId] : undefined);
      toast.info(n === 1 ? 'Operación descartada: se conserva la versión del servidor' : `${n} operaciones descartadas`);
      await reload();
    } catch {
      toast.error('No se pudo descartar la operación');
    } finally {
      setBusy(null);
    }
  };

  // v4.15.0 (§2.5.3): las tres decisiones del resolutor. Todas explícitas,
  // ninguna automática — y con la trazabilidad de la resolución en la DLQ.
  const handleResolve = async (row: DeadLetterRow, decision: 'server' | 'local' | 'merged', mergedData?: Record<string, unknown>) => {
    setBusy(row.clientOpId);
    try {
      const result = await resolveDeadLetter(row.clientOpId, decision, mergedData);
      if (result.ok) {
        if (decision === 'server') {
          toast.info('Se conserva la versión del servidor');
        } else if (result.adopted) {
          toast.success('Mezcla aplicada: el registro quedó con los campos elegidos');
        } else {
          toast.success('Tu versión se aplicará con la próxima sincronización');
        }
        setDiffOpenFor(null);
        setPickLocal({});
      } else if (result.conflictAgain) {
        // El servidor volvió a moverse: la MISMA entrada se re-activa con el
        // estado fresco — el usuario re-difdea. Tope de 3 rondas (§2.4).
        toast.error(
          result.roundsExceeded
            ? 'El servidor siguió cambiando al aplicar la mezcla (3 intentos). Elige conservar una versión e inténtalo más tarde.'
            : 'El registro volvió a cambiar en el servidor: revisa el diff actualizado y vuelve a elegir'
        );
      } else {
        toast.error(result.error ?? 'No se pudo aplicar la decisión');
      }
      await reload();
    } catch {
      toast.error('No se pudo aplicar la decisión');
    } finally {
      setBusy(null);
    }
  };

  /** Abre/cierra el diff de una entrada: la selección por campo arranca en
   *  "mi versión" para los campos que la op EDITÓ y en el servidor para el
   *  resto (lo que ya tienes en el servidor no hay que re-elegirlo). */
  const toggleDiff = (row: DeadLetterRow) => {
    if (diffOpenFor === row.clientOpId) {
      setDiffOpenFor(null);
      return;
    }
    const initial: Record<string, boolean> = {};
    for (const field of buildDiff(row.localState ?? null, row.serverState ?? null)) {
      if (field.differs) initial[field.key] = row.data ? field.key in row.data : false;
    }
    setPickLocal(initial);
    setDiffOpenFor(row.clientOpId);
  };

  /** Mezcla elegida: los campos distintos según la selección por campo
   *  (los iguales no viajan — el servidor ya los tiene así). */
  const buildMergedData = (row: DeadLetterRow): Record<string, unknown> => {
    const merged: Record<string, unknown> = {};
    for (const field of buildDiff(row.localState ?? null, row.serverState ?? null)) {
      if (!field.differs) continue;
      merged[field.key] = pickLocal[field.key] ? field.local : field.server;
    }
    return merged;
  };

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-3" data-testid="sync-dead-letter">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center gap-2 text-left"
        aria-expanded={open}
      >
        <AlertTriangle className="size-4 text-amber-400 shrink-0" />
        <span className="text-[11px] font-black uppercase tracking-widest text-amber-400">
          {failed} operación{failed !== 1 ? 'es' : ''} sin sincronizar
        </span>
        <span className="ml-auto text-[10px] font-bold text-muted-foreground/70">
          {open ? 'Ocultar' : 'Revisar'}
        </span>
      </button>

      <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
        El servidor rechazó {failed !== 1 ? 'estos cambios' : 'este cambio'} y se conservaron en el
        dispositivo con ambos estados. Los conflictos se resuelven comparando tu versión con la del
        servidor; los errores de validación se reintentan o se descartan.
      </p>

      {open && (
        <div className="space-y-2 max-h-80 overflow-y-auto pr-1" data-testid="sync-dead-letter-list">
          {rows === null ? (
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Cargando…
            </div>
          ) : (
            activeRows.map((row) => {
              const resolvable = isResolvable(row);
              const canMerge = resolvable && !row.serverDeleted && row.action === 'update' && row.serverState != null;
              const roundsExceeded = (row.conflictRounds ?? 0) >= MAX_CONFLICT_ROUNDS;
              const diff = resolvable ? buildDiff(row.localState ?? null, row.serverState ?? null) : [];
              const differing = diff.filter((f) => f.differs);
              const equalShown = showEqualFields[row.clientOpId] === true;
              return (
                <div key={row.clientOpId} className="rounded-xl bg-background/60 border border-border/50 p-3 space-y-2" data-testid={`sync-dead-letter-row-${row.clientOpId}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{describeOp(row)}</p>
                      <p className="text-[10px] text-muted-foreground/80">
                        {row.reason === 'conflict' ? 'Conflicto con el servidor' : `Rechazada tras ${row.attempts} intentos`} · {formatDate(row.failedAt)}
                        {(row.conflictRounds ?? 0) > 0 ? ` · mezcla reintentada ${row.conflictRounds}/${MAX_CONFLICT_ROUNDS}` : ''}
                      </p>
                    </div>
                    <span className={`shrink-0 text-[8px] font-black uppercase tracking-widest px-2 py-1 rounded-full ${row.reason === 'conflict' ? 'bg-orange-500/10 text-orange-400' : 'bg-red-500/10 text-red-400'}`}>
                      {row.reason === 'conflict' ? 'Conflicto' : 'Error'}
                    </span>
                  </div>
                  {row.serverError && (
                    <p className="text-[10px] leading-snug text-muted-foreground italic break-words">
                      «{row.serverError}»
                    </p>
                  )}

                  {resolvable ? (
                    <>
                      {row.serverDeleted ? (
                        // §2.5.4: la entidad fue ELIMINADA en el servidor —
                        // no hay diff posible; conservar lo mío = re-crear.
                        <p className="text-[10px] font-bold text-orange-400 leading-snug">
                          La entidad fue eliminada en el servidor. Puedes descartar tu cambio o conservarlo
                          {row.action === 'update' ? ' (se volverá a crear)' : ''}.
                        </p>
                      ) : (
                        <p className="text-[10px] font-bold text-muted-foreground/80 leading-snug">
                          {differing.length === 0
                            ? 'Sin diferencias de campos.'
                            : `${differing.length} campo${differing.length !== 1 ? 's' : ''} distinto${differing.length !== 1 ? 'os' : ''} entre tu versión y la del servidor.`}
                        </p>
                      )}

                      {/* DIFF campo a campo (§2.5.2) */}
                      {diffOpenFor === row.clientOpId && !row.serverDeleted && (
                        <div className="space-y-1" data-testid="sync-conflict-diff">
                          {differing.map((field) => (
                            <div
                              key={field.key}
                              className="grid grid-cols-[1fr_auto] gap-1 items-center rounded-lg border border-border/40 px-2 py-1.5"
                              data-testid={`sync-conflict-field-${field.key}`}
                            >
                              <div className="min-w-0">
                                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/70">{fieldLabel(field.key)}</p>
                                <div className="grid grid-cols-2 gap-2 mt-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setPickLocal((p) => ({ ...p, [field.key]: true }))}
                                    className={`text-left text-[10px] leading-tight rounded px-1 py-0.5 border ${pickLocal[field.key] ? 'border-primary/60 bg-primary/10 text-foreground font-bold' : 'border-transparent text-muted-foreground/80'}`}
                                    data-testid={`sync-conflict-pick-${field.key}-local`}
                                  >
                                    Tuya: {formatValue(field.local)}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPickLocal((p) => ({ ...p, [field.key]: false }))}
                                    className={`text-left text-[10px] leading-tight rounded px-1 py-0.5 border ${!pickLocal[field.key] ? 'border-primary/60 bg-primary/10 text-foreground font-bold' : 'border-transparent text-muted-foreground/80'}`}
                                    data-testid={`sync-conflict-pick-${field.key}-server`}
                                  >
                                    Servidor: {formatValue(field.server)}
                                  </button>
                                </div>
                              </div>
                            </div>
                          ))}
                          {differing.length === 0 && (
                            <p className="text-[10px] text-muted-foreground italic">
                              Tu versión y la del servidor coinciden en todos los campos.
                            </p>
                          )}
                          {diff.filter((f) => !f.differs).length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowEqualFields((s) => ({ ...s, [row.clientOpId]: !equalShown }))}
                              className="flex items-center gap-1 text-[9px] font-black uppercase tracking-widest text-muted-foreground/60 hover:text-muted-foreground"
                            >
                              {equalShown ? <EyeOff className="size-3" /> : <Eye className="size-3" />}
                              {diff.filter((f) => !f.differs).length} campos iguales ({equalShown ? 'ocultar' : 'ver'})
                            </button>
                          )}
                          {equalShown &&
                            diff
                              .filter((f) => !f.differs)
                              .map((field) => (
                                <div key={field.key} className="rounded-lg bg-muted/40 px-2 py-1 flex justify-between gap-2">
                                  <span className="text-[9px] font-black uppercase tracking-widest text-muted-foreground/60">{fieldLabel(field.key)}</span>
                                  <span className="text-[10px] text-muted-foreground/80 truncate">{formatValue(field.server)}</span>
                                </div>
                              ))}
                          {roundsExceeded && (
                            <p className="text-[10px] font-bold text-destructive leading-snug" data-testid="sync-conflict-rounds-exceeded">
                              El servidor siguió cambiando al aplicar la mezcla ({MAX_CONFLICT_ROUNDS} intentos).
                              Conserva una de las dos versiones e inténtalo más tarde.
                            </p>
                          )}
                          <Button
                            size="sm"
                            disabled={busy !== null || differing.length === 0 || roundsExceeded}
                            onClick={() => void handleResolve(row, 'merged', buildMergedData(row))}
                            className="h-7 rounded-lg bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white text-[10px] font-black uppercase tracking-wider w-full"
                            data-testid="sync-conflict-apply-merge"
                          >
                            {busy === row.clientOpId ? <Loader2 className="size-3 animate-spin" /> : <Columns3 className="size-3" />}
                            Aplicar mezcla
                          </Button>
                        </div>
                      )}

                      {/* §2.5.3: las tres acciones (reducidas si la entidad murió) */}
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => void handleResolve(row, 'server')}
                          className="h-7 rounded-lg text-[10px] font-black uppercase tracking-wider"
                          data-testid="sync-conflict-keep-server"
                        >
                          <Trash2 className="size-3" />
                          Conservar servidor
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={busy !== null}
                          onClick={() => void handleResolve(row, 'local')}
                          className="h-7 rounded-lg text-[10px] font-black uppercase tracking-wider"
                          data-testid="sync-conflict-keep-local"
                        >
                          <RefreshCw className="size-3" />
                          {row.serverDeleted && row.action === 'update' ? 'Conservar lo mío (re-crear)' : 'Conservar lo mío'}
                        </Button>
                        {canMerge && diffOpenFor !== row.clientOpId && (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={busy !== null || roundsExceeded}
                            onClick={() => toggleDiff(row)}
                            className="h-7 rounded-lg text-[10px] font-black uppercase tracking-wider text-primary"
                            data-testid="sync-conflict-open-diff"
                          >
                            <Columns3 className="size-3" />
                            Campo a campo
                          </Button>
                        )}
                      </div>
                    </>
                  ) : (
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={busy !== null}
                        onClick={() => void handleRetry(row.clientOpId)}
                        className="h-7 rounded-lg text-[10px] font-black uppercase tracking-wider"
                      >
                        {busy === row.clientOpId ? <Loader2 className="size-3 animate-spin" /> : <RefreshCw className="size-3" />}
                        Reintentar
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy !== null}
                        onClick={() => void handleDiscard(row.clientOpId)}
                        className="h-7 rounded-lg text-[10px] font-black uppercase tracking-wider text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="size-3" />
                        Descartar
                      </Button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}

      {open && resolvedRows.length > 0 && (
        <p className="text-[9px] font-bold text-muted-foreground/50 leading-relaxed">
          ✓ {resolvedRows.length} ya resuelta{resolvedRows.length !== 1 ? 's' : ''} — se conservan como registro de la decisión tomada.
        </p>
      )}

      {open && rows !== null && activeRows.length > 1 && activeRows.every((r) => !isResolvable(r)) && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={busy !== null}
            onClick={() => void handleRetry()}
            className="h-8 flex-1 rounded-xl bg-primary/10 border border-primary/20 text-primary hover:bg-primary hover:text-white text-[10px] font-black uppercase tracking-widest"
          >
            {busy === 'retry-all' ? <Loader2 className="size-3 animate-spin" /> : <Check className="size-3" />}
            Reintentar todas
          </Button>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy !== null}
            onClick={() => void handleDiscard()}
            className="h-8 flex-1 rounded-xl text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:text-destructive"
          >
            Descartar todas
          </Button>
        </div>
      )}
    </div>
  );
}
