// ============================================
// SECCIÓN «PERFIL PÚBLICO + INSIGNIAS» (V5 Fase F, P6-1 + P6-7)
// ============================================
// Gestión del perfil público del palomar (opt-in, página /loft/[slug])
// con la TARJETA PARA PRESUMIR (P6-6: enlace con marca para WhatsApp y
// Telegram) y la vitrina de insignias (P6-7) con evaluación de hitos y
// progreso hacia el próximo nivel. Crear el perfil es función Pro del
// plan; editarlo y retirarlo es siempre del dueño (sus datos).
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Globe,
  Loader2,
  WifiOff,
  Share2,
  Copy,
  Send,
  Award,
  RefreshCw,
  Trash2,
  Star,
  ChevronUp,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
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
import {
  copyShareText,
  openWhatsAppShare,
  openTelegramShare,
  publicLoftUrl,
} from '@/lib/pigeon-export';

// ============================================
// Tipos del contrato de /api/loft-profile y /api/badges
// ============================================
interface LoftProfile {
  slug: string;
  displayName: string;
  bio: string | null;
  coverUrl: string | null;
  featuredPigeonIds: string[];
  showSeasonStats: boolean;
}

interface BadgeRow {
  code: string;
  category: string;
  tier: 'BRONZE' | 'SILVER' | 'GOLD' | 'DIAMOND';
  nameEs: string;
  nameEn: string;
  descEs: string;
  descEn: string;
  threshold: number;
  earnedAt: string;
  seen: boolean;
}

interface BadgesResponse {
  version: number;
  earned: BadgeRow[];
  progress: Record<string, { metric: number; next: number | null }>;
  hasNew: boolean;
}

/** Colores por nivel (bronce-diamante del plan). */
const TIER_STYLES: Record<BadgeRow['tier'], string> = {
  BRONZE: 'bg-orange-500/15 text-orange-600 dark:text-orange-400 border-orange-500/30',
  SILVER: 'bg-slate-400/15 text-slate-500 dark:text-slate-300 border-slate-400/30',
  GOLD: 'bg-amber-400/15 text-amber-600 dark:text-amber-400 border-amber-400/30',
  DIAMOND: 'bg-cyan-400/15 text-cyan-600 dark:text-cyan-400 border-cyan-400/30',
};

const CATEGORY_LABELS: Record<string, string> = {
  PALOMAR: 'community.badges.catPalomar',
  CAPTURAS: 'community.badges.catCapturas',
  PEDIGRI: 'community.badges.catPedigri',
  SALUD: 'community.badges.catSalud',
  COMPETICION: 'community.badges.catCompeticion',
};

export function PerfilPublicoSection() {
  const { t, locale } = useI18n();
  const [loading, setLoading] = useState(true);
  const [profile, setProfile] = useState<LoftProfile | null>(null);

  // Formulario (creación/edición comparten estado)
  const [editing, setEditing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [userPigeons, setUserPigeons] = useState<Array<{ id: string; name: string; ringNumber: string | null }>>([]);
  const [form, setForm] = useState({
    displayName: '',
    bio: '',
    featuredPigeonIds: [] as string[],
    showSeasonStats: true,
  });

  // Insignias
  const [badges, setBadges] = useState<BadgesResponse | null>(null);
  const [evaluating, setEvaluating] = useState(false);

  // Retiro (opt-out) con confirmación
  const [removeOpen, setRemoveOpen] = useState(false);

  const load = useCallback(async () => {
    if (!isOnline()) {
      setLoading(false);
      return;
    }
    try {
      const [profileRes, badgesRes] = await Promise.all([
        apiFetch('/api/loft-profile'),
        apiFetch('/api/badges'),
      ]);
      if (profileRes.ok) {
        const data = await profileRes.json();
        if (data) {
          setProfile(data);
          setForm({
            displayName: data.displayName,
            bio: data.bio ?? '',
            featuredPigeonIds: data.featuredPigeonIds ?? [],
            showSeasonStats: data.showSeasonStats ?? true,
          });
        }
      }
      if (badgesRes.ok) {
        setBadges(await badgesRes.json());
      }
    } catch {
      toast.error(t('community.loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    // Microtask: difiere el setLoading síncrono fuera del effect (el
    // offline-path corta con setLoading(false) — mismo patrón del repo).
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  // Cargar ejemplares al entrar a edición (selector de destacados)
  useEffect(() => {
    if (editing && userPigeons.length === 0) {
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
  }, [editing, userPigeons.length]);

  // ============================================
  // Acciones del perfil
  // ============================================
  const openEdit = () => {
    setEditing(true);
    if (!profile) {
      // Creación: displayName por defecto del palomar del usuario si existe.
      setForm({ displayName: '', bio: '', featuredPigeonIds: [], showSeasonStats: true });
    }
  };

  const submitProfile = async () => {
    if (!isOnline()) return;
    setSubmitting(true);
    try {
      const payload = {
        displayName: form.displayName,
        bio: form.bio,
        showSeasonStats: form.showSeasonStats,
        // En creación va como lista; en edición la ruta acepta el body igual.
        ...(profile ? { featuredPigeonIds: form.featuredPigeonIds } : {}),
      };
      const res = await apiFetch('/api/loft-profile', {
        method: profile ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(profile ? t('community.profile.saved') : t('community.profile.created'));
        setEditing(false);
        load();
      } else if (res.status === 402) {
        toast.error(data?.error ?? t('community.profile.proRequired'));
        setEditing(false);
      } else {
        toast.error(data?.error ?? t('community.loadError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const removeProfile = async () => {
    if (!isOnline() || !profile) return;
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/loft-profile', { method: 'DELETE' });
      if (res.ok) {
        toast.success(t('community.profile.removed'));
        setProfile(null);
        setRemoveOpen(false);
      } else {
        toast.error(t('community.loadError'));
      }
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================
  // Tarjeta para presumir (P6-6): enlace público /loft/[slug]
  // v4.32.1: publicLoftUrl — en la APK el origin interno de Capacitor
  // (https://localhost) jamás gana: el enlace compartido apunta al
  // dominio web donde vive la página pública.
  // ============================================
  const publicUrl = profile ? publicLoftUrl(profile.slug) : '';
  const shareText = profile
    ? t('community.profile.shareText', { name: profile.displayName, url: publicUrl })
    : '';

  const evaluateBadges = async () => {
    if (!isOnline()) return;
    haptic.tick();
    setEvaluating(true);
    try {
      const res = await apiFetch('/api/badges/evaluate', { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        if (data.newBadges && data.newBadges.length > 0) {
          toast.success(t('community.badges.newEarned', { n: String(data.newBadges.length) }));
        } else {
          toast.info(t('community.badges.noNew'));
        }
        // Refresca la vitrina (GET marca las nuevas como vistas).
        const badgesRes = await apiFetch('/api/badges');
        if (badgesRes.ok) setBadges(await badgesRes.json());
      } else {
        toast.error(t('community.loadError'));
      }
    } finally {
      setEvaluating(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-24 w-full rounded-2xl" />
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

      {/* ===== PERFIL PÚBLICO ===== */}
      {profile ? (
        <div className="glass-card rounded-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                {t('community.profile.yours')}
              </p>
              <p className="text-base font-black truncate">{profile.displayName}</p>
              <p className="text-[11px] text-muted-foreground truncate">/loft/{profile.slug}</p>
            </div>
            <Button size="sm" variant="outline" className="rounded-xl h-8 shrink-0" onClick={openEdit}>
              {t('common.edit')}
            </Button>
          </div>

          {profile.bio && (
            <p className="text-xs leading-relaxed text-muted-foreground">{profile.bio}</p>
          )}

          {/* Tarjeta para presumir (P6-6): compartir el enlace público */}
          <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-primary">
              {t('community.profile.shareTitle')}
            </p>
            <p className="text-[10px] text-muted-foreground leading-relaxed">
              {t('community.profile.shareNote')}
            </p>
            <div className="grid grid-cols-3 gap-2">
              <Button
                size="sm"
                className="rounded-xl h-8 bg-[#25D366]/20 text-[#25D366] hover:bg-[#25D366]/30 border border-[#25D366]/30"
                onClick={() => openWhatsAppShare(shareText)}
              >
                <Share2 className="size-3.5" />
                WhatsApp
              </Button>
              <Button
                size="sm"
                className="rounded-xl h-8 bg-sky-500/20 text-sky-400 hover:bg-sky-500/30 border border-sky-500/30"
                onClick={() => openTelegramShare(shareText)}
              >
                <Send className="size-3.5" />
                Telegram
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="rounded-xl h-8"
                onClick={async () => {
                  if (await copyShareText(publicUrl)) {
                    toast.success(t('community.profile.copied'));
                  }
                }}
              >
                <Copy className="size-3.5" />
                {t('community.profile.copy')}
              </Button>
            </div>
          </div>

          <Button
            variant="ghost"
            size="sm"
            className="w-full rounded-xl h-7 text-red-600 dark:text-red-400"
            onClick={() => setRemoveOpen(true)}
          >
            <Trash2 className="size-3.5" />
            {t('community.profile.remove')}
          </Button>
        </div>
      ) : (
        <div className="glass-card rounded-2xl p-4 space-y-3 text-center">
          <Globe className="size-8 mx-auto text-primary/60" />
          <div className="space-y-1">
            <p className="text-sm font-black">{t('community.profile.noneTitle')}</p>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              {t('community.profile.noneDesc')}
            </p>
          </div>
          <Button size="sm" className="rounded-xl h-9" onClick={openEdit} disabled={!isOnline()}>
            <Globe className="size-4" />
            {t('community.profile.create')}
          </Button>
        </div>
      )}

      {/* ===== INSIGNIAS (P6-7) ===== */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('community.badges.title')} · {badges?.earned.length ?? 0}/20
          </p>
          <Button
            size="sm"
            variant="outline"
            className="rounded-xl h-7"
            onClick={evaluateBadges}
            disabled={evaluating || !isOnline()}
          >
            {evaluating ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            {t('community.badges.evaluate')}
          </Button>
        </div>

        {badges === null ? (
          <Skeleton className="h-20 w-full rounded-2xl" />
        ) : badges.earned.length === 0 ? (
          <p className="text-center text-xs text-muted-foreground py-6">
            {t('community.badges.empty')}
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {badges.earned.map((b) => {
              const isEn = locale === 'en';
              const categoryKey = CATEGORY_LABELS[b.category] ?? b.category;
              return (
                <motion.div
                  key={b.code}
                  initial={{ opacity: 0, scale: 0.95 }}
                  animate={{ opacity: 1, scale: 1 }}
                  className={`glass-card rounded-2xl p-3 space-y-1.5 border ${TIER_STYLES[b.tier]}`}
                >
                  <div className="flex items-center gap-1.5">
                    <Award className="size-4 shrink-0" />
                    <p className="text-xs font-black truncate">
                      {isEn ? b.nameEn : b.nameEs}
                    </p>
                    {!b.seen && (
                      <Badge className="ml-auto h-4 px-1.5 text-[8px] font-black uppercase tracking-widest shrink-0">
                        {t('community.badges.new')}
                      </Badge>
                    )}
                  </div>
                  <p className="text-[10px] text-muted-foreground truncate">
                    {t(categoryKey)} · {isEn ? b.descEn : b.descEs}
                  </p>
                  <p className="text-[9px] text-muted-foreground/60">
                    {t('community.badges.earned')} {new Date(b.earnedAt).toLocaleDateString()}
                  </p>
                </motion.div>
              );
            })}
          </div>
        )}

        {/* Progreso hacia el próximo hito por categoría */}
        {badges && Object.keys(badges.progress).length > 0 && (
          <div className="glass-card rounded-2xl p-3 space-y-2">
            <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
              {t('community.badges.progressTitle')}
            </p>
            {Object.entries(badges.progress).map(([category, p]) => (
              <div key={category} className="space-y-1">
                <div className="flex items-center justify-between text-[10px]">
                  <span className="font-black uppercase tracking-widest text-muted-foreground">
                    {t(CATEGORY_LABELS[category] ?? category)}
                  </span>
                  <span className="text-muted-foreground">
                    {p.next != null ? `${p.metric}/${p.next}` : `${p.metric} · ${t('community.badges.maxTier')}`}
                  </span>
                </div>
                {p.next != null && (
                  <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-orange-500 via-amber-400 to-cyan-400"
                      style={{ width: `${Math.min(100, (p.metric / p.next) * 100)}%` }}
                    />
                  </div>
                )}
                {p.next == null && (
                  <div className="flex items-center gap-1 text-[9px] text-cyan-600 dark:text-cyan-400">
                    <ChevronUp className="size-3" />
                    {t('community.badges.diamondDone')}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ============================================
          Diálogo: crear/editar perfil
          ============================================ */}
      <Dialog open={editing} onOpenChange={setEditing}>
        <DialogContent className="rounded-3xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Globe className="size-4 text-primary" />
              {profile ? t('community.profile.editTitle') : t('community.profile.createTitle')}
            </DialogTitle>
            <DialogDescription>
              {profile ? t('community.profile.editDesc') : t('community.profile.createDesc')}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="profile-name">{t('community.profile.nameLabel')}</Label>
              <Input
                id="profile-name"
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                maxLength={60}
              />
              <p className="text-[9px] text-muted-foreground">{t('community.profile.nameNote')}</p>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="profile-bio">{t('community.profile.bioLabel')}</Label>
              <Textarea
                id="profile-bio"
                value={form.bio}
                onChange={(e) => setForm({ ...form, bio: e.target.value })}
                rows={2}
                maxLength={280}
              />
            </div>
            {profile && (
              <>
                <div className="space-y-1.5">
                  <Label>{t('community.profile.featuredLabel')}</Label>
                  <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto">
                    {userPigeons.map((p) => {
                      const selected = form.featuredPigeonIds.includes(p.id);
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            haptic.tick();
                            setForm((f) => ({
                              ...f,
                              featuredPigeonIds: selected
                                ? f.featuredPigeonIds.filter((id) => id !== p.id)
                                : f.featuredPigeonIds.length >= 6
                                  ? f.featuredPigeonIds
                                  : [...f.featuredPigeonIds, p.id],
                            }));
                          }}
                          className={`rounded-xl border px-2 py-1.5 text-left text-[11px] font-bold transition-colors ${
                            selected
                              ? 'border-primary/50 bg-primary/10 text-primary'
                              : 'border-border hover:bg-muted'
                          }`}
                        >
                          {p.name}
                          {selected && ' ★'}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[9px] text-muted-foreground">
                    {t('community.profile.featuredNote')}
                  </p>
                </div>
                <div className="flex items-center justify-between rounded-xl border p-3">
                  <div className="space-y-0.5">
                    <p className="text-xs font-black">{t('community.profile.statsLabel')}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {t('community.profile.statsNote')}
                    </p>
                  </div>
                  <Switch
                    checked={form.showSeasonStats}
                    onCheckedChange={(v) => setForm({ ...form, showSeasonStats: v })}
                  />
                </div>
              </>
            )}
          </div>
          <DialogFooter>
            <Button onClick={submitProfile} disabled={submitting || form.displayName.trim().length < 3}>
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Star className="size-4" />}
              {profile ? t('community.profile.save') : t('community.profile.publish')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmación de retiro */}
      <Dialog open={removeOpen} onOpenChange={setRemoveOpen}>
        <DialogContent className="rounded-3xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trash2 className="size-4 text-red-500" />
              {t('community.profile.removeConfirmTitle')}
            </DialogTitle>
            <DialogDescription>{t('community.profile.removeConfirmDesc')}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoveOpen(false)}>
              {t('common.cancel')}
            </Button>
            <Button
              className="bg-red-500/90 hover:bg-red-500"
              onClick={removeProfile}
              disabled={submitting}
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
              {t('community.profile.remove')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
