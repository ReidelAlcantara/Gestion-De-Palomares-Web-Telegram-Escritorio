'use client';

// ============================================
// SECCIÓN DE DEAD-LETTER DEL SYNC (PG-02 + PG-04)
// Auditoría 2026-11-28 — v4.9.0
// ============================================
// Muestra las operaciones que el servidor rechazó de forma permanente
// (validación tras 3 intentos) o con conflicto, con su trazabilidad
// (entidad, acción, intentos, mensaje del servidor) y acciones
// explícitas: reintentar o descartar. ANTES estas operaciones se
// borraban del outbox en silencio (console.error) — el cambio local
// se perdía sin que el usuario pudiera hacer nada.
// ============================================
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { deadLetterList, deadLetterRetry, deadLetterDiscard } from '@/lib/sync/engine';
import {
  DEAD_LETTER_ACTION_LABELS,
  DEAD_LETTER_ENTITY_LABELS,
  type DeadLetterRow,
} from '@/lib/sync/types';
import { useOfflineSync } from '@/lib/offline-queue';
import { toast } from 'sonner';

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
    '';
  return `${action} de ${entity}${name ? `: "${name}"` : ''}`;
}

export function SyncDeadLetterSection() {
  const { failed } = useOfflineSync();
  const [rows, setRows] = useState<DeadLetterRow[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<'retry-all' | 'discard-all' | string | null>(null);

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
      .then((rows) => {
        if (!cancelled) setRows(rows);
      })
      .catch(() => {
        /* sin almacenamiento local: no hay dead-letter que gestionar */
      });
    return () => {
      cancelled = true;
    };
  }, [failed, open]);

  // Nada que mostrar hasta que existan operaciones fallidas
  if (failed === 0 || (rows !== null && rows.length === 0)) return null;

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
        dispositivo. Revisa el motivo: puedes reintentar (si la causa ya se resolvió) o descartar y
        aceptar la versión del servidor.
      </p>

      {open && (
        <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
          {rows === null ? (
            <div className="flex items-center gap-2 text-[10px] text-muted-foreground">
              <Loader2 className="size-3 animate-spin" /> Cargando…
            </div>
          ) : (
            rows.map((row) => (
              <div key={row.clientOpId} className="rounded-xl bg-background/60 border border-border/50 p-3 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-bold truncate">{describeOp(row)}</p>
                    <p className="text-[10px] text-muted-foreground/80">
                      {row.reason === 'conflict' ? 'Conflicto con el servidor' : `Rechazada tras ${row.attempts} intentos`} · {formatDate(row.failedAt)}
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
              </div>
            ))
          )}
        </div>
      )}

      {open && rows !== null && rows.length > 1 && (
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
