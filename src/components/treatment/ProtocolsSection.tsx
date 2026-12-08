// ============================================
// SECCIÓN «PREVENCIÓN» — Calendario Sanitario Anual (V5 Fase C, P2-1)
// ============================================
// Pestaña del módulo Tratamientos: planes preventivos recurrentes con
// próxima cita, badge de retirada orientativa y recordatorio por bot.
// Creación/edición ONLINE (función declarada como tal en el plan: los
// protocolos viven en el servidor; los tratamientos siguen offline-first).
// Sin conexión se avisa y se deshabilita el botón (estado honesto).
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarClock,
  Plus,
  Loader2,
  Pause,
  Play,
  Trash2,
  Repeat,
  Users,
  ShieldAlert,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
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
import { isOnline } from '@/lib/platform';
import { useI18n } from '@/lib/i18n-store';
import { MEDICATIONS_LIBRARY, findMedicationFicha } from '@/lib/vademecum';

// ============================================
// Tipos del contrato de /api/health/protocols
// ============================================
interface ProtocolRow {
  id: string;
  name: string;
  medication: string;
  dosage: string | null;
  intervalDays: number;
  anchorDate: string;
  isAllLoft: boolean;
  withdrawalDays: number;
  active: boolean;
  notes: string | null;
  nextOccurrence: string | null;
  lastOccurrence: string | null;
  pigeonCount: number;
  createdAt: string;
}

/** Etiqueta legible de la periodicidad (365 → «anual», 30 → «mensual»…). */
function intervalLabel(days: number, t: (k: string, p?: Record<string, string>) => string): string {
  if (days % 365 === 0 && days >= 365) {
    const years = days / 365;
    return years === 1 ? t('health.intervalYear') : t('health.intervalYears', { n: String(years) });
  }
  if (days % 30 === 0 && days >= 30 && days < 365) {
    const months = days / 30;
    return months === 1 ? t('health.intervalMonth') : t('health.intervalMonths', { n: String(months) });
  }
  if (days === 7) return t('health.intervalWeek');
  return t('health.intervalDays', { n: String(days) });
}

export function ProtocolsSection() {
  const { t } = useI18n();
  const [protocols, setProtocols] = useState<ProtocolRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // --- Formulario de plan preventivo ---
  const [name, setName] = useState('');
  const [medication, setMedication] = useState('');
  const [dosage, setDosage] = useState('');
  const [intervalDays, setIntervalDays] = useState('365');
  const [anchorDate, setAnchorDate] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  });
  const [isAllLoft, setIsAllLoft] = useState(true);
  const [withdrawalDays, setWithdrawalDays] = useState('');
  const [notes, setNotes] = useState('');

  const loadProtocols = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/health/protocols');
      if (res.ok) {
        setProtocols(await res.json());
      } else if (isOnline()) {
        toast.error(t('health.protocolsLoadError'));
      }
    } catch {
      // Sin red: la sección online declara su necesidad de conexión
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Microtask: difiere el setLoading(true) síncrono fuera del effect
    // (mismo patrón del repo — evita cascadas de render del linter).
    queueMicrotask(() => {
      void loadProtocols();
    });
  }, [loadProtocols]);

  const handleCreate = async () => {
    if (!name.trim() || !medication.trim()) {
      toast.error(t('health.protocolRequired'));
      return;
    }
    if (!isOnline()) {
      toast.error(t('health.protocolsOnlineRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/health/protocols', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          medication: medication.trim(),
          dosage: dosage.trim() || null,
          intervalDays: Number(intervalDays) || 365,
          anchorDate,
          isAllLoft,
          withdrawalDays: withdrawalDays.trim() === '' ? undefined : Number(withdrawalDays),
          notes: notes.trim() || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('health.protocolCreated'));
        setDialogOpen(false);
        // Reset del formulario (queda el ancla de hoy)
        setName('');
        setMedication('');
        setDosage('');
        setIntervalDays('365');
        setIsAllLoft(true);
        setWithdrawalDays('');
        setNotes('');
        await loadProtocols();
      } else {
        // 402 Free (1 plan activo) o validación: el contrato explica
        toast.error(body?.error ?? t('health.protocolCreateError'));
      }
    } catch {
      toast.error(t('health.protocolCreateError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggle = async (protocol: ProtocolRow) => {
    if (!isOnline()) {
      toast.error(t('health.protocolsOnlineRequired'));
      return;
    }
    try {
      const res = await apiFetch(`/api/health/protocols/${protocol.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !protocol.active }),
      });
      if (res.ok) {
        await loadProtocols();
      } else {
        const body = await res.json().catch(() => null);
        toast.error(body?.error ?? t('health.protocolUpdateError'));
      }
    } catch {
      toast.error(t('health.protocolUpdateError'));
    }
  };

  const handleDelete = async (protocol: ProtocolRow) => {
    if (!isOnline()) {
      toast.error(t('health.protocolsOnlineRequired'));
      return;
    }
    try {
      const res = await apiFetch(`/api/health/protocols/${protocol.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('health.protocolDeleted'));
        await loadProtocols();
      } else {
        toast.error(t('health.protocolDeleteError'));
      }
    } catch {
      toast.error(t('health.protocolDeleteError'));
    }
  };

  return (
    <div className="space-y-4">
      {/* Cabecera de la sección con botón de crear */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarClock className="size-4 text-orange-500" />
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('health.protocolsTitle')}
          </span>
        </div>
        <Button
          size="sm"
          className="h-8 rounded-lg bg-gradient-to-r from-orange-600 to-amber-600 text-white text-[9px] font-black uppercase tracking-widest"
          onClick={() => setDialogOpen(true)}
          disabled={loading}
        >
          <Plus className="size-3 mr-1" /> {t('health.protocolNew')}
        </Button>
      </div>

      {!isOnline() && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <WifiOff className="size-3.5 text-amber-600 shrink-0" />
          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
            {t('health.protocolsOnlineRequired')}
          </span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="size-6 animate-spin text-orange-500" />
        </div>
      ) : protocols.length === 0 ? (
        <div className="glass-card rounded-2xl p-8 text-center space-y-2">
          <ShieldAlert className="size-10 mx-auto text-muted-foreground/30" />
          <p className="text-sm font-black text-foreground uppercase">{t('health.protocolsEmpty')}</p>
          <p className="text-xs text-muted-foreground max-w-xs mx-auto">{t('health.protocolsEmptyDesc')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {protocols.map((p, i) => (
            <motion.div
              key={p.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: p.active ? 1 : 0.6, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="glass-card rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <h3 className="text-sm font-black text-foreground uppercase truncate">{p.name}</h3>
                  <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                    {p.medication}
                    {p.dosage ? ` — ${p.dosage}` : ''}
                  </p>
                  <div className="flex items-center gap-2 pt-1 flex-wrap">
                    <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-orange-500/10 text-orange-600 h-5">
                      <Repeat className="size-2.5 mr-1" />
                      {intervalLabel(p.intervalDays, t)}
                    </Badge>
                    <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-muted/50 h-5">
                      {p.isAllLoft ? (
                        <>
                          <Users className="size-2.5 mr-1" /> {t('health.scopeAllLoft')}
                        </>
                      ) : (
                        t('health.scopeGroup', { n: String(Math.max(p.pigeonCount, 0)) })
                      )}
                    </Badge>
                    {p.withdrawalDays > 0 && (
                      <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-red-500/10 text-red-600 dark:text-red-400 h-5">
                        ⛔ {t('health.withdrawalDays', { n: String(p.withdrawalDays) })}
                      </Badge>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button variant="ghost" size="icon" className="size-8 rounded-lg" onClick={() => void handleToggle(p)}>
                    {p.active ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
                  </Button>
                  <Button variant="ghost" size="icon" className="size-8 rounded-lg text-destructive" onClick={() => void handleDelete(p)}>
                    <Trash2 className="size-3.5" />
                  </Button>
                </div>
              </div>
              <div className="flex items-center justify-between pt-2 border-t border-border/20 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                <span>
                  {p.active
                    ? p.nextOccurrence
                      ? t('health.nextAppointment', {
                          date: new Date(p.nextOccurrence).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }),
                        })
                      : t('health.noUpcoming')
                    : t('health.pausedPlan')}
                </span>
                <span>{t('health.botReminders')}</span>
              </div>
            </motion.div>
          ))}
        </div>
      )}

      {/* Dialog de creación (mismo glass-card del resto de la app) */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="rounded-3xl p-6 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-tight">
              {t('health.protocolNew')}
            </DialogTitle>
            <DialogDescription className="text-xs">{t('health.protocolNewDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.protocolNameLabel')}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('health.protocolNamePlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.medicationLabel')}</Label>
              <Input
                list="health-medications"
                value={medication}
                onChange={(e) => {
                  setMedication(e.target.value);
                  // Prefill de retirada del vademécum (mismo match tolerante)
                  const ficha = findMedicationFicha(e.target.value);
                  if (ficha && withdrawalDays === '') {
                    setWithdrawalDays(String(ficha.withdrawalDays));
                  }
                }}
                placeholder={t('health.medicationPlaceholder')}
                className="h-11 rounded-xl font-bold"
              />
              <datalist id="health-medications">
                {MEDICATIONS_LIBRARY.map((m) => (
                  <option key={m.name} value={m.name} />
                ))}
              </datalist>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.dosageLabel')}</Label>
                <Input value={dosage} onChange={(e) => setDosage(e.target.value)} placeholder={t('health.dosagePlaceholder')} className="h-11 rounded-xl font-bold" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.intervalLabel')}</Label>
                <Input type="number" min={1} max={3650} value={intervalDays} onChange={(e) => setIntervalDays(e.target.value)} className="h-11 rounded-xl font-bold" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.anchorLabel')}</Label>
                <Input type="date" value={anchorDate} onChange={(e) => setAnchorDate(e.target.value)} className="h-11 rounded-xl font-bold" />
              </div>
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.withdrawalLabel')}</Label>
                <Input type="number" min={0} max={90} value={withdrawalDays} onChange={(e) => setWithdrawalDays(e.target.value)} placeholder="0" className="h-11 rounded-xl font-bold" />
              </div>
            </div>
            <div className="flex items-center justify-between glass-card rounded-xl px-4 py-3">
              <div className="space-y-0.5">
                <p className="text-[10px] font-black uppercase tracking-widest">{t('health.scopeAllLabel')}</p>
                <p className="text-[9px] text-muted-foreground">{t('health.scopeAllDesc')}</p>
              </div>
              <Switch checked={isAllLoft} onCheckedChange={setIsAllLoft} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.notesLabel')}</Label>
              <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('health.notesPlaceholder')} className="min-h-[70px] rounded-xl text-xs" />
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="flex-1 h-12 rounded-2xl font-black uppercase tracking-widest text-[10px]">
              {t('health.cancel')}
            </Button>
            <Button
              disabled={submitting}
              onClick={() => void handleCreate()}
              className="flex-1 h-12 rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 text-white font-black uppercase tracking-widest text-[10px]"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : t('health.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
