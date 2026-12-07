// ============================================
// EQUIPO DEL PALOMAR — SECCIÓN DE CONFIGURACIÓN (V5 Fase A, P8-1)
// ============================================
// Tarjeta de «Equipo del Palomar» en Configuración → Sistema:
//   - DUEÑO: invita cuidadores por código de un solo uso, ve su equipo
//     y revoca accesos. Puerta Pro (la invitación la paga el dueño).
//   - CUIDADOR: canjea el código del dueño («Unerse a un palomar»),
//     ve sus colaboraciones y entra/sale del modo cuidador.
//
// Modo cuidador = ONLINE declarado (plan V5 §7.5): las capturas en
// nombre del dueño requieren conexión y la UI lo dice («modo cuidador:
// registro de capturas online»); el offline del propio usuario y del
// dueño no cambia.
// ============================================
'use client';

import { useEffect, useState } from 'react';
import { Users, UserPlus, Copy, Check, LogOut, Loader2, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { haptic } from '@/lib/haptics';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/store/app-store';
import { useI18n } from '@/lib/i18n-store';
import { useLoftContextStore } from '@/lib/loft-context-store';

interface MemberRow {
  id: string;
  username: string;
  loftName: string | null;
  status: 'ACTIVE' | 'REVOKED';
  joinedAt: string;
}

interface MembershipRow {
  loftId: string;
  ownerUsername: string;
  loftName: string | null;
  joinedAt: string;
}

export function LoftTeamSection() {
  const { t } = useI18n();
  const isPremium = useAppStore((s) => s.isPremium);
  const navigate = useAppStore((s) => s.navigate);
  const activeLoft = useLoftContextStore((s) => s.activeLoft);
  const enterLoft = useLoftContextStore((s) => s.enterLoft);
  const exitLoft = useLoftContextStore((s) => s.exitLoft);

  const [members, setMembers] = useState<MemberRow[] | null>(null);
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [invite, setInvite] = useState<{ code: string; expiresAt: string } | null>(null);
  const [generating, setGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joining, setJoining] = useState(false);
  // Recarga del equipo al revocar/unirse (patrón reloadKey del Dashboard:
  // los handlers incrementan y el efecto re-corre la carga completa)
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function loadTeam() {
      // Equipo propio (dueño) + colaboraciones (cuidador) en paralelo:
      // cada ruta responde según el rol del usuario y ninguna falla la
      // otra (402/403 del lado dueño sin Pro se tratan como «sin datos»).
      try {
        const [membersRes, contextRes] = await Promise.all([
          apiFetch('/api/loft/members'),
          apiFetch('/api/loft/context'),
        ]);
        if (cancelled) return;
        if (membersRes.ok) {
          const data = await membersRes.json();
          if (!cancelled) setMembers(data.members ?? []);
        } else {
          setMembers([]);
        }
        if (contextRes.ok) {
          const data = await contextRes.json();
          if (!cancelled) setMemberships(data.memberships ?? []);
        }
      } catch {
        // Sin red: la sección muestra su estado vacío (offline-friendly)
        if (!cancelled) setMembers(null);
      }
    }
    loadTeam();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  /** Recarga el equipo tras una mutación (revocar/unirse). */
  const reloadTeam = () => setReloadKey((k) => k + 1);

  const handleGenerateInvite = async () => {
    setGenerating(true);
    haptic.light();
    try {
      const res = await apiFetch('/api/loft/invites', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'No se pudo generar el código');
        return;
      }
      setInvite({ code: data.code, expiresAt: data.expiresAt });
      haptic.success();
    } catch {
      toast.error('Sin conexión: la invitación necesita red');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopyCode = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite.code);
      setCopied(true);
      toast.success(t('team.copied'));
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // WebView sin clipboard API: el usuario lee el código de pantalla
      toast.info('Copia el código: ' + invite.code);
    }
  };

  const handleRevoke = async (memberId: string) => {
    haptic.light();
    if (!window.confirm(t('team.revokeConfirm'))) return;
    try {
      const res = await apiFetch(`/api/loft/members/${memberId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? 'No se pudo revocar');
        return;
      }
      toast.success('Acceso revocado');
      reloadTeam();
    } catch {
      toast.error('Sin conexión para revocar');
    }
  };

  const handleJoin = async () => {
    const code = joinCode.trim().toUpperCase();
    if (!code) return;
    setJoining(true);
    haptic.light();
    try {
      const res = await apiFetch('/api/loft/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('team.joinInvalid'));
        return;
      }
      toast.success(t('team.joinOk'));
      setJoinCode('');
      haptic.success();
      reloadTeam();
    } catch {
      toast.error('Sin conexión: unirse necesita red');
    } finally {
      setJoining(false);
    }
  };

  const handleExitLoft = () => {
    exitLoft();
    toast.info(t('team.switchedOwn'));
    haptic.light();
  };

  return (
    <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-xl bg-violet-500/10 text-violet-500 flex items-center justify-center">
          <Users className="size-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">{t('team.title')}</h3>
          <p className="text-[9px] font-bold text-muted-foreground opacity-70">
            {t('config.section.equipoDesc')}
          </p>
        </div>
      </div>

      {/* Modo cuidador activo: banner + salida */}
      {activeLoft && (
        <div className="rounded-2xl border border-violet-500/30 bg-violet-500/10 p-4 space-y-2">
          <p className="text-xs font-black text-violet-400">
            {t('team.collaborating', { name: activeLoft.ownerUsername })}
          </p>
          <p className="text-[10px] font-bold text-muted-foreground">{t('team.collaboratingOnline')}</p>
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-xl text-[10px] font-black uppercase tracking-widest w-full"
            onClick={handleExitLoft}
          >
            <LogOut className="size-3.5 mr-2" /> {t('team.backToMine')}
          </Button>
        </div>
      )}

      {/* Vista DUEÑO (con Pro): invitar + equipo */}
      {isPremium ? (
        <>
          {/* Invitación */}
          <div className="space-y-2">
            {invite ? (
              <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 space-y-2">
                <p className="text-[9px] font-black uppercase tracking-widest text-primary">
                  {t('team.codeReady')}
                </p>
                <div className="flex items-center gap-2">
                  <p className="text-xl font-black tracking-[0.2em] text-foreground flex-1 text-center py-1">
                    {invite.code}
                  </p>
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-9 rounded-xl"
                    onClick={handleCopyCode}
                  >
                    {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  </Button>
                </div>
                <p className="text-[9px] font-bold text-muted-foreground text-center">
                  {t('team.codeHint')}
                </p>
              </div>
            ) : (
              <Button
                variant="outline"
                className="w-full btn-auto h-11 rounded-xl font-black uppercase tracking-widest text-[10px]"
                onClick={handleGenerateInvite}
                disabled={generating}
              >
                {generating ? (
                  <Loader2 className="size-4 mr-2 animate-spin" />
                ) : (
                  <UserPlus className="size-4 mr-2" />
                )}
                {t('team.invite')}
              </Button>
            )}
          </div>

          {/* Equipo del dueño */}
          <div className="space-y-1">
            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
              {t('team.caregivers')}
            </p>
            {members === null ? (
              <p className="text-[10px] font-bold text-muted-foreground/60">…</p>
            ) : members.filter((m) => m.status === 'ACTIVE').length === 0 ? (
              <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
                {t('team.noMembersDesc')}
              </p>
            ) : (
              members
                .filter((m) => m.status === 'ACTIVE')
                .map((m) => (
                  <div
                    key={m.id}
                    className="flex items-center gap-2 rounded-xl bg-muted/20 px-3 py-2"
                  >
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-black truncate">{m.username}</p>
                      {m.loftName && (
                        <p className="text-[9px] font-bold text-muted-foreground truncate">
                          {m.loftName}
                        </p>
                      )}
                    </div>
                    <Badge
                      variant="outline"
                      className="text-[8px] font-black uppercase px-1.5 h-4 border-emerald-500/40 text-emerald-500"
                    >
                      {t('team.active')}
                    </Badge>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-8 rounded-lg text-destructive hover:bg-destructive/10 text-[9px] font-black uppercase"
                      onClick={() => handleRevoke(m.id)}
                    >
                      {t('team.revoke')}
                    </Button>
                  </div>
                ))
            )}
          </div>
        </>
      ) : (
        /* Dueño sin Pro: puerta de la función (mismo patrón honesto del
            freemium del repo: explica qué desbloquea, no esconde datos) */
        <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 space-y-2">
          <div className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-primary shrink-0" />
            <p className="text-[10px] font-black leading-relaxed">{t('team.proRequired')}</p>
          </div>
          <Button
            size="sm"
            className="h-9 rounded-xl text-[10px] font-black uppercase tracking-widest w-full"
            onClick={() => navigate('licencia')}
          >
            {t('nav.licencia')} →
          </Button>
        </div>
      )}

      {/* Vista CUIDADOR: unirse + colaboraciones (siempre disponible:
          el cuidador no paga — el plan Pro lo pone el dueño que invita) */}
      <div className="space-y-2 pt-1 border-t border-border/30">
        <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground pt-2">
          {t('team.joinTitle')}
        </p>
        <p className="text-[10px] font-bold text-muted-foreground/70 leading-relaxed">
          {t('team.joinDesc')}
        </p>
        <div className="flex gap-2">
          <Input
            value={joinCode}
            onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            placeholder={t('team.joinCode')}
            maxLength={8}
            className="flex-1 h-11 rounded-xl glass-card border-none font-black tracking-[0.2em] uppercase"
          />
          <Button
            className="h-11 rounded-xl bg-violet-600 hover:bg-violet-700 text-white font-black uppercase tracking-widest text-[10px] px-4"
            onClick={handleJoin}
            disabled={joining || joinCode.trim().length < 8}
          >
            {joining ? <Loader2 className="size-4 animate-spin" /> : t('team.join')}
          </Button>
        </div>

        {/* Colaboraciones activas del cuidador */}
        {memberships.length > 0 && (
          <div className="space-y-1 pt-1">
            <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
              {t('team.caregiverOf')}
            </p>
            {memberships.map((m) => {
              const isActiveHere = activeLoft?.loftId === m.loftId;
              return (
                <div
                  key={m.loftId}
                  className="flex items-center gap-2 rounded-xl bg-muted/20 px-3 py-2"
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black truncate">{m.ownerUsername}</p>
                    {m.loftName && (
                      <p className="text-[9px] font-bold text-muted-foreground truncate">
                        {m.loftName}
                      </p>
                    )}
                  </div>
                  {isActiveHere ? (
                    <Badge
                      variant="outline"
                      className="text-[8px] font-black uppercase px-1.5 h-4 border-violet-500/40 text-violet-400"
                    >
                      {t('team.active')}
                    </Badge>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-8 rounded-lg text-[9px] font-black uppercase"
                      onClick={() => {
                        enterLoft({
                          loftId: m.loftId,
                          ownerUsername: m.ownerUsername,
                          loftName: m.loftName,
                        });
                        haptic.success();
                        toast.success(t('team.joinOk'));
                      }}
                    >
                      {t('team.join')}
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
