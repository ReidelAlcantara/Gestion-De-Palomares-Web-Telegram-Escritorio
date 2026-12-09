// ============================================
// REPUTACIÓN — VALIDACIÓN PURA (V5 Fase F, P6-3, plan V5 §6.6)
// ============================================
// Valoraciones de comprador y vendedor SOLO tras venta verificada
// (la subasta llegó a SETTLED). Este módulo resuelve el papel del
// calificado y valida la entrada; el resumen público vive en
// auctions.ts (summarizeReputation) para tener el contrato de
// reputación completo junto al motor de subastas. Nada aquí toca BD.
// ============================================

/** Puntaje mínimo/máximo de una valoración (estrellas 1-5). */
export const RATING_MIN = 1;
export const RATING_MAX = 5;

/** Tope del comentario público de la valoración. */
export const RATING_COMMENT_MAX = 280;

/** Entrada de una valoración nueva (body de POST /api/ratings). */
export interface RatingInput {
  auctionId: string;
  score: number;
  comment?: string | null;
}

/** Validación de la valoración (mensajes en español, D1). */
export function validateRatingInput(
  input: RatingInput
): { ok: true; comment: string | null } | { ok: false; message: string } {
  if (!input.auctionId || typeof input.auctionId !== 'string') {
    return { ok: false, message: 'La valoración requiere la subasta verificada' };
  }
  if (
    !Number.isInteger(input.score) ||
    input.score < RATING_MIN ||
    input.score > RATING_MAX
  ) {
    return {
      ok: false,
      message: `La puntuación debe ser un entero entre ${RATING_MIN} y ${RATING_MAX}`,
    };
  }
  const comment = (input.comment ?? '').trim();
  if (comment.length > RATING_COMMENT_MAX) {
    return {
      ok: false,
      message: `El comentario no puede superar ${RATING_COMMENT_MAX} caracteres`,
    };
  }
  return { ok: true, comment: comment || null };
}

/**
 * Papel del usuario CALIFICADO en la subasta: el ganador califica al
 * vendedor (SELLER); el vendedor califica al ganador (BUYER). Si el
 * calificador no participa de la subasta, null — la ruta rechaza.
 * (El vendedor aquí es quien publicó; el ganador quien ganó el cierre.)
 */
export function ratingRoleFor(params: {
  raterId: string;
  sellerId: string;
  winnerId: string | null;
}): 'SELLER' | 'BUYER' | null {
  if (params.winnerId === null) return null;
  if (params.raterId === params.winnerId) return 'SELLER';
  if (params.raterId === params.sellerId) return 'BUYER';
  return null;
}
