// ============================================
// SUBASTAS — MOTOR PURO (V5 Fase F, P6-2, plan V5 §6.6)
// ============================================
// Reglas del plan §6.6 (P6-2): «Publicación con precio inicial y
// cierre; pujas con extensión anti-sniping de 2 minutos y ganador
// notificado por bot». Este archivo es el MOTOR PURO compartido
// cliente-servidor (mismo patrón de tournaments.ts / speed.ts):
// validación de pujas, incremento mínimo, anti-sniping, cierre con
// ganador determinista y resumen de reputación. NO toca `db` — las
// rutas y el tick del servidor lo componen con la capa de datos
// (src/lib/auctions-db.ts). Así el mismo contrato es testeable sin
// BD y las decisiones se toman UNA sola vez.
// ============================================

/** Ventana anti-sniping del plan (P6-2): puja en los últimos 2 min extiende el cierre 2 min más. */
export const SNIPE_WINDOW_MS = 2 * 60 * 1000;

/** Piso del incremento mínimo de puja (1 unidad de la moneda). */
export const MIN_INCREMENT_FLOOR = 1;

/** Techo sanitario del monto (la misma escala Decimal(10,2) del mercado). */
export const MAX_AUCTION_AMOUNT = 99_999.99;

/** Duración mínima de la subasta: 1 hora (evita cerrar antes de que nadie la vea). */
export const MIN_DURATION_MS = 60 * 60 * 1000;

/** Duración máxima de la subasta: 30 días (temporales, no vitrinas eternas). */
export const MAX_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

/** Techo de ejemplares destacados del perfil público (P6-1). */
export const MAX_FEATURED_PIGEONS = 6;

/**
 * Incremento mínimo sobre la puja vigente: 5% del precio inicial con
 * piso de 1 unidad (una puja a 20.00 con inicial 100.00 exige ≥ 105).
 * Derivado del PRECIO INICIAL (estable durante toda la subasta) para
 * que el incremento no crezca con cada puja y las subas sigan sendo
 * accionables para el nicho amateur.
 */
export function minIncrementFor(startPrice: number): number {
  return Math.max(MIN_INCREMENT_FLOOR, Math.ceil(startPrice * 0.05));
}

/** Recorta un monto a la escala de centavos de Decimal(10,2). */
export function roundToCents(amount: number): number {
  return Math.round(amount * 100) / 100;
}

/** Input de la validación de una puja nueva. */
export interface BidValidationInput {
  auction: {
    sellerId: string;
    startPrice: number;
    closesAt: Date;
    status: string;
  };
  bidderId: string;
  amount: number;
  /** Puja más alta vigente (null si aún no hay pujas). */
  highestBid: { amount: number; bidderId: string } | null;
  now: Date;
}

/** Resultado de la validación: ok o el motivo normalizado para la API. */
export type BidValidation =
  | { ok: true; minAmount: number }
  | {
      ok: false;
      code:
        | 'AUCTION_NOT_OPEN'
        | 'AUCTION_CLOSED'
        | 'SELF_BID'
        | 'AMOUNT_INVALID'
        | 'AMOUNT_TOO_LOW';
      message: string;
    };

/**
 * Contrato de una puja válida (misma regla que la UI muestra al
 * usuario: «puja mínima X»):
 *   1. La subasta está ABIERTA y el cierre aún no venció.
 *   2. El pujador NO es el vendedor (subastar lo propio no es pujar).
 *   3. El monto supera la referencia por el incremento mínimo
 *      (inicial + incremento sin pujas; máxima + incremento con pujas).
 */
export function validateNewBid(input: BidValidationInput): BidValidation {
  const { auction, bidderId, amount, highestBid, now } = input;

  if (auction.status !== 'OPEN') {
    return {
      ok: false,
      code: 'AUCTION_NOT_OPEN',
      message: 'La subasta no está abierta a pujas',
    };
  }
  if (now.getTime() >= auction.closesAt.getTime()) {
    return {
      ok: false,
      code: 'AUCTION_CLOSED',
      message: 'La subasta ya venció su cierre',
    };
  }
  if (bidderId === auction.sellerId) {
    return {
      ok: false,
      code: 'SELF_BID',
      message: 'El vendedor no puede pujar en su propia subasta',
    };
  }
  if (!Number.isFinite(amount) || amount <= 0 || amount > MAX_AUCTION_AMOUNT) {
    return {
      ok: false,
      code: 'AMOUNT_INVALID',
      message: `El monto de la puja debe ser un número entre 0.01 y ${MAX_AUCTION_AMOUNT}`,
    };
  }

  const increment = minIncrementFor(auction.startPrice);
  const reference = highestBid ? highestBid.amount : auction.startPrice;
  const minAmount = roundToCents(reference + increment);
  if (roundToCents(amount) < minAmount) {
    return {
      ok: false,
      code: 'AMOUNT_TOO_LOW',
      message:
        `Puja insuficiente: el mínimo es ${minAmount.toFixed(2)} ` +
        `(${reference.toFixed(2)} + incremento de ${increment.toFixed(2)})`,
    };
  }
  return { ok: true, minAmount };
}

/**
 * ¿Esta puja activa la extensión anti-sniping? (P6-2: 2 minutos.)
 * Sí cuando quedan ≤ 2 min para el cierre: el nuevo cierre pasa a
 * «ahora + 2 min» (solo se EXTIENDE, jamás se adelanta — una puja a
 * 3 min del cierre no toca el cierre existente).
 */
export function snipeExtendsClosesAt(
  auction: { closesAt: Date },
  now: Date
): boolean {
  const remaining = auction.closesAt.getTime() - now.getTime();
  return remaining > 0 && remaining <= SNIPE_WINDOW_MS;
}

/**
 * Nuevo cierre tras una puja anti-snipe: «ahora + 2 min» o el cierre
 * vigente si ya era más lejano (no-decremento).
 */
export function extendedClosesAt(
  auction: { closesAt: Date },
  now: Date
): Date {
  const candidate = new Date(now.getTime() + SNIPE_WINDOW_MS);
  return candidate.getTime() > auction.closesAt.getTime()
    ? candidate
    : auction.closesAt;
}

/** Input de la validación de creación de subasta. */
export interface AuctionCreationInput {
  title: string;
  description?: string | null;
  startPrice: number;
  closesAt: Date;
  now: Date;
}

/** Errores de creación (400) — mensajes en español (D1). */
export function validateAuctionCreation(
  input: AuctionCreationInput
): { ok: true } | { ok: false; message: string } {
  const title = input.title.trim();
  if (!title || title.length < 3 || title.length > 80) {
    return { ok: false, message: 'El título de la subasta es obligatorio (3-80 caracteres)' };
  }
  if (input.description && input.description.length > 500) {
    return { ok: false, message: 'La descripción no puede superar 500 caracteres' };
  }
  if (
    !Number.isFinite(input.startPrice) ||
    input.startPrice < 0.01 ||
    input.startPrice > MAX_AUCTION_AMOUNT
  ) {
    return {
      ok: false,
      message: `El precio inicial debe estar entre 0.01 y ${MAX_AUCTION_AMOUNT}`,
    };
  }
  const duration = input.closesAt.getTime() - input.now.getTime();
  if (duration < MIN_DURATION_MS) {
    return { ok: false, message: 'El cierre debe ser al menos 1 hora después de publicar' };
  }
  if (duration > MAX_DURATION_MS) {
    return { ok: false, message: 'El cierre no puede superar 30 días' };
  }
  return { ok: true };
}

/** Puja simplificada para el cálculo del ganador. */
export interface BidLike {
  id: string;
  bidderId: string;
  amount: number;
  createdAt: Date;
}

/**
 * Puja ganadora de una subasta cerrada: la de MAYOR monto; empate por
 * monto → la más ANTIGUA (determinista y auditable: quien empató
 * primero mantiene su lugar). Null si la subasta cerró sin pujas.
 */
export function winningBidOf(bids: BidLike[]): BidLike | null {
  if (bids.length === 0) return null;
  // Reduce explícito (sin sort mutante): máximo por (monto, -createdAt).
  return bids.reduce((best, bid) => {
    if (bid.amount > best.amount) return bid;
    if (bid.amount === best.amount && bid.createdAt < best.createdAt) return bid;
    return best;
  });
}

/** Estado EFECTIVO de una subasta para lecturas (sin tocar la BD): OPEN vencida se ve CLOSED. */
export function effectiveAuctionStatus(
  auction: { status: string; closesAt: Date },
  now: Date
): string {
  if (auction.status === 'OPEN' && now.getTime() >= auction.closesAt.getTime()) {
    return 'CLOSED';
  }
  return auction.status;
}

/** Resumen de reputación (P6-3) calculado de las valoraciones de un usuario. */
export interface ReputationSummary {
  seller: { avg: number; count: number };
  buyer: { avg: number; count: number };
  /** Subastas ganadas y NO pagadas (regla del plan §6.6: afecta reputación). */
  unpaidAuctions: number;
}

/** Valoración simplificada para el cálculo del resumen. */
export interface RatingLike {
  role: 'SELLER' | 'BUYER';
  score: number;
}

/**
 * Promedio por papel (vendedor/comprador) a partir de las valoraciones
 * recibidas. `unpaidAuctions` lo aporta la capa de datos (conteo de
 * subastas con unpaidMarkedAt ≠ null ganadas por el usuario) — aquí
 * solo se acopla al contrato de salida.
 */
export function summarizeReputation(
  ratings: RatingLike[],
  unpaidAuctions: number
): ReputationSummary {
  const seller = ratings.filter((r) => r.role === 'SELLER');
  const buyer = ratings.filter((r) => r.role === 'BUYER');
  const avg = (list: RatingLike[]) =>
    list.length === 0
      ? 0
      : roundToCents(list.reduce((s, r) => s + r.score, 0) / list.length);
  return {
    seller: { avg: avg(seller), count: seller.length },
    buyer: { avg: avg(buyer), count: buyer.length },
    unpaidAuctions,
  };
}
