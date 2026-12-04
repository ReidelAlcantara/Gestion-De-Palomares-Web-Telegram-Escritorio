// ============================================
// POLÍTICA DE EMPATES DE RANKINGS (v4.25.0)
// Auditoría 4.24.0, hallazgo N-08 (P2): las agrupaciones ordenaban
// SOLO por cantidad de capturas y asignaban el puesto por índice de
// lista — dos criadores (o dos palomos) empatados podían recibir
// puestos y premios distintos según el orden que devolviera la base
// de datos, sin regla definida. En premiaciones, un empate cambiaba
// quién recibía 200/120/80 puntos.
//
// REGLA DE NEGOCIO (única, aplicada IDÉNTICAMENTE a la vista pública
// de /api/rankings y a la premiación de /api/rankings/award):
//   1. Orden primario: número de capturas del período (desc).
//   2. Desempate determinista (SOLO para el orden de listado, nunca
//      para el puesto): primera captura del período más antigua
//      (quien alcanzó el conteo antes) y, a igualdad absoluta, userId
//      ascendente. Esto hace el listado estable entre consultas.
//   3. PUESTO compartido (competition ranking): rank = 1 + número de
//      participantes con capturas ESTRICTAMENTE mayores. Los empatados
//      comparten puesto Y premio; el siguiente valor distinto salta
//      (1, 1, 3 — como en atletismo).
//   4. PREMIO por puesto compartido: puesto 1 → 200, puesto 2 → 120,
//      puesto 3 → 80. Dos empatados en 1º reciben 200 cada uno y el
//      siguiente es 3º con 80.
// ============================================

/** Fila mínima que produce un groupBy de capturas por participante. */
export interface CapturesGroup {
  /** Identificador del participante (userId o capturerPigeonId). */
  key: string;
  captures: number;
  /** Fecha de la PRIMERA captura del participante en el período (desempate). */
  firstCaptureAt: Date | null;
}

/** Grupo con puesto ya asignado bajo la política de empates. */
export interface RankedGroup extends CapturesGroup {
  /** Puesto compartido (competition ranking: 1 + estrictamente mejores). */
  rank: number;
}

/**
 * Asigna puestos bajo la política de empates. El orden del array
 * devuelto es el orden de LISTADO determinista (capturas desc →
 * primera captura asc → key asc); los puestos se calculan por conteo
 * estricto, NO por índice, así dos empatados siempre comparten puesto.
 */
export function assignRanks(groups: CapturesGroup[]): RankedGroup[] {
  // Orden de listado determinista (regla 2): capturas desc, primera
  // captura asc (null al final por seguridad), key asc
  const ordered = [...groups].sort((a, b) => {
    if (b.captures !== a.captures) return b.captures - a.captures;
    const ta = a.firstCaptureAt ? a.firstCaptureAt.getTime() : Number.POSITIVE_INFINITY;
    const tb = b.firstCaptureAt ? b.firstCaptureAt.getTime() : Number.POSITIVE_INFINITY;
    if (ta !== tb) return ta - tb;
    return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  });

  // Puesto compartido (regla 3): 1 + cantidad de participantes con
  // capturas estrictamente mayores — independiente del orden de lista
  return ordered.map((g) => ({
    ...g,
    rank: 1 + groups.filter((o) => o.captures > g.captures).length,
  }));
}

/** Puntos del premio por puesto compartido (regla 4). 0 = fuera de podio. */
export function awardPointsForRank(rank: number): number {
  if (rank === 1) return 200;
  if (rank === 2) return 120;
  if (rank === 3) return 80;
  return 0;
}
