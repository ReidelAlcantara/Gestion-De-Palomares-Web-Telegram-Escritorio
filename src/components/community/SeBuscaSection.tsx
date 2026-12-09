// ============================================
// SECCIÓN «SE BUSCA» — Alerta comunitaria (V5 Fase F, P6-5)
// ============================================
// Tira comunitaria del plan §6.6: alertas de paloma perdida
// publicadas por zona (TEXTO — el punto de captura jamás se publica),
// visibles para toda la comunidad. El autor crea (cuota Free: 2
// ACTIVAS — encontrar/cancelar libera el cupo) y cierra el ciclo
// (encontrada / retirada). Función ONLINE declarada (misma convención
// de la sección de subastas).
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Search,
  Plus,
  Loader2,
  WifiOff,
  MapPin,
  Feather,
  Hash,
  CheckCircle2,
  Ban,
  Heart,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { fetchAllPages } from '@/lib/list-pages';
import { isOnline } from '@/lib/platform';
import { useI18n } from '@/lib/i18n-store';
import { haptic } from '@/lib/haptics';

// ============================================
// Tipos del contrato de /api/lost-alerts
// ============================================
interface AlertFeedRow {
  id: string;
  ringNumber: string | null;
  color: string | null;
  zone: string;
  photoUrl: string | null;
  lastSeenAt: string | null;
  notes: string | null;
  createdAt: string;
  author: { username: string; loftName: string | null };
  isMine: boolean;
}

interface AlertMineRow {
  id: string;
  ringNumber: string | null;
  color: string | null;
  zone: string;
  photoUrl: string | null;
  status: string;
  lastSeenAt: string | null;
  pigeonName: string | null;
  createdAt: string;
}

type AlertsResponse = { active: AlertFeedRow[]; mine: AlertMineRow[] };

export function SeBuscaSection() {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<AlertsResponse>({ active: [], mine: [] });

  // Creación
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [userPigeons, setUserPigeons] = useState<Array<{ id: string; name: string; ringNumber: string | null }>>([]);
  const [form, setForm] = useState({
    pigeonId: '',
    ringNumber: '',
    color: '',
    zone: '',
    lastSeen: '',
    notes: '',
  });

  const load = useCallback(async () => {
    if (!isOnline()) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/lost-alerts');
      if (res.ok) {
        setData(await res.json());
      }
    } catch {
      toast.error(t('community.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    if (createOpen && userPigeons.length === 0) {
      fetchAllPages('/api/pigeons?status=ACTIVE')
        .then((rows) =>
          setUserPigeons(
            (rows as Array<{ id: string; name: string; ringNumber: string | null }>).map((p) => ({
              id: p.id,
              name: p.name,
              ringNumber: p.ringNumber,
            }))
          )
        )
        .catch(() => undefined);
    }
  }, [createOpen, userPigeons.length]);

  const submitCreate = async () => {
    if (!isOnline()) return;
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/lost-alerts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          pigeonId: form.pigeonId || null,
          ringNumber: form.ringNumber,
          color: form.color,
          zone: form.zone,
          lastSeenAt: form.lastSeen ? new Date(form.lastSeen).toISOString() : null,
          notes: form.notes,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('community.sebusca.created'));
        setCreateOpen(false);
        setForm({ pigeonId: '', ringNumber: '', color: '', zone: '', lastSeen: '', notes: '' });
        load();
      } else if (res.status === 402) {
        toast.error(data?.error ?? t('community.sebusca.quota'));
      } else {
        toast.error(data?.error ?? t('community.loadError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const alertAction = async (id: string, action: 'found' | 'cancel') => {
    if (!isOnline()) return;
    haptic.tick();
    try {
      const res = await apiFetch(`/api/lost-alerts/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        toast.success(action === 'found' ? t('community.sebusca.found') : t('community.sebusca.cancelled'));
        load();
      } else {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? t('community.loadError'));
      }
    } catch {
      toast.error(t('community.loadError'));
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-20 w-full rounded-2xl" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {!isOnline() && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
          <WifiOff className="size-3.5 text-amber-600 shrink-0 mt-0.5" />
          <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300">
            {t('community.offlineNotice')}
          </p>
        </div>
      )}

      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
          {t('community.sebusca.subtitle')}
        </p>
        <Button
          size="sm"
          className="rounded-xl h-8"
          onClick={() => setCreateOpen(true)}
          disabled={!isOnline()}
        >
          <Plus className="size-3.5" />
          {t('community.sebusca.new')}
        </Button>
      </div>

      {/* Tira comunitaria: activas de todos */}
      {data.active.length === 0 ? (
        <p className="text-center text-xs text-muted-foreground py-8">
          {t('community.sebusca.empty')}
        </p>
      ) : (
        <div className="space-y-3">
          {data.active.map((a) => (
            <motion.div
              key={a.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="glass-card rounded-2xl p-3 space-y-2"
            >
              <div className="flex gap-3">
                {a.photoUrl ? (
                  <img
                    src={a.photoUrl}
                    alt="paloma perdida"
                    className="size-16 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className="size-16 rounded-xl bg-muted flex items-center justify-center shrink-0">
                    <Search className="size-6 text-muted-foreground/40" />
                  </div>
                )}
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {a.ringNumber && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px] font-black">
                        <Hash className="size-2.5 mr-0.5" />
                        {a.ringNumber}
                      </Badge>
                    )}
                    {a.color && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[9px] font-black">
                        <Feather className="size-2.5 mr-0.5" />
                        {a.color}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[11px] text-muted-foreground flex items-center gap-1">
                    <MapPin className="size-3 shrink-0" />
                    <span className="truncate">{a.zone}</span>
                  </p>
                  <p className="text-[10px] text-muted-foreground/70">
                    {t('community.sebusca.by')}{' '}
                    {a.isMine ? t('community.sebusca.you') : a.author.loftName ?? a.author.username} ·{' '}
                    {new Date(a.createdAt).toLocaleDateString()}
                    {a.lastSeenAt && ` · ${t('community.sebusca.lastSeen')} ${new Date(a.lastSeenAt).toLocaleDateString()}`}
                  </p>
                </div>
              </div>
              {a.notes && (
                <p className="text-[11px] leading-relaxed text-muted-foreground italic">{a.notes}</p>
              )}
              {a.isMine && (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    className="rounded-xl h-7"
                    onClick={() => alertAction(a.id, 'found')}
                  >
                    <Heart className="size-3" />
                    {t('community.sebusca.markFound')}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    className="rounded-xl h-7 text-red-600 dark:text-red-400 border-red-500/30"
                    onClick={() => alertAction(a.id, 'cancel')}
                  >
                    <Ban className="size-3" />
                    {t('community.sebusca.withdraw')}
                  </Button>
                </div>
              )}
            </motion.div>
          ))}
        </div>
      )}

      {/* Mis alertas (historial con estado) */}
      {data.mine.length > 0 && (
        <div className="space-y-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('community.sebusca.mine')}
          </p>
          {data.mine.map((a) => (
            <div key={a.id} className="glass-card rounded-xl p-2.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {a.pigeonName ?? a.ringNumber ?? t('community.sebusca.noRing')}
                  {a.color ? ` · ${a.color}` : ''}
                </p>
                <p className="text-[10px] text-muted-foreground truncate">
                  {a.zone} · {new Date(a.createdAt).toLocaleDateString()}
                </p>
              </div>
              <Badge
                variant="outline"
                className={`shrink-0 h-5 px-2 text-[9px] font-black uppercase tracking-widest ${
                  a.status === 'ACTIVE'
                    ? 'text-amber-600 border-amber-500/40'
                    : a.status === 'FOUND'
                      ? 'text-emerald-600 border-emerald-500/40'
                      : 'text-muted-foreground'
                }`}
              >
                {a.status === 'ACTIVE'
                  ? t('community.sebusca.statusActive')
                  : a.status === 'FOUND'
                    ? t('community.sebusca.statusFound')
                    : t('community.sebusca.statusCancelled')}
              </Badge>
            </div>
          ))}
        </div>
      )}

      {/* Diálogo: crear alerta */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Search className="size-4 text-primary" />
              {t('community.sebusca.new')}
            </DialogTitle>
            <DialogDescription>{t('community.sebusca.newDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="alert-pigeon">{t('community.sebusca.pigeonLabel')}</Label>
              <select
                id="alert-pigeon"
                value={form.pigeonId}
                onChange={(e) => {
                  const pigeon = userPigeons.find((p) => p.id === e.target.value);
                  setForm((f) => ({
                    ...f,
                    pigeonId: e.target.value,
                    ringNumber: pigeon?.ringNumber ?? f.ringNumber,
                  }));
                }}
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
              >
                <option value="">{t('community.sebusca.noPigeon')}</option>
                {userPigeons.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.ringNumber ? ` · ${p.ringNumber}` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="alert-ring">{t('community.sebusca.ringLabel')}</Label>
                <Input
                  id="alert-ring"
                  value={form.ringNumber}
                  onChange={(e) => setForm({ ...form, ringNumber: e.target.value })}
                  maxLength={30}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="alert-color">{t('community.sebusca.colorLabel')}</Label>
                <Input
                  id="alert-color"
                  value={form.color}
                  onChange={(e) => setForm({ ...form, color: e.target.value })}
                  maxLength={40}
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="alert-zone">{t('community.sebusca.zoneLabel')}</Label>
              <Input
                id="alert-zone"
                value={form.zone}
                onChange={(e) => setForm({ ...form, zone: e.target.value })}
                placeholder={t('community.sebusca.zonePlaceholder')}
                maxLength={80}
              />
              <p className="text-[9px] text-muted-foreground">{t('community.sebusca.zoneNote')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="alert-lastseen">{t('community.sebusca.lastSeenLabel')}</Label>
              <Input
                id="alert-lastseen"
                type="date"
                value={form.lastSeen}
                onChange={(e) => setForm({ ...form, lastSeen: e.target.value })}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="alert-notes">{t('community.sebusca.notesLabel')}</Label>
              <Textarea
                id="alert-notes"
                value={form.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
                rows={2}
                maxLength={280}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={submitCreate}
              disabled={submitting || !form.zone.trim() || (!form.ringNumber.trim() && !form.color.trim())}
            >
              {submitting ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <CheckCircle2 className="size-4" />
              )}
              {t('community.sebusca.publish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
