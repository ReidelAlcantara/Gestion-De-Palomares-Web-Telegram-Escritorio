// ============================================
// API E INTEGRACIONES — SECCIÓN DE CONFIGURACIÓN (V5 Fase H, P7-1)
// ============================================
// Tarjeta de «API e integraciones» en Configuración → Sistema:
// gestión de los tokens de la API v1 (docs/API-V1.md).
//   - Crea un token (Pro): el token completo se muestra UNA sola vez
//     en el diálogo con botón de copiar — después solo queda el
//     prefijo (la BD guarda el SHA-256, nunca el valor).
//   - Lista con uso real (nº de peticiones y última vez usado — la
//     medición es de la autenticación, SIN registrar endpoints).
//   - Revocación inmediata con confirmación (fail-closed por fila).
// ============================================
'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Plus, Copy, Check, Ban, Loader2, ShieldAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { haptic } from '@/lib/haptics';
import { apiFetch } from '@/lib/api';
import { useAppStore } from '@/store/app-store';
import { useI18n } from '@/lib/i18n-store';

interface TokenRow {
  id: string;
  name: string;
  prefix: string;
  usageCount: number;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

interface CreatedToken {
  id: string;
  name: string;
  prefix: string;
  token: string; // EL token completo — visible solo aquí y ahora
  createdAt: string;
}

export function ApiTokensSection() {
  const { t } = useI18n();
  const isPremium = useAppStore((s) => s.isPremium);
  const navigate = useAppStore((s) => s.navigate);

  const [tokens, setTokens] = useState<TokenRow[] | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [copied, setCopied] = useState(false);
  // Recarga tras revocar/crear (patrón reloadKey de LoftTeamSection)
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    async function loadTokens() {
      try {
        const res = await apiFetch('/api/tokens');
        if (cancelled) return;
        if (res.ok) {
          const data = await res.json();
          setTokens(data.tokens ?? []);
        } else {
          // Sin Pro la ruta responde 402: la lista queda vacía y la
          // puerta de abajo toma el relieve (misma degrade de equipo)
          setTokens([]);
        }
      } catch {
        if (!cancelled) setTokens([]);
      }
    }
    loadTokens();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const handleCreate = async () => {
    if (!name.trim()) return;
    setCreating(true);
    haptic.light();
    try {
      const res = await apiFetch('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast.error(data.error ?? t('tokens.proGate'));
        return;
      }
      // El token completo se muestra AQUÍ una única vez (patrón de
      // secreto de un solo vistazo); la lista solo verá el prefijo.
      setCreated(data);
      setName('');
      setCopied(false);
      setReloadKey((k) => k + 1);
      haptic.success();
    } catch {
      toast.error('Sin conexión: crear un token necesita red');
    } finally {
      setCreating(false);
    }
  };

  const handleCopy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.token);
      setCopied(true);
      haptic.light();
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('No pude copiar — selecciónalo a mano');
    }
  };

  const handleRevoke = async (row: TokenRow) => {
    if (!window.confirm(t('tokens.revokeConfirm', { name: row.name }))) return;
    haptic.light();
    try {
      const res = await apiFetch(`/api/tokens/${row.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error ?? 'No pude revocar el token');
        return;
      }
      toast.success(t('tokens.revokedToast'));
      setReloadKey((k) => k + 1);
    } catch {
      toast.error('Sin conexión: revocar necesita red');
    }
  };

  const fmtDate = (iso: string | null): string => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
    } catch {
      return '—';
    }
  };

  return (
    <div className="glass-card p-5 sm:p-6 rounded-3xl space-y-4">
      {/* Encabezado */}
      <div className="flex items-center gap-3">
        <div className="size-10 rounded-xl bg-cyan-500/10 text-cyan-500 flex items-center justify-center">
          <KeyRound className="size-5" />
        </div>
        <div className="flex-1">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em]">{t('tokens.title')}</h3>
          <p className="text-[9px] font-bold text-muted-foreground opacity-70">
            {t('tokens.subtitle')}
          </p>
        </div>
      </div>

      {/* Puerta Pro: la API v1 es del plan Pro (misma puerta del equipo) */}
      {!isPremium ? (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2">
          <p className="text-xs font-black text-amber-400 flex items-center gap-2">
            <ShieldAlert className="size-4" /> {t('tokens.proGate')}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-9 rounded-xl text-[10px] font-black uppercase tracking-widest w-full"
            onClick={() => navigate('licencia')}
          >
            Ver plan Pro
          </Button>
        </div>
      ) : (
        <>
          {/* Crear */}
          <div className="space-y-2">
            <div className="flex gap-2">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t('tokens.namePlaceholder')}
                maxLength={60}
                className="h-10 rounded-xl text-xs"
                aria-label={t('tokens.name')}
              />
              <Button
                size="sm"
                className="h-10 rounded-xl px-4 shrink-0"
                disabled={creating || !name.trim()}
                onClick={handleCreate}
              >
                {creating ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                <span className="hidden sm:inline ml-1">{t('tokens.create')}</span>
              </Button>
            </div>
            <p className="text-[9px] font-bold text-muted-foreground opacity-70">
              {t('tokens.docsHint')}
            </p>
          </div>

          {/* Token recién creado: mostrado UNA vez con copia */}
          {created && (
            <div className="rounded-2xl border border-primary/30 bg-primary/5 p-4 space-y-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-primary">
                {t('tokens.createdTitle')}
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 truncate text-[11px] font-mono bg-muted/40 rounded-xl px-3 py-2 border border-border/10">
                  {created.token}
                </code>
                <Button size="sm" variant="outline" className="h-9 rounded-xl shrink-0" onClick={handleCopy}>
                  {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                  <span className="ml-1 text-[10px]">{copied ? t('tokens.copied') : t('tokens.copy')}</span>
                </Button>
              </div>
              <p className="text-[9px] font-bold text-muted-foreground">{t('tokens.createdDesc')}</p>
            </div>
          )}

          {/* Lista */}
          {tokens === null ? (
            <div className="space-y-2">
              <div className="h-12 rounded-xl bg-muted/20 animate-pulse" />
              <div className="h-12 rounded-xl bg-muted/20 animate-pulse" />
            </div>
          ) : tokens.length === 0 ? (
            <p className="text-[10px] font-bold text-muted-foreground py-2">{t('tokens.empty')}</p>
          ) : (
            <ul className="space-y-2">
              {tokens.map((row) => {
                const revoked = row.revokedAt !== null;
                return (
                  <li
                    key={row.id}
                    className={`rounded-2xl border p-3 space-y-2 ${
                      revoked ? 'border-border/10 bg-muted/10 opacity-60' : 'border-border/10 bg-muted/5'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-bold truncate">{row.name}</p>
                        <p className="text-[10px] font-mono text-muted-foreground truncate">{row.prefix}</p>
                      </div>
                      {revoked ? (
                        <Badge variant="outline" className="text-[9px] shrink-0">
                          {t('tokens.revoked')}
                        </Badge>
                      ) : (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-8 rounded-lg text-destructive shrink-0"
                          onClick={() => handleRevoke(row)}
                        >
                          <Ban className="size-3.5" />
                        </Button>
                      )}
                    </div>
                    {!revoked && (
                      <p className="text-[9px] font-bold text-muted-foreground">
                        {row.usageCount === 0
                          ? t('tokens.neverUsed')
                          : t('tokens.use', { n: String(row.usageCount) })}
                        {row.lastUsedAt ? ` · ${fmtDate(row.lastUsedAt)}` : ''}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
