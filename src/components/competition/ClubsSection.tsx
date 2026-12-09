// ============================================
// SECCIÓN «CLUBES» — Liga digital y clubes (V5 Fase E, P4)
// ============================================
// Pestaña nueva del módulo Competiciones: los clubs del usuario
// (fundados e invitado) con el flujo completo del plan §6.4:
//   - Fundar club (slug público saneado por el servidor).
//   - Unirse por código de invitación (8 caracteres).
//   - El organizador emite códigos y gestiona membresías.
//   - Torneos del club con jornadas y TABLA DE POSICIONES EN VIVO.
// Función ONLINE (declarada): clubes y torneos viven en el servidor
// (plan §5.3 «offline como requisito… o declara su necesidad de
// conexión» — pujas en vivo y tablas del club lo declaran en su
// estado vacío). Sin red: aviso honesto y botones deshabilitados.
// ============================================
'use client';

import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Users,
  Plus,
  Loader2,
  Trophy,
  KeyRound,
  ShieldCheck,
  WifiOff,
  Crown,
  Ticket,
  Ban,
  ChevronDown,
  ChevronUp,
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
import { toast } from 'sonner';
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { useI18n } from '@/lib/i18n-store';

// ============================================
// Tipos del contrato de /api/clubs y /api/tournaments/*
// ============================================
interface ClubRow {
  id: string;
  name: string;
  slug: string;
  logo: string | null;
  location: string | null;
  role: 'ORGANIZER' | 'MEMBER';
  memberCount: number;
  joinedAt: string;
}

interface RoundRow {
  id: string;
  number: number;
  date: string;
  releasePoint: string | null;
  status: string;
  resultCount: number;
}

interface TournamentRow {
  id: string;
  name: string;
  description: string | null;
  status: string;
  scoring: Array<{ position: number; points: number }>;
  rounds: RoundRow[];
}

interface StandingRow {
  memberId: string;
  memberName: string;
  points: number;
  wins: number;
  podiums: number;
  bestPosition: number | null;
}

interface StandingsResponse {
  tournament: { id: string; name: string; status: string; scoring: Array<{ position: number; points: number }> };
  standings: StandingRow[];
  rounds: Array<{
    id: string;
    number: number;
    date: string;
    releasePoint: string | null;
    status: string;
    results: Array<{ pigeonName: string; position: number; memberName: string; points: number }>;
  }>;
}

export function ClubsSection() {
  const { t } = useI18n();
  const [clubs, setClubs] = useState<ClubRow[]>([]);
  const [loading, setLoading] = useState(true);

  // Diálogos: fundar club / unirse por código / torneo nuevo
  const [foundDialogOpen, setFoundDialogOpen] = useState(false);
  const [joinDialogOpen, setJoinDialogOpen] = useState(false);
  const [tournamentDialogClubId, setTournamentDialogClubId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Formulario de fundar
  const [name, setName] = useState('');
  const [location, setLocation] = useState('');
  const [rules, setRules] = useState('');

  // Formulario de unirse
  const [joinCode, setJoinCode] = useState('');

  // Formulario de torneo
  const [tournamentName, setTournamentName] = useState('');
  const [tournamentDesc, setTournamentDesc] = useState('');

  // Detalle expandido: torneos del club + tabla en vivo
  const [expandedClubId, setExpandedClubId] = useState<string | null>(null);
  const [tournaments, setTournaments] = useState<TournamentRow[]>([]);
  const [tournamentsLoading, setTournamentsLoading] = useState(false);
  const [standings, setStandings] = useState<Record<string, StandingsResponse>>({});
  const [inviteCode, setInviteCode] = useState<string | null>(null);

  // NOTA (fix v4.30.1): el loader depende de ESTA t estable — el efecto
  // de montaje ya no re-dispara en cada render (identidad constante).
  const loadClubs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/api/clubs');
      if (res.ok) {
        setClubs(await res.json());
      } else if (isOnline()) {
        toast.error(t('clubs.loadError'));
      }
    } catch {
      // Sin red: la sección online declara su necesidad de conexión
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    queueMicrotask(() => {
      void loadClubs();
    });
  }, [loadClubs]);

  // ============================================
  // Acciones del club
  // ============================================
  const handleFound = async () => {
    if (!name.trim()) {
      toast.error(t('clubs.nameRequired'));
      return;
    }
    if (!isOnline()) {
      toast.error(t('clubs.onlineRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/clubs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          location: location.trim() || undefined,
          rules: rules.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('clubs.founded'));
        setFoundDialogOpen(false);
        setName('');
        setLocation('');
        setRules('');
        await loadClubs();
      } else {
        toast.error(body?.error ?? t('clubs.foundError'));
      }
    } catch {
      toast.error(t('clubs.foundError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase().replace(/[\s-]/g, '');
    if (!/^[A-HJKMNP-Z2-9]{8}$/.test(code)) {
      toast.error(t('clubs.codeInvalid'));
      return;
    }
    if (!isOnline()) {
      toast.error(t('clubs.onlineRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/clubs/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('clubs.joined', { name: body?.club?.name ?? '' }));
        setJoinDialogOpen(false);
        setJoinCode('');
        await loadClubs();
      } else {
        toast.error(body?.error ?? t('clubs.joinError'));
      }
    } catch {
      toast.error(t('clubs.joinError'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleInvite = async (clubId: string) => {
    if (!isOnline()) {
      toast.error(t('clubs.onlineRequired'));
      return;
    }
    try {
      const res = await apiFetch('/api/clubs/invites', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clubId }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        setInviteCode(body.code);
        toast.success(t('clubs.inviteIssued'));
      } else {
        toast.error(body?.error ?? t('clubs.inviteError'));
      }
    } catch {
      toast.error(t('clubs.inviteError'));
    }
  };

  const handleCreateTournament = async () => {
    const clubId = tournamentDialogClubId;
    if (!clubId || !tournamentName.trim()) {
      toast.error(t('clubs.tournamentNameRequired'));
      return;
    }
    if (!isOnline()) {
      toast.error(t('clubs.onlineRequired'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/clubs/${clubId}/tournaments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: tournamentName.trim(),
          description: tournamentDesc.trim() || undefined,
        }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        toast.success(t('clubs.tournamentCreated'));
        setTournamentDialogClubId(null);
        setTournamentName('');
        setTournamentDesc('');
        await loadTournaments(clubId);
      } else {
        toast.error(body?.error ?? t('clubs.tournamentError'));
      }
    } catch {
      toast.error(t('clubs.tournamentError'));
    } finally {
      setSubmitting(false);
    }
  };

  // ============================================
  // Torneos del club expandido + tabla en vivo
  // ============================================
  const loadTournaments = useCallback(async (clubId: string) => {
    setTournamentsLoading(true);
    try {
      const res = await apiFetch(`/api/clubs/${clubId}/tournaments`);
      if (res.ok) {
        const list: TournamentRow[] = await res.json();
        setTournaments(list);
        // Tabla en vivo de cada torneo (en paralelo)
        await Promise.all(
          list.map(async (trn) => {
            const sres = await apiFetch(`/api/tournaments/${trn.id}/standings`);
            if (sres.ok) {
              const data: StandingsResponse = await sres.json();
              setStandings((prev) => ({ ...prev, [trn.id]: data }));
            }
          }),
        );
      } else if (isOnline()) {
        toast.error(t('clubs.tournamentsLoadError'));
      }
    } catch {
      // Sin red
    } finally {
      setTournamentsLoading(false);
    }
  }, [t]);

  useEffect(() => {
    if (expandedClubId) {
      // Reset síncrono dentro de microtask (mismo patrón del repo para
      // evitar cascadas de render que el linter señala)
      queueMicrotask(() => {
        setTournaments([]);
        setStandings({});
        void loadTournaments(expandedClubId);
      });
    }
  }, [expandedClubId, loadTournaments]);

  // ============================================
  // Render
  // ============================================
  return (
    <div className="space-y-4">
      {/* Cabecera con acciones: fundar y unirse */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Users className="size-4 text-primary" />
          <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('clubs.title')}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            className="h-8 rounded-lg text-[9px] font-black uppercase tracking-widest"
            onClick={() => setJoinDialogOpen(true)}
            disabled={loading}
          >
            <KeyRound className="size-3 mr-1" /> {t('clubs.join')}
          </Button>
          <Button
            size="sm"
            className="h-8 rounded-lg bg-gradient-to-r from-primary to-primary/80 text-primary-foreground text-[9px] font-black uppercase tracking-widest"
            onClick={() => setFoundDialogOpen(true)}
            disabled={loading}
          >
            <Plus className="size-3 mr-1" /> {t('clubs.found')}
          </Button>
        </div>
      </div>

      {!isOnline() && (
        <div className="flex items-center gap-2 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3 py-2.5">
          <WifiOff className="size-3.5 text-amber-600 shrink-0" />
          <span className="text-[9px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-400">
            {t('clubs.onlineRequired')}
          </span>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-10">
          <Loader2 className="size-6 animate-spin text-primary" />
        </div>
      ) : clubs.length === 0 ? (
        <div className="glass-card rounded-2xl p-8 text-center space-y-2">
          <Users className="size-10 mx-auto text-muted-foreground/30" />
          <p className="text-sm font-black text-foreground uppercase">{t('clubs.empty')}</p>
          <p className="text-xs text-muted-foreground max-w-xs mx-auto">{t('clubs.emptyDesc')}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {clubs.map((club, i) => {
            const expanded = expandedClubId === club.id;
            return (
              <motion.div
                key={club.id}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.05 }}
                className="glass-card rounded-2xl p-4 space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <h3 className="text-sm font-black text-foreground uppercase truncate">{club.name}</h3>
                    <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">
                      /{club.slug}{club.location ? ` · ${club.location}` : ''}
                    </p>
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-muted/50 h-5">
                        <Users className="size-2.5 mr-1" /> {club.memberCount}
                      </Badge>
                      {club.role === 'ORGANIZER' && (
                        <Badge variant="secondary" className="border-none text-[8px] font-black uppercase tracking-widest bg-primary/10 text-primary h-5">
                          <Crown className="size-2.5 mr-1" /> {t('clubs.organizer')}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 rounded-lg shrink-0"
                    onClick={() => setExpandedClubId(expanded ? null : club.id)}
                    aria-label={expanded ? t('clubs.collapse') : t('clubs.expand')}
                  >
                    {expanded ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
                  </Button>
                </div>

                {/* Acciones del organizador */}
                {club.role === 'ORGANIZER' && !expanded && (
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 rounded-lg text-[8px] font-black uppercase tracking-widest"
                      onClick={() => void handleInvite(club.id)}
                    >
                      <Ticket className="size-3 mr-1" /> {t('clubs.issueInvite')}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 rounded-lg text-[8px] font-black uppercase tracking-widest"
                      onClick={() => setTournamentDialogClubId(club.id)}
                    >
                      <Trophy className="size-3 mr-1" /> {t('clubs.newTournament')}
                    </Button>
                  </div>
                )}

                {/* Código de invitación recién emitido (una sola vez) */}
                {inviteCode && club.role === 'ORGANIZER' && !expanded && (
                  <div className="rounded-xl border border-dashed border-primary/30 bg-primary/5 px-3 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-[9px] font-bold uppercase tracking-widest text-muted-foreground">
                      {t('clubs.inviteCode')}
                    </span>
                    <code className="text-sm font-black tracking-[0.2em] text-foreground">{inviteCode}</code>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 rounded-lg text-[8px] font-black uppercase"
                      onClick={() => {
                        void navigator.clipboard?.writeText(inviteCode);
                        toast.success(t('clubs.codeCopied'));
                      }}
                    >
                      {t('clubs.copy')}
                    </Button>
                  </div>
                )}

                {/* Detalle expandido: torneos + tabla en vivo */}
                {expanded && (
                  <div className="pt-2 border-t border-border/20 space-y-3">
                    {tournamentsLoading ? (
                      <div className="flex items-center justify-center py-6">
                        <Loader2 className="size-5 animate-spin text-primary" />
                      </div>
                    ) : tournaments.length === 0 ? (
                      <div className="text-center py-4 space-y-1.5">
                        <Trophy className="size-8 mx-auto text-muted-foreground/30" />
                        <p className="text-xs font-bold text-muted-foreground">{t('clubs.noTournaments')}</p>
                        {club.role === 'ORGANIZER' && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-7 rounded-lg text-[8px] font-black uppercase tracking-widest"
                            onClick={() => setTournamentDialogClubId(club.id)}
                          >
                            <Plus className="size-3 mr-1" /> {t('clubs.newTournament')}
                          </Button>
                        )}
                      </div>
                    ) : (
                      tournaments.map((trn) => {
                        const s = standings[trn.id];
                        return (
                          <div key={trn.id} className="rounded-xl bg-background/30 border border-border/10 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <p className="text-xs font-black text-foreground uppercase truncate">{trn.name}</p>
                                <p className="text-[9px] font-bold text-muted-foreground uppercase tracking-wider">
                                  {trn.rounds.length} {t('clubs.rounds')} · {trn.scoring.length} {t('clubs.categories')}
                                </p>
                              </div>
                              <Badge
                                variant="secondary"
                                className={`border-none text-[8px] font-black uppercase tracking-widest h-5 ${
                                  trn.status === 'COMPLETED'
                                    ? 'bg-success/10 text-success'
                                    : trn.status === 'IN_PROGRESS'
                                      ? 'bg-amber-500/10 text-amber-600'
                                      : 'bg-muted/50'
                                }`}
                              >
                                {t(`clubs.status.${trn.status.toLowerCase()}`)}
                              </Badge>
                            </div>

                            {/* TABLA DE POSICIONES EN VIVO (P4-4) */}
                            {s && s.standings.length > 0 && (
                              <div className="rounded-lg bg-background/40 overflow-hidden">
                                <div className="px-3 py-1.5 flex items-center gap-2 bg-primary/5">
                                  <ShieldCheck className="size-3 text-primary" />
                                  <span className="text-[8px] font-black uppercase tracking-widest text-primary">
                                    {t('clubs.liveStandings')}
                                  </span>
                                </div>
                                <table className="w-full text-[10px]">
                                  <thead>
                                    <tr className="text-muted-foreground uppercase tracking-wider">
                                      <th className="text-left font-black py-1 px-2">##</th>
                                      <th className="text-left font-black py-1">{t('clubs.member')}</th>
                                      <th className="text-right font-black py-1 px-2">{t('clubs.points')}</th>
                                      <th className="text-right font-black py-1 px-2">{t('clubs.wins')}</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {s.standings.slice(0, 10).map((row, idx) => (
                                      <tr key={row.memberId} className="border-t border-border/10">
                                        <td className="py-1 px-2 font-black text-muted-foreground">{idx + 1}</td>
                                        <td className="py-1 font-bold truncate">{row.memberName}</td>
                                        <td className="py-1 px-2 text-right font-black text-primary">{row.points}</td>
                                        <td className="py-1 px-2 text-right font-bold">{row.wins > 0 ? `🥇×${row.wins}` : '—'}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                            )}

                            {/* Última jornada con resultados */}
                            {s && s.rounds.filter((r) => r.results.length > 0).slice(-1).map((r) => (
                              <div key={r.id} className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground space-y-0.5">
                                <p>
                                  {t('clubs.lastRound', { n: String(r.number) })} ·{' '}
                                  {r.results
                                    .slice(0, 3)
                                    .map((res) => `${res.position}º ${res.pigeonName}`)
                                    .join(' · ')}
                                  {r.results.length > 3 ? '…' : ''}
                                </p>
                              </div>
                            ))}
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </motion.div>
            );
          })}
        </div>
      )}

      {/* Dialog: fundar club */}
      <Dialog open={foundDialogOpen} onOpenChange={setFoundDialogOpen}>
        <DialogContent className="rounded-3xl p-6 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-tight">{t('clubs.found')}</DialogTitle>
            <DialogDescription className="text-xs">{t('clubs.foundDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.nameLabel')}</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t('clubs.namePlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.locationLabel')}</Label>
              <Input value={location} onChange={(e) => setLocation(e.target.value)} placeholder={t('clubs.locationPlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.rulesLabel')}</Label>
              <Input value={rules} onChange={(e) => setRules(e.target.value)} placeholder={t('clubs.rulesPlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <p className="text-[9px] text-muted-foreground">{t('clubs.slugNote')}</p>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="outline" onClick={() => setFoundDialogOpen(false)} className="flex-1 h-12 rounded-2xl font-black uppercase tracking-widest text-[10px]">
              {t('clubs.cancel')}
            </Button>
            <Button
              disabled={submitting}
              onClick={() => void handleFound()}
              className="flex-1 h-12 rounded-2xl bg-gradient-to-r from-primary to-primary/80 text-primary-foreground font-black uppercase tracking-widest text-[10px]"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : t('clubs.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: unirse por código */}
      <Dialog open={joinDialogOpen} onOpenChange={setJoinDialogOpen}>
        <DialogContent className="rounded-3xl p-6 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-tight">{t('clubs.join')}</DialogTitle>
            <DialogDescription className="text-xs">{t('clubs.joinDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.codeLabel')}</Label>
              <Input
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="XXXXXXXX"
                maxLength={8}
                className="h-14 rounded-xl text-center text-xl font-black tracking-[0.3em]"
              />
            </div>
            <p className="text-[9px] text-muted-foreground">{t('clubs.codeNote')}</p>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="outline" onClick={() => setJoinDialogOpen(false)} className="flex-1 h-12 rounded-2xl font-black uppercase tracking-widest text-[10px]">
              {t('clubs.cancel')}
            </Button>
            <Button
              disabled={submitting}
              onClick={() => void handleJoin()}
              className="flex-1 h-12 rounded-2xl bg-gradient-to-r from-primary to-primary/80 text-primary-foreground font-black uppercase tracking-widest text-[10px]"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : t('clubs.joinConfirm')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog: nuevo torneo (organizador) */}
      <Dialog open={tournamentDialogClubId !== null} onOpenChange={(open) => !open && setTournamentDialogClubId(null)}>
        <DialogContent className="rounded-3xl p-6 max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-black uppercase tracking-tight">{t('clubs.newTournament')}</DialogTitle>
            <DialogDescription className="text-xs">{t('clubs.newTournamentDesc')}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.tournamentNameLabel')}</Label>
              <Input value={tournamentName} onChange={(e) => setTournamentName(e.target.value)} placeholder={t('clubs.tournamentNamePlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-[9px] font-black uppercase tracking-widest opacity-50">{t('clubs.tournamentDescLabel')}</Label>
              <Input value={tournamentDesc} onChange={(e) => setTournamentDesc(e.target.value)} placeholder={t('clubs.tournamentDescPlaceholder')} className="h-11 rounded-xl font-bold" />
            </div>
            <div className="flex items-start gap-2 rounded-xl border border-border/10 bg-muted/20 px-3 py-2.5">
              <Ban className="size-3.5 text-muted-foreground shrink-0 mt-0.5" />
              <p className="text-[9px] text-muted-foreground leading-relaxed">{t('clubs.scoringNote')}</p>
            </div>
          </div>
          <DialogFooter className="gap-3">
            <Button variant="outline" onClick={() => setTournamentDialogClubId(null)} className="flex-1 h-12 rounded-2xl font-black uppercase tracking-widest text-[10px]">
              {t('clubs.cancel')}
            </Button>
            <Button
              disabled={submitting}
              onClick={() => void handleCreateTournament()}
              className="flex-1 h-12 rounded-2xl bg-gradient-to-r from-primary to-primary/80 text-primary-foreground font-black uppercase tracking-widest text-[10px]"
            >
              {submitting ? <Loader2 className="size-4 animate-spin" /> : t('clubs.save')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
