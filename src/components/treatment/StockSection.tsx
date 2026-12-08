// ============================================
// SECCIÓN «STOCK» — Botiquín de medicamentos (V5 Fase C, P2-3)
// ============================================
// Pestaña del módulo Tratamientos: lotes del botiquín con vencimiento
// y consumo derivado de los tratamientos (cada curso descuenta 1 unidad
// del lote FEFO que case). Función PRO: si el guard responde 402, la
// sección muestra la tarjeta de venta (upsell honesto, no un error).
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Package,
  Plus,
  Loader2,
  Trash2,
  AlertTriangle,
  Clock,
  ShieldCheck,
  Lock,
  WifiOff,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useAppStore } from '@/store/app-store';
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { useI18n } from '@/lib/i18n-store';

// Presentaciones válidas del contrato (lista cerrada en medication-stock)
const PRESENTATIONS = ['FRASCO', 'SOBRE', 'TABLETA', 'OTRO'] as const;

interface StockRow {
  id: string;
  medication: string;
  presentation: string;
  quantity: number;
  initialQuantity: number;
  expiryDate: string | null;
  expiryStatus: 'ok' | 'expiring' | 'expired';
  notes: string | null;
}

interface StockSummary {
  lots: number;
  expired: number;
  expiring: number;
  lowStock: number;
  outOfStock: number;
}

export function StockSection() {
  const { t } = useI18n();
  const navigate = useAppStore((s) => s.navigate);
  const [lots, setLots] = useState<StockRow[]>([]);
  const [summary, setSummary] = useState<StockSummary | null>(null);
  const [loading, setLoading] = useState(true);
  // 402 del guard Pro: mostrar upsell en lugar de la lista
  const [proRequired, setProRequired] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // --- Formulario de lote ---
  const [medication, setMedication] = useState('');
  const [presentation, setPresentation] = useState<string>('FRASCO');
  const [quantity, setQuantity] = useState('1');
  const [expiryDate, setExpiryDate] = useState('');

  const loadStock = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/health/stock');
      if (res.ok) {
        const body = await res.json();
        setLots(body.lots ?? []);
        setSummary(body.summary ?? null);
        setProRequired(false);
      } else if (res.status === 402) {
        // Función Pro: upsell honesto (mismo patrón de estadísticas Pro)
        setProRequired(true);
      } else if (isOnline()) {
        toast.error(t('health.stockLoadError'));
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
      void loadStock();
    });
  }, [loadStock]);

  const handleCreate = async () => {
    if (!medication.trim()) {
      toast.error(t('health.stockMedicationRequired'));
      return;
    }
    if (!isOnline()) {
      toast.error(t('health.stockOnlineRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/health/stock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          medication: medication.trim(),
          presentation,
          quantity: Number(quantity) || 0,
          initialQuantity: Number(quantity) || 0,
          expiryDate: expiryDate || null,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('health.stockCreated'));
        setDialogOpen(false);
        setMedication('');
        setQuantity('1');
        setExpiryDate('');
        await loadStock();
      } else {
        toast.error(body?.error ?? t('health.stockCreateError'));
      }
    } catch {
      toast.error(t('health.stockCreateError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (lot: StockRow) => {
    if (!isOnline()) {
      toast.error(t('health.stockOnlineRequired'));
      return;
    }
    try {
      const res = await apiFetch(`/api/health/stock/${lot.id}`, { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('health.stockRemoved'));
        await loadStock();
      } else {
        toast.error(t('health.stockRemoveError'));
      }
    } catch {
      toast.error(t('health.stockRemoveError'));
    }
  };

  // Guard Pro: tarjeta de venta (no un error seco)
  if (proRequired) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center space-y-3">
        <div className="size-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto">
          <Lock className="size-7 text-primary" />
        </div>
        <p className="text-sm font-black text-foreground uppercase">{t('health.stockProTitle')}</p>
        <p className="text-xs text-muted-foreground max-w-xs mx-auto">{t('health.stockProDesc')}</p>
        <Button
          onClick={() => navigate('licencia')}
          className="h-11 rounded-2xl bg-gradient-to-r from-orange-600 to-amber-600 text-white font-black uppercase tracking-widest text-[10px]"
        >
          {t('health.stockGoPro')}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Resumen de alertas del botiquín */}
      {summary && summary.lots > 0 && (
        <div className="grid grid-cols-3 gap-2">
          {[
            { label: t('health.stockLots'), value: summary.lots, icon: Package, tone: 'text-primary' },
            { label: t('health.stockExpiring'), value: summary.expiring + summary.expired, icon: AlertTriangle, tone: 'text-amber-600' },
            { label: t('health.stockLow'), value: summary.lowStock + summary.outOfStock, icon: ShieldCheck, tone: 'text-orange-500' },
          ].map(({ label, value, icon: Icon, tone }) => (
            <div key={label} className="glass-card rounded-2xl p-3 text-center">
              <Icon className={`size-3.5 ${tone} mx-auto mb-1`} />
              <span className="text-lg font-black text-foreground">{value}</span>
              <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">{label}</p>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Package className="size-4 text-orange-500" />
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('health.stockTitle')}
          </span>
        </div>
        <Button
          size="sm"
          className="h-8 rounded-lg bg-gradient-to-r from-orange-600 to-amber-600 text-white text-[9px] font-black uppercase tracking-widest"
          onClick={() => setDialogOpen(true)}
          disabled={loading}
        >
          <Plus className="size-3 mr-1" /> {t('health.stockNew')}
        </Button>
      </div>

      {!isOnline() && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <WifiOff className="size-3.5 text-amber-600 shrink-0" />
          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
            {t('health.stockOnlineRequired')}
          </span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="size-6 animate-spin text-orange-500" />
        </div>
      ) : lots.length === 0 ? (
        <div className="glass-card rounded-2xl p-8 text-center space-y-2">
          <Package className="size-10 mx-auto text-muted-foreground/30" />
          <p className="text-sm font-black text-foreground uppercase">{t('health.stockEmpty')}</p>
          <p className="text-xs text-muted-foreground max-w-xs mx-auto">{t('health.stockEmptyDesc')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {lots.map((lot, i) => (
            <motion.div
              key={lot.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: i * 0.05 }}
              className="glass-card rounded-2xl p-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <h3 className="text-sm font-black text-foreground uppercase truncate">{lot.medication}</h3>
                  <div className="flex items-center gap-2 flex-wrap">
                    <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-muted/50 h-5">
                      {lot.presentation}
                    </Badge>
                    <Badge
                      variant="secondary"
                      className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${
                        lot.quantity <= 0
                          ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                          : lot.quantity <= 2
                            ? 'bg-orange-500/10 text-orange-600'
                            : 'bg-muted/50'
                      }`}
                    >
                      ×{lot.quantity}
                    </Badge>
                    {lot.expiryStatus === 'expired' && (
                      <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-red-500/10 text-red-600 dark:text-red-400 h-5">
                        <AlertTriangle className="size-2.5 mr-1" /> {t('health.stockExpired')}
                      </Badge>
                    )}
                    {lot.expiryStatus === 'expiring' && (
                      <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-amber-500/10 text-amber-700 dark:text-amber-400 h-5">
                        <Clock className="size-2.5 mr-1" /> {t('health.stockExpiring')}
                      </Badge>
                    )}
                  </div>
                  {lot.expiryDate && (
                    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                      {t('health.stockExpiry', {
                        date: new Date(lot.expiryDate).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }),
                      })}
                    </p>
                  )}
                </div>
                <Button variant="ghost" size="icon" className="size-8 rounded-lg text-destructive shrink-0" onClick={() => void handleDelete(lot)}>
                  <Trash2 className="size-3.5" />
                </Button>
              </div>
              {lot.initialQuantity > lot.quantity && (
                <p className="pt-2 border-t border-border/20 mt-2 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                  {t('health.stockConsumed', { n: String(lot.initialQuantity - lot.quantity) })}
                </p>
              )}
            </motion.div>
          ))}
        </div>
      )}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="rounded-3xl p-6 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-tight">{t('health.stockNew')}</DialogTitle>
            <DialogDescription className="text-xs">{t('health.stockNewDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.medicationLabel')}</Label>
              <Input value={medication} onChange={(e) => setMedication(e.target.value)} placeholder={t('health.medicationPlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.stockPresentation')}</Label>
                <select
                  value={presentation}
                  onChange={(e) => setPresentation(e.target.value)}
                  className="h-11 w-full rounded-xl bg-background/50 border border-white/5 px-3 font-bold text-sm"
                >
                  {PRESENTATIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.stockQuantity')}</Label>
                <Input type="number" min={0} max={10000} value={quantity} onChange={(e) => setQuantity(e.target.value)} className="h-11 rounded-xl font-bold" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('health.stockExpiryLabel')}</Label>
              <Input type="date" value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} className="h-11 rounded-xl font-bold" />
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
