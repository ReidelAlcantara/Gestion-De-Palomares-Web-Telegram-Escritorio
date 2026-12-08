// ============================================
// PLANIFICADOR DE CRUCES - PalomaGest v4.28.0 (V5 Fase B, P1)
// ============================================
// Pantalla del módulo Reproducción: eliges un ejemplar ancla y la app
// evalúa TODAS las parejas posibles contra los elegibles del sexo
// opuesto, ordena por COI esperado de la descendencia (menor = menos
// consanguinidad) y explica CADA recomendación (criterio de salida de
// la Fase B: «planificador recomienda con explicación»).
//
// ONLINE por diseño (declara su necesidad de conexión): el cálculo
// corre en servidor contra el pedigrí completo; offline se avisa y
// se ofrecen los gestos normales del módulo. Principio §2.3 del plan
// V5: toda función de REGISTRO nueva pasa por sync/outbox o declara
// conexión — esta pantalla no registra nada (consulta pura).
//
// Umbral visual: chips verde/ámbar/rojo (abierto/línea/cerrado) —
// informativo, el criador decide (regla v4.4.0 intacta).
// ============================================
'use client';

import { useEffect, useMemo, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  Dna, FlaskConical, ChevronLeft, Loader2, Search, Info, RefreshCw,
} from 'lucide-react';
import { Input } from '@/components/ui/input';
import { useAppStore } from '@/store/app-store';
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { useI18n } from '@/lib/i18n-store';
import { getCachedRows } from '@/lib/sync/engine';

// --------------------------------------------
// Contratos de la API (genetics/plan) — tipado suelto del fetch
// --------------------------------------------
interface PlannerCandidateDto {
  id: string;
  name: string;
  sex: string;
  lineageName: string | null;
  eyeColor: string | null;
  featherPattern: string | null;
}

interface RecommendationDto {
  candidate: PlannerCandidateDto;
  expectedCoi: number;
  riskLevel: 'abierto' | 'linea' | 'cerrado';
  explanation: string;
  commonAncestors: { id: string; name: string; viaA: number; viaB: number }[];
  sameLineage: boolean;
}

interface PlanResponse {
  anchorId: string;
  anchor: PlannerCandidateDto;
  recommendations: RecommendationDto[];
}

interface AnchorOption {
  id: string;
  name: string;
  color: string;
  sex: string;
  role: string;
}

const RISK_STYLES: Record<RecommendationDto['riskLevel'], string> = {
  abierto: 'bg-green-500/10 text-green-500 border-green-500/20',
  linea: 'bg-amber-500/10 text-amber-500 border-amber-500/20',
  cerrado: 'bg-red-500/10 text-red-500 border-red-500/20',
};

/** Cargamos machos y hembras ACTIVOS como anclas posibles (espejo). */
async function loadAnchors(): Promise<AnchorOption[]> {
  const rows = await getCachedRows('pigeons');
  return rows
    .filter((p: any) => p.deletedAt == null && p.status === 'ACTIVE')
    .filter((p: any) => p.sex === 'MALE' || p.sex === 'FEMALE')
    .map((p: any) => ({
      id: p.id, name: p.name, color: p.color, sex: p.sex, role: p.role,
    }));
}

export function CrossPlannerScreen() {
  const navigate = useAppStore((s) => s.navigate);
  const setSelectedPigeonId = useAppStore((s) => s.setSelectedPigeonId);
  const { t } = useI18n();
  const [anchors, setAnchors] = useState<AnchorOption[]>([]);
  const [anchorId, setAnchorId] = useState<string>('');
  const [plan, setPlan] = useState<PlanResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  // anclas desde el espejo local (funciona sin red para ELEGIR)
  useEffect(() => {
    loadAnchors()
      .then((list) => {
        setAnchors(list.sort((a, b) => a.name.localeCompare(b.name, 'es')));
      })
      .catch(() => setAnchors([]));
  }, []);

  const runPlan = useCallback(async (id: string) => {
    if (!id) return;
    if (!isOnline()) {
      setError(t('genetics.plannerOffline'));
      setPlan(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/genetics/plan?anchor=${encodeURIComponent(id)}&limit=25`);
      if (res.ok) {
        setPlan(await res.json());
      } else {
        const body = await res.json().catch(() => null);
        setError(body?.error ?? t('genetics.plannerError'));
        setPlan(null);
      }
    } catch {
      setError(t('genetics.plannerError'));
      setPlan(null);
    } finally {
      setLoading(false);
    }
  }, [t]);

  const filtered = useMemo(() => {
    if (!plan) return [];
    const q = search.trim().toLowerCase();
    if (!q) return plan.recommendations;
    return plan.recommendations.filter((r) =>
      r.candidate.name.toLowerCase().includes(q)
    );
  }, [plan, search]);

  const anchorName = anchors.find((a) => a.id === anchorId)?.name;

  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="min-h-screen relative pb-32">
      <div className="absolute inset-0 aurora-bg opacity-40 pointer-events-none" />

      {/* Cabecera */}
      <div className="px-5 pt-8 pb-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => navigate('reproduccion')}
            className="size-10 rounded-2xl glass-card flex items-center justify-center"
          >
            <ChevronLeft className="size-5" />
          </button>
          <div className="space-y-0.5 min-w-0">
            <h1 className="text-xl font-black text-foreground tracking-tighter flex items-center gap-2 uppercase">
              {t('genetics.plannerTitle')} <Dna className="size-4 text-pink-500" />
            </h1>
            <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-[0.2em]">
              {t('genetics.plannerSubtitle')}
            </p>
          </div>
        </div>
      </div>

      {/* Selector de ancla */}
      <div className="px-5 space-y-3">
        <div className="glass-card p-4 rounded-2xl space-y-3">
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            {t('genetics.plannerAnchorLabel')}
          </p>
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
            <Input
              list="planner-anchors"
              value={anchors.find((a) => a.id === anchorId)?.name ?? ''}
              placeholder={t('genetics.plannerAnchorPlaceholder')}
              onChange={(e) => {
                const chosen = anchors.find(
                  (a) => a.name.toLowerCase() === e.target.value.trim().toLowerCase()
                );
                if (chosen && chosen.id !== anchorId) {
                  setAnchorId(chosen.id);
                  void runPlan(chosen.id);
                }
              }}
              className="pl-10 h-12 rounded-2xl glass-card border-none text-sm font-medium"
            />
            <datalist id="planner-anchors">
              {anchors.map((a) => (
                <option key={a.id} value={a.name} />
              ))}
            </datalist>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {anchors.slice(0, 8).map((a) => (
              <button
                key={a.id}
                onClick={() => {
                  setAnchorId(a.id);
                  void runPlan(a.id);
                }}
                className={`px-2.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider border transition-colors ${
                  anchorId === a.id
                    ? 'bg-pink-500/20 text-pink-500 border-pink-500/30'
                    : 'bg-white/5 text-muted-foreground border-white/10 hover:bg-white/10'
                }`}
              >
                {a.name}
              </button>
            ))}
          </div>
          <button
            onClick={() => anchorId && runPlan(anchorId)}
            disabled={!anchorId || loading}
            className="w-full h-12 rounded-2xl bg-gradient-to-br from-pink-600 to-rose-600 text-white shadow-lg shadow-pink-500/20 font-black uppercase tracking-widest text-[10px] flex items-center justify-center gap-2 disabled:opacity-40"
          >
            {loading ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <FlaskConical className="size-4" />
            )}
            {t('genetics.plannerRun')}
          </button>
        </div>

        {/* Aviso informativo (la app informa, el criador decide) */}
        <div className="glass-card p-3.5 rounded-2xl flex items-start gap-2.5">
          <Info className="size-4 text-muted-foreground shrink-0 mt-0.5" />
          <p className="text-[10px] leading-relaxed text-muted-foreground">
            {t('genetics.plannerDisclaimer')}
          </p>
        </div>

        {error && (
          <div className="glass-card p-4 rounded-2xl border border-red-500/20 bg-red-500/5">
            <p className="text-xs font-bold text-red-500">{error}</p>
          </div>
        )}

        {/* Resultados */}
        {loading && (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="glass-card h-32 rounded-2xl animate-pulse" />
            ))}
          </div>
        )}

        {!loading && plan && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                {t('genetics.plannerResultsFor')} {plan.anchor.name} ·{' '}
                {plan.recommendations.length}
              </p>
            </div>

            {/* filtro rápido por nombre */}
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t('genetics.plannerSearch')}
              className="h-11 rounded-2xl glass-card border-none text-sm"
            />

            {filtered.length === 0 ? (
              <div className="glass-card p-8 rounded-2xl text-center">
                <p className="text-xs font-bold text-muted-foreground">
                  {t('genetics.plannerEmpty')}
                </p>
              </div>
            ) : (
              filtered.map((r, i) => (
                <motion.div
                  key={r.candidate.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.03, 0.3) }}
                  className="glass-card p-4 rounded-2xl space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      onClick={() => {
                        setSelectedPigeonId(r.candidate.id);
                        navigate('mi-palomar-profile');
                      }}
                      className="text-left min-w-0"
                    >
                      <p className="text-sm font-black truncate">{r.candidate.name}</p>
                      <p className="text-[9px] font-bold uppercase text-muted-foreground truncate">
                        {r.candidate.lineageName
                          ? `linaje ${r.candidate.lineageName}`
                          : r.candidate.eyeColor || r.candidate.featherPattern || '—'}
                      </p>
                    </button>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span className={`px-2 py-0.5 rounded-lg border text-[9px] font-black uppercase tracking-wider ${RISK_STYLES[r.riskLevel]}`}>
                        COI {(r.expectedCoi * 100).toFixed(2)}%
                      </span>
                      {r.sameLineage && (
                        <span className="px-2 py-0.5 rounded-lg bg-pink-500/10 text-pink-500 border border-pink-500/20 text-[8px] font-black uppercase">
                          mismo linaje
                        </span>
                      )}
                    </div>
                  </div>
                  <p className="text-[10px] leading-relaxed text-foreground/80">
                    {r.explanation}
                  </p>
                </motion.div>
              ))
            )}
          </div>
        )}

        {/* Estado inicial (sin ancla) */}
        {!loading && !plan && !error && (
          <div className="glass-card p-8 rounded-2xl text-center space-y-3">
            <Dna className="size-10 mx-auto text-muted-foreground/30" />
            <p className="text-xs font-bold text-muted-foreground">
              {t('genetics.plannerIntro')}
            </p>
          </div>
        )}
      </div>
    </motion.div>
  );
}
