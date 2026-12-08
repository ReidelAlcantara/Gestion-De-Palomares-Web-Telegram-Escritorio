// ============================================
// PLANIFICADOR DE CRUCES (V5 Fase B, plan V5 P1 — «planificador
// recomienda con explicación», criterio de salida de la fase)
// ============================================
// Dado un ejemplar ancla, evalúa TODAS las parejas posibles contra
// los candidatos elegibles del sexo opuesto y las ORDENA por:
//   1. COI esperado de la descendencia (ascendente — menos
//      consanguinidad primero, salvo que el criador busque línea:
//      el umbral es informativo, la app NO decide por él)
//   2. valor de linaje: se prefieren parejas de linajes DISTINTOS
//      con fenotipo complementario registrado.
//
// EXPLICACIÓN (requisito del plan): cada recomendación explica por
// qué — qué ancestros comparten, cuánto COI esperado tendría la
// camada y qué aviso tiene el criador. Sin caja negra.
//
// UMBRALES DE COI (referencia colombófila/zoométrica estándar):
//   < 0.0625 (6.25 %)   — «abierto»: sin consanguinidad práctica
//   0.0625 – 0.125      — «línea»: consanguinidad moderada, típica
//                          del line-breeding controlado (½ primos)
//   > 0.125              — «cerrado»: alerta; requiere criterio del
//                          criador (depresión endogámica probable)
// La app NO bloquea cruces por COI (regla v4.4.0: informa, el
// criador decide) — los umbrales son etiquetas de orientación.
// ============================================
import { computePairCoi, type PedigreeMember } from '@/lib/genetics';

export interface PlannerCandidate {
  id: string;
  name: string;
  sex: string;
  lineageName?: string | null;
  eyeColor?: string | null;
  featherPattern?: string | null;
}

export interface PlannerRecommendation {
  candidate: PlannerCandidate;
  /** COI esperado de la descendencia (0–1). */
  expectedCoi: number;
  /** Etiqueta de orientación: 'abierto' | 'linea' | 'cerrado'. */
  riskLevel: 'abierto' | 'linea' | 'cerrado';
  /** Explicación legible en español (requisito del plan V5). */
  explanation: string;
  /** Ancestros comunes de la pareja (vacío si no hay parentesco). */
  commonAncestors: { id: string; name: string; viaA: number; viaB: number }[];
  /** El candidato comparte linaje con el ancla (mismo lineageName). */
  sameLineage: boolean;
}

export interface PlannerResult {
  anchorId: string;
  recommendations: PlannerRecommendation[];
  /** True si algún resultado se sirvió de la cache (respuesta rápida). */
  partial?: boolean;
}

/** Umbral «línea» (COI ≥ 6.25 % etiqueta como line-breeding). */
export const COI_LINE_THRESHOLD = 0.0625;
/** Umbral «cerrado» (COI ≥ 12.5 % alerta al criador). */
export const COI_CLOSED_THRESHOLD = 0.125;

export function riskLevelFor(coi: number): 'abierto' | 'linea' | 'cerrado' {
  if (coi >= COI_CLOSED_THRESHOLD) return 'cerrado';
  if (coi >= COI_LINE_THRESHOLD) return 'linea';
  return 'abierto';
}

/** Texto de orientación por nivel (el criador decide, la app informa). */
const RISK_LABELS: Record<'abierto' | 'linea' | 'cerrado', string> = {
  abierto: 'cruce abierto: sin consanguinidad práctica',
  linea: 'consanguinidad moderada (línea de cría)',
  cerrado: 'consanguinidad ALTA — requiere tu criterio de criador',
};

/**
 * Evalúa el ancla contra todos los candidatos (ya elegibles por sexo
 * y estado — la ruta filtra en la BD; aquí es matemática pura).
 * El mapa byId contiene el pedigrí conjunto (ancla + candidatos).
 */
export function planCrossings(
  anchor: PlannerCandidate,
  candidates: PlannerCandidate[],
  byId: ReadonlyMap<string, PedigreeMember>,
  maxDepth = 5
): PlannerResult {
  const recommendations: PlannerRecommendation[] = candidates.map((cand) => {
    const pair = computePairCoi(anchor.id, cand.id, byId, maxDepth);
    const risk = riskLevelFor(pair.expectedCoi);
    const sameLineage =
      Boolean(anchor.lineageName && anchor.lineageName === cand.lineageName);

    // EXPLICACIÓN (criterio de salida de la Fase B): por qué este COI y
    // qué significa — nunca solo un número suelto en la UI. Empieza por
    // la pareja evaluada para leerse completa fuera de contexto.
    let explanation: string;
    if (pair.commonAncestors.length === 0 && pair.expectedCoi === 0) {
      explanation =
        `${anchor.name} × ${cand.name}: no comparten ancestros conocidos en ${maxDepth} generaciones — la camada nacería sin consanguinidad registrada. ${RISK_LABELS.abierto}.`;
    } else {
      const ancestorsText = pair.commonAncestors
        .slice(0, 3) // el criador lee 3; el detalle completo va en el detalle del cruce
        .map((a) => `${a.name} (generación ${a.viaA} por un lado, ${a.viaB} por el otro)`)
        .join('; ');
      explanation =
        `${anchor.name} × ${cand.name}: comparten ${pair.commonAncestors.length === 1 ? 'un ancestro' : `${pair.commonAncestors.length} ancestros`} — ${ancestorsText}. ` +
        `La camada esperada tendría COI ${(pair.expectedCoi * 100).toFixed(2)} % (${RISK_LABELS[risk]}).`;
    }
    if (sameLineage) {
      explanation += ` Ambos son del linaje «${anchor.lineageName}»: consolida la línea, pero vigila el COI acumulado.`;
    }

    return {
      candidate: cand,
      expectedCoi: pair.expectedCoi,
      riskLevel: risk,
      explanation,
      commonAncestors: pair.commonAncestors,
      sameLineage,
    };
  });

  // ORDEN del planificador: COI ascendente (menos consanguinidad
  // primero). Empate → mismo-linaje al final (diversidad primero).
  recommendations.sort((a, b) => {
    if (a.expectedCoi !== b.expectedCoi) return a.expectedCoi - b.expectedCoi;
    if (a.sameLineage !== b.sameLineage) return a.sameLineage ? 1 : -1;
    return a.candidate.name.localeCompare(b.candidate.name, 'es');
  });

  return { anchorId: anchor.id, recommendations };
}
