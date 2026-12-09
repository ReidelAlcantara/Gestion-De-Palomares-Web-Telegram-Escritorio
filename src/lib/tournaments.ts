// ============================================
// MOTOR PURO DE TORNEOS (V5 Fase E, P4-2/P4-4, plan V5 §6.4)
// ============================================
// El corazón matemático de la liga digital: la puntuación configurable
// por posición y la TABLA DE POSICIONES EN VIVO del torneo (agregación
// de los resultados de todas las jornadas cerradas). Es PURA (sin
// import de db ni de node:crypto — cliente-segura): la consumen las
// rutas del servidor (cálculo al cargar resultados) y la UI (tabla en
// vivo), una sola fuente de verdad de la fórmula — mismo contrato del
// motor de velocidad de Fase D y del withdrawal-core de Fase C.
//
// REGLAS DEL PLAN (§6.4):
//   - Puntuación configurable: [{ position, points }] con saneamiento
//     (máx 10 categorías de puntaje, 1-999 pts por categoría).
//   - Tabla en vivo: posiciones del torneo EN TIEMPO REAL con medallero
//     y detalle por jornada (P4-4).
//   - SOLO el rol organizador carga resultados (P4-3) — la validación
//     de rol vive en las rutas; aquí el motor asume resultados válidos.
// ============================================

/** Máximo de categorías de puntaje por torneo (sanidad del input). */
export const MAX_SCORING_CATEGORIES = 10;

/** Rango válido de puntos por categoría (1-999: entero legible). */
export const MIN_POINTS = 1;
export const MAX_POINTS = 999;

/** Categoría de puntaje del torneo: la posición N vale X puntos. */
export interface ScoringEntry {
  position: number;
  points: number;
}

/**
 * Sanea la puntuación configurada del torneo (input del organizador
 * o JSON persistido): entero por posición (1..∞), puntos 1-999, sin
 * duplicados de posición, ordenada por posición ascendente. Devuelve
 * null cuando el input es irrecuperable (la ruta responde 400).
 */
export function sanitizeScoring(input: unknown): ScoringEntry[] | null {
  if (Array.isArray(input)) {
    const entries: ScoringEntry[] = [];
    const seen = new Set<number>();
    for (const raw of input) {
      if (typeof raw !== 'object' || raw === null) return null;
      const position = Number((raw as Record<string, unknown>).position);
      const points = Number((raw as Record<string, unknown>).points);
      if (!Number.isInteger(position) || position < 1) return null;
      if (!Number.isInteger(points) || points < MIN_POINTS || points > MAX_POINTS) return null;
      if (seen.has(position)) return null; // posición duplicada: ambigüedad
      seen.add(position);
      entries.push({ position, points });
    }
    if (entries.length === 0 || entries.length > MAX_SCORING_CATEGORIES) return null;
    return entries.sort((a, b) => a.position - b.position);
  }
  // JSON persistido (string): parsear y repetir el saneamiento
  if (typeof input === 'string') {
    try {
      return sanitizeScoring(JSON.parse(input));
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Puntaje de una posición según el scoring del torneo: 0 si la posición
 * no está configurada (compitió pero fuera de las categorías premiadas)
 * o el torneo no sanea (fail-safe: nadie cobra puntos de un scoring roto).
 */
export function pointsForPosition(scoring: ScoringEntry[], position: number): number {
  const hit = scoring.find((e) => e.position === position);
  return hit ? hit.points : 0;
}

/** Resultado de una jornada (lo que produce la carga del organizador). */
export interface RoundResultInput {
  memberId: string;
  pigeonName: string;
  position: number;
}

/** Fila de la tabla del torneo: acumulado por miembro. */
export interface StandingRow {
  memberId: string;
  memberName: string;
  points: number;
  wins: number; // nº de veces 1º en las jornadas
  podiums: number; // nº de veces en las categorías premiadas (≥ pts)
  bestPosition: number | null; // mejor posición conseguida (para desempate)
}

/**
 * TABLA DE POSICIONES EN VIVO (P4-4): agrega los resultados de todas
 * las jornadas cerradas del torneo por miembro. Desempate del plan:
 *   1º más puntos;
 *   2º más victorias (medallero — el desempate clásico del deporte);
 *   3º mejor posición (más cerca del 1º alguna vez);
 *   4º alfabético (estable, sin azar).
 */
export function buildStandings(
  rounds: Array<{ results: RoundResultInput[] }>,
  scoring: ScoringEntry[],
  memberNames: Map<string, string>,
): StandingRow[] {
  const byMember = new Map<string, StandingRow>();
  for (const round of rounds) {
    for (const result of round.results) {
      const row =
        byMember.get(result.memberId) ??
        ({
          memberId: result.memberId,
          memberName: memberNames.get(result.memberId) ?? '—',
          points: 0,
          wins: 0,
          podiums: 0,
          bestPosition: null,
        } satisfies StandingRow);
      row.points += pointsForPosition(scoring, result.position);
      if (result.position === 1) row.wins += 1;
      if (pointsForPosition(scoring, result.position) > 0) row.podiums += 1;
      if (row.bestPosition === null || result.position < row.bestPosition) {
        row.bestPosition = result.position;
      }
      byMember.set(result.memberId, row);
    }
  }
  return [...byMember.values()].sort(
    (a, b) =>
      b.points - a.points ||
      b.wins - a.wins ||
      (a.bestPosition ?? Infinity) - (b.bestPosition ?? Infinity) ||
      a.memberName.localeCompare(b.memberName, 'es'),
  );
}

/**
 * Estado del torneo derivado de sus jornadas (la BD guarda SCHEDULED al
 * crear; el estado REAL deriva de las jornadas — «tabla en vivo»):
 *   - CANCELLED es manual (la marca del organizador manda);
 *   - COMPLETED cuando TODAS las jornadas están CLOSED y hay ≥1;
 *   - IN_PROGRESS cuando alguna jornada está CLOSED;
 *   - SCHEDULED en cualquier otro caso (sin jornadas o todas abiertas).
 */
export function deriveTournamentStatus(
  cancelled: boolean,
  rounds: Array<{ status: string }>,
): 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED' {
  if (cancelled) return 'CANCELLED';
  const closed = rounds.filter((r) => r.status === 'CLOSED').length;
  if (rounds.length > 0 && closed === rounds.length) return 'COMPLETED';
  if (closed > 0) return 'IN_PROGRESS';
  return 'SCHEDULED';
}
