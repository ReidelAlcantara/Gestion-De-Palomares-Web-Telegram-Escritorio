// ============================================
// TELEMETRÍA PANEL — V5 Fase H «Telemetría e integraciones» (P7-2)
// ============================================
// Pestaña de Capturas: pistas GPS de las sueltas importadas desde el
// reloj (GPX 1.1 o KML). Función ONLINE DECLARADA (plan V5 §5, n.º 3
// del principio rector: la importación necesita red y NO entra al
// espejo offline — el aviso es honesto). El resumen deportivo (puntos,
// distancia haversine, duración) lo computa el MOTOR PURO del
// servidor (gpx-core.ts) — cero deriva con lo que se persiste.
// Descarga del ORIGINAL byte a byte (verificación del roundtrip) y
// borrado duro que libera el cupo del Free al instante.
// ============================================
'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Download, FileJson, Loader2, Mountain, Plus, Route, Timer, Trash2, Wifi, X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { haptic } from '@/lib/haptics';
import { apiFetch } from '@/lib/api';
import { useI18n } from '@/lib/i18n-store';
import { formatDistance, formatDuration } from '@/lib/gpx-core';

interface TrackData {
  id: string;
  name: string;
  sourceFormat: string;
  pointCount: number;
  distanceM: number | null;
  durationSec: number | null;
  startedAt: string | null;
  endedAt: string | null;
  elevationGainM: number | null;
  contentBytes: number;
  createdAt: string;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('es-ES', {
      day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

// ============================================
// Diálogo: importar pista (online declarado)
// ============================================
function ImportTrackDialog({ onClose, onImported }: { onClose: () => void; onImported: () => void }) {
  const { t } = useI18n();
  const [name, setName] = useState('');
  const [fileText, setFileText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const [format, setFormat] = useState<'gpx' | 'kml'>('gpx');
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    // El formato se infiere de la extensión (la declaración del
    // usuario manda si la extensión no es clara — el motor valida).
    const lower = file.name.toLowerCase();
    setFormat(lower.endsWith('.kml') ? 'kml' : 'gpx');
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => setFileText(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = () => toast.error(t('telemetry.invalidFile'));
    reader.readAsText(file);
    if (!name.trim()) setName(file.name.replace(/\.(gpx|kml)$/i, ''));
  };

  const submit = async () => {
    if (!name.trim() || fileText === null) return;
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/tracks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), format, content: fileText }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('telemetry.invalidFile'));
        return;
      }
      toast.success(t('telemetry.imported'));
      haptic.success();
      onImported();
      onClose();
    } catch {
      toast.error('Sin conexión: importar necesita red');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-3">
      <div className="w-full max-w-md glass-card rounded-3xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-black">{t('telemetry.newTrack')}</h3>
          <Button size="icon" variant="ghost" className="size-8 rounded-xl" onClick={onClose}>
            <X className="size-4" />
          </Button>
        </div>

        {/* Aviso honesto de la función online (principio rector n.º 3) */}
        <p className="text-[10px] font-bold text-muted-foreground flex items-center gap-1.5">
          <Wifi className="size-3.5 shrink-0" /> {t('telemetry.onlineOnly')}
        </p>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest">{t('telemetry.name')}</label>
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={80}
            className="h-10 rounded-xl text-xs"
            placeholder={t('telemetry.name')}
          />
        </div>

        <div className="space-y-2">
          <label className="text-[10px] font-black uppercase tracking-widest">{t('telemetry.file')}</label>
          <input
            ref={fileRef}
            type="file"
            accept=".gpx,.kml,text/xml,application/xml"
            className="hidden"
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
          <Button
            variant="outline"
            size="sm"
            className="w-full h-10 rounded-xl text-[10px] font-black uppercase tracking-widest"
            onClick={() => fileRef.current?.click()}
          >
            <FileJson className="size-4 mr-1" />
            {fileName || t('telemetry.filePlaceholder')}
          </Button>
        </div>

        <Button
          className="w-full h-11 rounded-xl font-black"
          disabled={submitting || !name.trim() || fileText === null}
          onClick={submit}
        >
          {submitting ? <Loader2 className="size-4 animate-spin mr-2" /> : <Plus className="size-4 mr-1" />}
          {t('telemetry.import')}
        </Button>
      </div>
    </div>
  );
}

// ============================================
// Panel principal
// ============================================
export function TelemetriaPanel() {
  const { t } = useI18n();
  const [tracks, setTracks] = useState<TrackData[] | null>(null);
  const [showImport, setShowImport] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function loadTracks() {
      try {
        const res = await apiFetch('/api/tracks');
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setTracks(data.tracks ?? []);
        } else {
          setTracks([]);
        }
      } catch {
        if (!cancelled) setTracks([]);
      }
    }
    loadTracks();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const downloadOriginal = async (track: TrackData) => {
    setBusyId(track.id);
    haptic.light();
    try {
      const res = await apiFetch(`/api/tracks/${track.id}/gpx`);
      if (!res.ok) {
        toast.error('No pude descargar la pista');
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') ?? '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const ext = track.sourceFormat === 'kml' ? 'kml' : 'gpx';
      const filename = match ? match[1] : `${track.name}.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch {
      toast.error('Sin conexión: descargar necesita red');
    } finally {
      setBusyId(null);
    }
  };

  const removeTrack = async (track: TrackData) => {
    if (!window.confirm(t('telemetry.deleteConfirm', { name: track.name }))) return;
    setBusyId(track.id);
    try {
      const res = await apiFetch(`/api/tracks/${track.id}`, { method: 'DELETE' });
      if (!res.ok) {
        toast.error('No pude eliminar la pista');
        return;
      }
      toast.success(t('telemetry.deleted'));
      haptic.light();
      setReloadKey((k) => k + 1);
    } catch {
      toast.error('Sin conexión: eliminar necesita red');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Encabezado de la pestaña */}
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
          <Route className="size-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">{t('telemetry.title')}</h3>
          <p className="text-[9px] font-bold text-muted-foreground opacity-70">
            {t('telemetry.subtitle')}
          </p>
        </div>
        <Button size="sm" className="h-9 rounded-xl shrink-0" onClick={() => setShowImport(true)}>
          <Plus className="size-4" />
        </Button>
      </div>
      <p className="text-[9px] font-bold text-muted-foreground -mt-2">{t('telemetry.freeHint')}</p>

      {/* Lista */}
      {tracks === null ? (
        <div className="space-y-2">
          <Skeleton className="h-20 rounded-2xl" />
          <Skeleton className="h-20 rounded-2xl" />
        </div>
      ) : tracks.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 text-center">
          <Route className="size-12 text-muted-foreground/40 mb-3" />
          <p className="text-xs font-bold text-muted-foreground">{t('telemetry.empty')}</p>
        </div>
      ) : (
        <ul className="space-y-2">
          {tracks.map((track) => (
            <li key={track.id} className="glass-card rounded-2xl p-4 space-y-3">
              <div className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-black truncate">{track.name}</p>
                  <p className="text-[10px] font-bold text-muted-foreground">
                    {fmtDate(track.startedAt ?? track.createdAt)}
                  </p>
                </div>
                <Badge variant="outline" className="text-[9px] uppercase shrink-0">
                  {track.sourceFormat}
                </Badge>
              </div>

              {/* Resumen deportivo (el mismo del servidor — cero deriva) */}
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl bg-muted/20 py-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">
                    <Route className="size-3 inline mr-1" />Dist.
                  </p>
                  <p className="text-[11px] font-black">{formatDistance(track.distanceM)}</p>
                </div>
                <div className="rounded-xl bg-muted/20 py-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">
                    <Timer className="size-3 inline mr-1" />Dur.
                  </p>
                  <p className="text-[11px] font-black">{formatDuration(track.durationSec)}</p>
                </div>
                <div className="rounded-xl bg-muted/20 py-1.5">
                  <p className="text-[8px] font-black uppercase tracking-widest text-muted-foreground">
                    <Mountain className="size-3 inline mr-1" />Desn.
                  </p>
                  <p className="text-[11px] font-black">
                    {track.elevationGainM !== null ? formatDistance(track.elevationGainM) : '—'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between">
                <p className="text-[9px] font-bold text-muted-foreground">
                  {t('telemetry.points', { n: String(track.pointCount) })}
                </p>
                <div className="flex gap-1.5">
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-lg text-[10px]"
                    disabled={busyId === track.id}
                    onClick={() => downloadOriginal(track)}
                  >
                    {busyId === track.id ? (
                      <Loader2 className="size-3.5 animate-spin" />
                    ) : (
                      <Download className="size-3.5" />
                    )}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-8 rounded-lg text-destructive"
                    disabled={busyId === track.id}
                    onClick={() => removeTrack(track)}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {showImport && (
        <ImportTrackDialog
          onClose={() => setShowImport(false)}
          onImported={() => setReloadKey((k) => k + 1)}
        />
      )}
    </div>
  );
}
