// ============================================
// SECCIÓN «SUBASTAS» — Comunidad y mercado 2.0 (V5 Fase F, P6-2)
// ============================================
// Pestaña de la Comunidad del módulo Compra-Venta: subastas
// temporales del plan §6.6 — feed público de abiertas, las mías, las
// que sigo con puja; creación (función Pro del plan: «publicar: Pro»);
// pujas con ANTI-SNIPING de 2 min (el aviso explica la extensión);
// gestión del vendedor (retirar sin pujas / confirmar pago / constancia
// de impago) y valoraciones cruzadas tras SETTLED (P6-3).
// Función ONLINE (declarada): las pujas son EN VIVO contra el
// servidor (plan §5.3 — la sección declara su necesidad de conexión:
// sin red, aviso honesto y acciones deshabilitadas).
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Gavel,
  Plus,
  Loader2,
  WifiOff,
  Timer,
  TrendingUp,
  Users,
  Star,
  Ban,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eye,
  HandCoins,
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
// v4.32.1: URL absoluta de la ficha pública — en la APK el origin
// interno de Capacitor jamás gana (la ficha vive en el dominio web).
import { publicPigeonUrl } from '@/lib/pigeon-export';

// ============================================
// Tipos del contrato de /api/auctions y /api/auctions/[id]
// ============================================
interface ReputationSummary {
  seller: { avg: number; count: number };
  buyer: { avg: number; count: number };
  unpaidAuctions: number;
}

interface AuctionFeedRow {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  pigeonName: string | null;
  pigeonPhoto: string | null;
  startPrice: number;
  currentPrice: number;
  bidCount: number;
  currency: string;
  closesAt: string;
  extendedTimes: number;
  seller: { id: string; username: string; loftName: string | null };
  sellerReputation: ReputationSummary | null;
}

interface AuctionMineRow {
  id: string;
  title: string;
  startPrice: number;
  currentPrice: number;
  bidCount: number;
  currency: string;
  closesAt: string;
  status: string;
  winnerId: string | null;
  unpaidMarkedAt: string | null;
  settledAt: string | null;
  pigeonName: string | null;
  createdAt: string;
}

interface AuctionBiddingRow {
  id: string;
  title: string;
  currency: string;
  closesAt: string;
  status: string;
  seller: { username: string; loftName: string | null };
  myBid: number | null;
  bidCount: number;
}

interface AuctionDetail {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  startPrice: number;
  currentPrice: number;
  nextMinBid: number | null;
  currency: string;
  closesAt: string;
  extendedTimes: number;
  status: string;
  isSeller: boolean;
  seller: {
    id: string;
    username: string;
    loftName: string | null;
    reputation: ReputationSummary | null;
  };
  winner: { id: string; username: string; reputation: ReputationSummary | null } | null;
  pigeon: {
    name: string;
    ringNumber: string | null;
    shareToken: string | null;
    photo: string | null;
    color: string;
  } | null;
  unpaidMarkedAt: string | null;
  settledAt: string | null;
  bids: Array<{ id: string; amount: number; bidderName: string; createdAt: string }>;
  myRating: { score: number; role: string } | null;
  canRate: boolean;
}

type FeedResponse = {
  open: AuctionFeedRow[];
  mine: AuctionMineRow[];
  bidding: AuctionBiddingRow[];
};

/** Cuánto queda para el cierre (compacto y en español). */
function timeLeft(iso: string): string {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'cerrada';
  const mins = Math.floor(ms / 60000);
  if (mins < 60) return `${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 48) return `${hours} h ${mins % 60} min`;
  return `${Math.floor(hours / 24)} días`;
}

/** Estrellas compactas de reputación (P6-3 «visible en el anuncio»). */
function ReputationChip({ rep, role }: { rep: ReputationSummary | null; role: 'seller' | 'buyer' }) {
  const { t } = useI18n();
  const data = rep ? rep[role] : null;
  if (!data || data.count === 0) {
    return <span className="text-[10px] text-muted-foreground">{t('community.reputationNoReviews')}</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-600 dark:text-amber-400">
      <Star className="size-3 fill-amber-400 text-amber-500" />
      {data.avg.toFixed(1)} ({data.count})
      {rep && rep.unpaidAuctions > 0 && role === 'buyer' && (
        <span className="text-red-500" title={t('community.unpaidBadge')}>
          · {rep.unpaidAuctions}⚠
        </span>
      )}
    </span>
  );
}

export function SubastasSection() {
  const { t } = useI18n();
  const [loading, setLoading] = useState(true);
  const [feed, setFeed] = useState<FeedResponse>({ open: [], mine: [], bidding: [] });
  const [innerTab, setInnerTab] = useState<'open' | 'mine' | 'bidding'>('open');

  // Creación (Pro): formulario y diálogo
  const [createOpen, setCreateOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [userPigeons, setUserPigeons] = useState<Array<{ id: string; name: string; ringNumber: string | null }>>([]);
  const [form, setForm] = useState({
    title: '',
    description: '',
    pigeonId: '',
    startPrice: '',
    currency: 'USD',
    closesAt: '',
  });

  // Detalle: diálogo con pujas + gestión + valoración
  const [detail, setDetail] = useState<AuctionDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [bidAmount, setBidAmount] = useState('');
  const [ratingScore, setRatingScore] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [acting, setActing] = useState(false);
  const [bidHistoryOpen, setBidHistoryOpen] = useState(false);

  // ============================================
  // Carga (tres secciones en UNA respuesta del servidor)
  // ============================================
  const load = useCallback(async () => {
    if (!isOnline()) {
      setLoading(false);
      return;
    }
    try {
      const res = await apiFetch('/api/auctions');
      if (res.ok) {
        setFeed(await res.json());
      }
    } catch {
      toast.error(t('community.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Carga única por montaje (el botón Refrescar repite a pedido);
    // microtask para el mismo contrato de carga del repo.
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  useEffect(() => {
    if (createOpen && userPigeons.length === 0) {
      // Selector de ejemplares propios (mismo patrón del formulario del
      // mercado): páginas acotadas, solo activos.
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

  // ============================================
  // Crear subasta (Pro)
  // ============================================
  const submitCreate = async () => {
    if (!isOnline()) return;
    const closesAt = new Date(form.closesAt);
    if (!form.closesAt || Number.isNaN(closesAt.getTime())) {
      toast.error(t('community.auction.closesRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/auctions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          pigeonId: form.pigeonId || null,
          startPrice: Number(form.startPrice),
          currency: form.currency,
          closesAt: closesAt.toISOString(),
        }),
      });
      if (res.status === 402) {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? t('community.auction.proRequired'));
        return;
      }
      if (res.ok) {
        toast.success(t('community.auction.created'));
        setCreateOpen(false);
        setForm({ title: '', description: '', pigeonId: '', startPrice: '', currency: 'USD', closesAt: '' });
        load();
      } else {
        const data = await res.json().catch(() => null);
        toast.error(data?.error ?? t('community.loadError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================
  // Detalle + pujar
  // ============================================
  const openDetail = async (id: string) => {
    if (!isOnline()) return;
    haptic.tick();
    setDetailLoading(true);
    setDetail(null);
    try {
      const res = await apiFetch(`/api/auctions/${id}`);
      if (res.ok) {
        const data: AuctionDetail = await res.json();
        setDetail(data);
        setBidAmount(data.nextMinBid ? String(data.nextMinBid) : '');
        setBidHistoryOpen(false);
      } else {
        toast.error(t('community.loadError'));
      }
    } finally {
      setDetailLoading(false);
    }
  };

  const placeBid = async () => {
    if (!detail || !isOnline()) return;
    setActing(true);
    try {
      const res = await apiFetch(`/api/auctions/${detail.id}/bids`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: Number(bidAmount) }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        if (data?.extended) {
          // Anti-sniping (plan §6.6): explicamos la regla — el cierre
          // se movió para que nadie dispare en la campana.
          toast.success(t('community.auction.snipeExtended'));
        } else {
          toast.success(t('community.auction.bidPlaced'));
        }
        await openDetail(detail.id);
        load();
      } else {
        toast.error(data?.error ?? t('community.auction.bidError'));
      }
    } finally {
      setActing(false);
    }
  };

  // ============================================
  // Gestión del vendedor (cancel / settle / unpaid)
  // ============================================
  const sellerAction = async (action: 'cancel' | 'settle' | 'unpaid') => {
    if (!detail || !isOnline()) return;
    setActing(true);
    try {
      const res = await apiFetch(`/api/auctions/${detail.id}/manage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(
          action === 'cancel'
            ? t('community.auction.cancelled')
            : action === 'settle'
              ? t('community.auction.settled')
              : t('community.auction.unpaidMarked')
        );
        await openDetail(detail.id);
        load();
      } else {
        toast.error(data?.error ?? t('community.loadError'));
      }
    } finally {
      setActing(false);
    }
  };

  // ============================================
  // Valoración tras SETTLED (P6-3)
  // ============================================
  const submitRating = async () => {
    if (!detail || !isOnline()) return;
    setActing(true);
    try {
      const res = await apiFetch('/api/ratings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auctionId: detail.id,
          score: ratingScore,
          comment: ratingComment,
        }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('community.rating.thanks'));
        setRatingComment('');
        await openDetail(detail.id);
      } else {
        toast.error(data?.error ?? t('community.loadError'));
      }
    } finally {
      setActing(false);
    }
  };

  const currencySymbol = (c: string) => (c === 'CUP' ? '$' : c === 'USD' ? 'US$' : c === 'EUR' ? '€' : c);

  // ============================================
  // Render
  // ============================================
  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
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

      {/* Cabecera + crear (Pro) */}
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('community.auction.subtitle')}
          </p>
          <p className="text-xs text-muted-foreground">{t('community.auction.proNote')}</p>
        </div>
        <Button
          size="sm"
          className="rounded-xl h-8"
          onClick={() => {
            haptic.tick();
            // Cierre por defecto: mañana a esta hora (un día de subasta).
            const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
            tomorrow.setMinutes(tomorrow.getMinutes() - tomorrow.getTimezoneOffset());
            setForm((f) => ({ ...f, closesAt: f.closesAt || tomorrow.toISOString().slice(0, 16) }));
            setCreateOpen(true);
          }}
          disabled={!isOnline()}
        >
          <Plus className="size-3.5" />
          {t('community.auction.new')}
        </Button>
      </div>

      {/* Pestañas internas: abiertas / mías / sigo */}
      <div className="flex gap-1.5">
        {([
          ['open', t('community.auction.tabOpen'), feed.open.length],
          ['mine', t('community.auction.tabMine'), feed.mine.length],
          ['bidding', t('community.auction.tabBidding'), feed.bidding.length],
        ] as const).map(([value, label, count]) => (
          <button
            key={value}
            onClick={() => {
              haptic.tick();
              setInnerTab(value);
            }}
            className={`flex-1 rounded-lg px-2 py-1.5 text-[10px] font-black uppercase tracking-widest transition-colors ${
              innerTab === value
                ? 'bg-primary/15 text-primary'
                : 'bg-muted text-muted-foreground'
            }`}
          >
            {label} {count > 0 ? `· ${count}` : ''}
          </button>
        ))}
      </div>

      {/* FEED: abiertas */}
      {innerTab === 'open' && (
        feed.open.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-8">
            {t('community.auction.emptyOpen')}
          </p>
        ) : (
          <div className="space-y-3">
            {feed.open.map((a) => (
              <motion.button
                key={a.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => openDetail(a.id)}
                className="w-full text-left glass-card rounded-2xl p-3 flex gap-3 hover:shadow-lg transition-shadow"
              >
                <div className="size-16 rounded-xl overflow-hidden bg-muted shrink-0">
                  {a.pigeonPhoto || a.imageUrl ? (
                      <img
                      src={a.pigeonPhoto ?? a.imageUrl ?? ''}
                      alt={a.title}
                      className="size-full object-cover"
                    />
                  ) : (
                    <div className="size-full flex items-center justify-center">
                      <Gavel className="size-6 text-muted-foreground/40" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0 space-y-1">
                  <p className="text-sm font-black truncate">{a.title}</p>
                  <p className="text-[11px] text-muted-foreground truncate">
                    {a.seller.loftName ?? a.seller.username}
                    {a.pigeonName ? ` · ${a.pigeonName}` : ''}
                  </p>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-black text-primary">
                      {currencySymbol(a.currency)} {a.currentPrice.toFixed(2)}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      <TrendingUp className="inline size-3 mr-0.5" />
                      {a.bidCount}
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      <Timer className="inline size-3 mr-0.5" />
                      {timeLeft(a.closesAt)}
                    </span>
                    {a.extendedTimes > 0 && (
                      <Badge variant="outline" className="h-4 px-1.5 text-[8px] font-black uppercase tracking-widest text-amber-600 border-amber-500/40">
                        +{a.extendedTimes}
                      </Badge>
                    )}
                  </div>
                  <ReputationChip rep={a.sellerReputation} role="seller" />
                </div>
              </motion.button>
            ))}
          </div>
        )
      )}

      {/* Mías */}
      {innerTab === 'mine' && (
        feed.mine.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-8">
            {t('community.auction.emptyMine')}
          </p>
        ) : (
          <div className="space-y-3">
            {feed.mine.map((a) => (
              <motion.button
                key={a.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => openDetail(a.id)}
                className="w-full text-left glass-card rounded-2xl p-3 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-black truncate">{a.title}</p>
                  <Badge
                    variant="outline"
                    className={`shrink-0 h-5 px-2 text-[9px] font-black uppercase tracking-widest ${
                      a.status === 'OPEN'
                        ? 'text-emerald-600 border-emerald-500/40'
                        : a.status === 'SETTLED'
                          ? 'text-cyan-600 border-cyan-500/40'
                          : a.unpaidMarkedAt
                            ? 'text-red-600 border-red-500/40'
                            : 'text-muted-foreground'
                    }`}
                  >
                    {a.status === 'OPEN'
                      ? t('community.auction.statusOpen')
                      : a.status === 'SETTLED'
                        ? t('community.auction.statusSettled')
                        : a.unpaidMarkedAt
                          ? t('community.auction.statusUnpaid')
                          : t('community.auction.statusClosed')}
                  </Badge>
                </div>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="font-black text-foreground">
                    {currencySymbol(a.currency)} {a.currentPrice.toFixed(2)}
                  </span>
                  <span>· {a.bidCount} pujas</span>
                  {a.status === 'OPEN' && <span>· termina en {timeLeft(a.closesAt)}</span>}
                  {a.unpaidMarkedAt && (
                    <span className="text-red-600 dark:text-red-400">
                      · {t('community.auction.unpaidFlag')}
                    </span>
                  )}
                </div>
              </motion.button>
            ))}
          </div>
        )
      )}

      {/* Sigo (tengo puja) */}
      {innerTab === 'bidding' && (
        feed.bidding.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-8">
            {t('community.auction.emptyBidding')}
          </p>
        ) : (
          <div className="space-y-3">
            {feed.bidding.map((a) => (
              <motion.button
                key={a.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                onClick={() => openDetail(a.id)}
                className="w-full text-left glass-card rounded-2xl p-3 space-y-1"
              >
                <p className="text-sm font-black truncate">{a.title}</p>
                <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
                  <span>
                    {a.seller.loftName ?? a.seller.username} · {a.bidCount} pujas
                  </span>
                  {a.myBid != null && (
                    <span className="font-black text-primary">
                      {t('community.auction.myBid')} {currencySymbol(a.currency)}{' '}
                      {a.myBid.toFixed(2)}
                    </span>
                  )}
                  {a.status === 'OPEN' && (
                    <span className="text-amber-600 dark:text-amber-400">
                      · termina en {timeLeft(a.closesAt)}
                    </span>
                  )}
                </div>
              </motion.button>
            ))}
          </div>
        )
      )}

      {/* ============================================
          Diálogo: crear subasta (Pro)
          ============================================ */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Gavel className="size-4 text-primary" />
              {t('community.auction.new')}
            </DialogTitle>
            <DialogDescription>{t('community.auction.newDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="auction-title">{t('community.auction.titleLabel')}</Label>
              <Input
                id="auction-title"
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder={t('community.auction.titlePlaceholder')}
                maxLength={80}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auction-pigeon">{t('community.auction.pigeonLabel')}</Label>
              <select
                id="auction-pigeon"
                value={form.pigeonId}
                onChange={(e) => setForm({ ...form, pigeonId: e.target.value })}
                className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
              >
                <option value="">{t('community.auction.noPigeon')}</option>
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
                <Label htmlFor="auction-price">{t('community.auction.startPriceLabel')}</Label>
                <Input
                  id="auction-price"
                  type="number"
                  min="0.01"
                  step="0.5"
                  value={form.startPrice}
                  onChange={(e) => setForm({ ...form, startPrice: e.target.value })}
                  placeholder="100"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="auction-currency">{t('common.currency')}</Label>
                <select
                  id="auction-currency"
                  value={form.currency}
                  onChange={(e) => setForm({ ...form, currency: e.target.value })}
                  className="w-full rounded-xl border bg-background px-3 py-2 text-sm"
                >
                  <option value="USD">USD</option>
                  <option value="CUP">CUP</option>
                  <option value="EUR">EUR</option>
                </select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auction-closes">{t('community.auction.closesLabel')}</Label>
              <Input
                id="auction-closes"
                type="datetime-local"
                value={form.closesAt}
                onChange={(e) => setForm({ ...form, closesAt: e.target.value })}
              />
              <p className="text-[9px] text-muted-foreground">{t('community.auction.closesNote')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="auction-desc">{t('community.auction.descLabel')}</Label>
              <Textarea
                id="auction-desc"
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                placeholder={t('community.auction.descPlaceholder')}
                rows={2}
                maxLength={500}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              onClick={submitCreate}
              disabled={submitting || !form.title.trim() || !form.startPrice || !form.closesAt}
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Gavel className="size-4" />}
              {t('community.auction.publish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ============================================
          Diálogo: detalle + pujar + gestionar + valorar
          ============================================ */}
      <Dialog open={detail !== null || detailLoading} onOpenChange={(o) => !o && setDetail(null)}>
        <DialogContent className="rounded-3xl max-h-[90vh] overflow-y-auto">
          {detailLoading && !detail && (
            <div className="space-y-3 py-4">
              <Skeleton className="h-32 w-full rounded-2xl" />
              <Skeleton className="h-8 w-2/3 rounded-xl" />
            </div>
          )}
          {detail && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <Gavel className="size-4 text-primary" />
                  {detail.title}
                </DialogTitle>
                <DialogDescription className="flex flex-wrap items-center gap-2">
                  <span>
                    {detail.seller.loftName ?? detail.seller.username} ·{' '}
                    {t('community.auction.reputationSeller')}
                  </span>
                  <ReputationChip rep={detail.seller.reputation} role="seller" />
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-3">
                {/* Estado + precio actual */}
                <div className="glass-card rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-2xl font-black text-primary">
                      {currencySymbol(detail.currency)} {detail.currentPrice.toFixed(2)}
                    </span>
                    <Badge
                      variant="outline"
                      className={`h-5 px-2 text-[9px] font-black uppercase tracking-widest ${
                        detail.status === 'OPEN'
                          ? 'text-emerald-600 border-emerald-500/40'
                          : detail.status === 'SETTLED'
                            ? 'text-cyan-600 border-cyan-500/40'
                            : 'text-muted-foreground'
                      }`}
                    >
                      {detail.status === 'OPEN'
                        ? t('community.auction.statusOpen')
                        : detail.status === 'SETTLED'
                          ? t('community.auction.statusSettled')
                          : detail.status === 'CANCELLED'
                            ? t('community.auction.statusCancelled')
                            : t('community.auction.statusClosed')}
                    </Badge>
                  </div>
                  <div className="flex items-center gap-2 text-[11px] text-muted-foreground flex-wrap">
                    <span>
                      <Timer className="inline size-3 mr-0.5" />
                      {detail.status === 'OPEN'
                        ? `${t('community.auction.endsIn')} ${timeLeft(detail.closesAt)}`
                        : `${t('community.auction.ended')} ${new Date(detail.closesAt).toLocaleDateString()}`}
                    </span>
                    {detail.extendedTimes > 0 && (
                      <span className="text-amber-600 dark:text-amber-400">
                        · {t('community.auction.extendedTimes', { n: String(detail.extendedTimes) })}
                      </span>
                    )}
                  </div>
                  {detail.description && (
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {detail.description}
                    </p>
                  )}
                  {detail.pigeon && (
                    <p className="text-[11px] text-muted-foreground">
                      {detail.pigeon.name}
                      {detail.pigeon.ringNumber ? ` · Anilla ${detail.pigeon.ringNumber}` : ''} ·{' '}
                      {detail.pigeon.color}
                      {detail.pigeon.shareToken && (
                        <a
                          href={publicPigeonUrl(detail.pigeon.shareToken)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-1 text-primary font-black uppercase text-[9px] tracking-widest"
                        >
                          {t('community.auction.viewPigeon')} →
                        </a>
                      )}
                    </p>
                  )}
                </div>

                {/* Ganador (tras el cierre) */}
                {detail.winner && (
                  <div className="glass-card rounded-2xl p-3 space-y-1">
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      {t('community.auction.winnerLabel')}
                    </p>
                    <p className="text-sm font-bold">{detail.winner.username}</p>
                    <ReputationChip rep={detail.winner.reputation} role="buyer" />
                    {detail.unpaidMarkedAt && (
                      <p className="text-[11px] text-red-600 dark:text-red-400 flex items-center gap-1">
                        <AlertTriangle className="size-3" />
                        {t('community.auction.unpaidFlag')}
                      </p>
                    )}
                  </div>
                )}

                {/* Pujar (cualquiera, mientras esté abierta) */}
                {detail.status === 'OPEN' && !detail.isSeller && isOnline() && (
                  <div className="glass-card rounded-2xl p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="bid-amount">{t('community.auction.bidLabel')}</Label>
                      {detail.nextMinBid != null && (
                        <span className="text-[10px] text-muted-foreground">
                          {t('community.auction.minBid')} {currencySymbol(detail.currency)}{' '}
                          {detail.nextMinBid.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        id="bid-amount"
                        type="number"
                        min="0.01"
                        step="1"
                        value={bidAmount}
                        onChange={(e) => setBidAmount(e.target.value)}
                      />
                      <Button onClick={placeBid} disabled={acting || !bidAmount}>
                        {acting ? (
                          <Loader2 className="size-4 animate-spin" />
                        ) : (
                          <HandCoins className="size-4" />
                        )}
                        {t('community.auction.bid')}
                      </Button>
                    </div>
                    <p className="text-[9px] text-muted-foreground">
                      {t('community.auction.snipeNote')}
                    </p>
                  </div>
                )}

                {/* Gestión del vendedor */}
                {detail.isSeller && (
                  <div className="glass-card rounded-2xl p-3 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      {t('community.auction.sellerZone')}
                    </p>
                    {detail.status === 'OPEN' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full rounded-xl h-8 text-red-600 dark:text-red-400 border-red-500/30"
                        onClick={() => sellerAction('cancel')}
                        disabled={acting}
                      >
                        <Ban className="size-3.5" />
                        {t('community.auction.cancel')}
                      </Button>
                    )}
                    {detail.status === 'CLOSED' && detail.winner && !detail.settledAt && (
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          size="sm"
                          className="rounded-xl h-8"
                          onClick={() => sellerAction('settle')}
                          disabled={acting}
                        >
                          <CheckCircle2 className="size-3.5" />
                          {t('community.auction.confirmPaid')}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          className="rounded-xl h-8 text-amber-600 dark:text-amber-400 border-amber-500/30"
                          onClick={() => sellerAction('unpaid')}
                          disabled={acting || !!detail.unpaidMarkedAt}
                        >
                          <AlertTriangle className="size-3.5" />
                          {t('community.auction.markUnpaid')}
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* Valoración (tras SETTLED) */}
                {detail.canRate && (
                  <div className="glass-card rounded-2xl p-3 space-y-2">
                    <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                      {t('community.rating.title')}
                    </p>
                    <div className="flex gap-1.5">
                      {[1, 2, 3, 4, 5].map((score) => (
                        <button
                          key={score}
                          onClick={() => {
                            haptic.tick();
                            setRatingScore(score);
                          }}
                          className={`p-1 rounded-lg transition-transform ${
                            score <= ratingScore ? 'scale-110' : 'opacity-40'
                          }`}
                          aria-label={`${score} estrellas`}
                        >
                          <Star
                            className={`size-5 ${
                              score <= ratingScore
                                ? 'fill-amber-400 text-amber-500'
                                : 'text-muted-foreground'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <Textarea
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder={t('community.rating.placeholder')}
                      rows={2}
                      maxLength={280}
                    />
                    <Button size="sm" className="w-full rounded-xl h-8" onClick={submitRating} disabled={acting}>
                      <Star className="size-3.5" />
                      {t('community.rating.submit')}
                    </Button>
                  </div>
                )}
                {detail.myRating && (
                  <p className="text-[11px] text-muted-foreground text-center">
                    {t('community.rating.alreadyRated')} ({detail.myRating.score}/5)
                  </p>
                )}

                {/* Historial de pujas (plegable) */}
                <button
                  className="w-full flex items-center justify-between glass-card rounded-2xl p-3"
                  onClick={() => {
                    haptic.tick();
                    setBidHistoryOpen(!bidHistoryOpen);
                  }}
                >
                  <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    {t('community.auction.historyLabel')} ({detail.bids.length})
                  </span>
                  {bidHistoryOpen ? (
                    <ChevronUp className="size-4 text-muted-foreground" />
                  ) : (
                    <ChevronDown className="size-4 text-muted-foreground" />
                  )}
                </button>
                {bidHistoryOpen && (
                  <div className="glass-card rounded-2xl divide-y">
                    {detail.bids.length === 0 ? (
                      <p className="p-3 text-[11px] text-muted-foreground text-center">
                        {t('community.auction.noBids')}
                      </p>
                    ) : (
                      detail.bids.map((b, i) => (
                        <div key={b.id} className="flex items-center justify-between p-3">
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            {i === 0 && <Eye className="size-3 text-emerald-500" />}
                            {b.bidderName}
                          </span>
                          <span className="text-xs font-mono font-black">
                            {currencySymbol(detail.currency)} {b.amount.toFixed(2)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {/* Regla anti-snipe explicada (transparencia del plan) */}
                <p className="text-[9px] text-muted-foreground text-center flex items-center justify-center gap-1">
                  <Users className="size-3" />
                  {t('community.auction.snipeFooter')}
                </p>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
