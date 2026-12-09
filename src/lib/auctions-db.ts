// ============================================
// SUBASTAS — CAPA DE DATOS DEL SERVIDOR (V5 Fase F, P6-2/P6-3)
// ============================================
// El tick de cierre (closeDueAuctions) cierra las subastas OPEN
// vencidas, fija la puja ganadora (motor puro) y materializa el
// aviso AUCTION_WON al ganador — MISMO pipeline del bot que el
// calendario sanitario de la Fase C (Notification + tick idempotente
// por relatedId). El resumen de reputación (P6-3) también vive aquí
// (groupBy de valoraciones + constancias de subasta no pagada).
// El motor puro (validaciones/anti-snipe/ganador) está en
// src/lib/auctions.ts — nada de lógica de decisión se duplica.
// ============================================
import { db } from '@/lib/db';
import { winningBidOf, summarizeReputation, type ReputationSummary, type BidLike } from '@/lib/auctions';

/** Resultado del tick de cierre (para el mensaje del endpoint). */
export interface CloseDueResult {
  scanned: number;
  closed: number;
  winnersNotified: number;
  errors: number;
}

/**
 * Cierra las subastas OPEN cuyo cierre venció (P6-2): por cada una,
 *   1. Busca su puja ganadora (mayor monto; empate → la más antigua —
 *      motor puro winningBidOf).
 *   2. UPDATE condicionado por status OPEN (cierre con candado: dos
 *      ticks solapados no duplican el cierre).
 *   3. Materializa la Notification AUCTION_WON al ganador con dedupe
 *      por relatedId `auction:{id}:won` (mismo patrón del tick de la
 *      Fase C) + sello notifiedAt como segundo guard.
 * Un error por subasta NO aborta las demás (robustez del pipeline).
 * Idempotente: replays con subastas ya cerradas no hacen nada.
 */
export async function closeDueAuctions(now: Date = new Date()): Promise<CloseDueResult> {
  const due = await db.auction.findMany({
    where: { status: 'OPEN', closesAt: { lt: now } },
    select: { id: true },
  });

  let closed = 0;
  let winnersNotified = 0;
  let errors = 0;

  for (const { id } of due) {
    try {
      const bids = await db.bid.findMany({
        where: { auctionId: id },
        select: { id: true, bidderId: true, amount: true, createdAt: true },
        orderBy: { createdAt: 'asc' },
      });
      const winner = winningBidOf(bids as unknown as BidLike[]);

      // Cierre con candado (solo si sigue OPEN): fija ganador o deja
      // CLOSED vacía (constancia de cierre sin pujas).
      const updated = await db.auction.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status: 'CLOSED',
          winnerId: winner?.bidderId ?? null,
          winningBidId: winner?.id ?? null,
        },
      });
      if (updated.count === 0) continue; // Otro tick cerró entre medias.
      closed++;

      // Aviso al ganador por bot (P6-2: «ganador notificado por bot»).
      if (winner) {
        const relatedId = `auction:${id}:won`;
        const existing = await db.notification.findFirst({
          where: { relatedId },
          select: { id: true },
        });
        if (!existing) {
          const auction = await db.auction.findUnique({
            where: { id },
            select: { title: true, winningBidId: true, winningBid: { select: { amount: true } } },
          });
          await db.notification.create({
            data: {
              userId: winner.bidderId,
              type: 'AUCTION_WON',
              title: `🏆 Subasta ganada: ${auction?.title ?? 'subasta'}`,
              body:
                '¡Ganaste la subasta! Coordiná el pago con el vendedor para ' +
                'recibir tu ejemplar y dejar la valoración tras confirmarlo.',
              actionUrl: null,
              relatedId,
              scheduledAt: now,
              status: 'PENDING',
            },
          });
          await db.auction.update({
            where: { id },
            data: { notifiedAt: now },
          });
          winnersNotified++;
        }
      }
    } catch (err) {
      // Una subasta con datos corruptos no aborta el cierre de las
      // demás (misma robustez documentada del tick sanitario).
      console.error(`[auctions] fallo cerrando la subasta ${id}:`, err);
      errors++;
    }
  }

  return { scanned: due.length, closed, winnersNotified, errors };
}

/**
 * Resumen público de reputación (P6-3) de un usuario: promedios por
 * papel + subastas ganadas sin pagar (regla del plan §6.6: «subasta
 * ganada pero no pagada deja constancia y afecta reputación»).
 */
export async function getReputation(userId: string): Promise<ReputationSummary> {
  const ratings = await db.rating.findMany({
    where: { ratedUserId: userId },
    select: { role: true, score: true },
  });
  const unpaid = await db.auction.count({
    where: { winnerId: userId, unpaidMarkedAt: { not: null } },
  });
  return summarizeReputation(
    ratings.map((r) => ({ role: r.role as 'SELLER' | 'BUYER', score: r.score })),
    unpaid
  );
}

/**
 * Resúmenes de reputación EN LOTE (para pintar la reputación del
 * vendedor «en el anuncio» del mercado P6-3 sin N+1): una consulta de
 * valoraciones + una de constancias por el conjunto de vendedores.
 */
export async function getReputationBatch(
  userIds: string[]
): Promise<Record<string, ReputationSummary>> {
  const unique = [...new Set(userIds)];
  const result: Record<string, ReputationSummary> = {};
  if (unique.length === 0) return result;

  const [ratings, unpaidCounts] = await Promise.all([
    db.rating.findMany({
      where: { ratedUserId: { in: unique } },
      select: { ratedUserId: true, role: true, score: true },
    }),
    db.auction.groupBy({
      by: ['winnerId'],
      where: { winnerId: { in: unique }, unpaidMarkedAt: { not: null } },
      _count: { _all: true },
    }),
  ]);
  const unpaidByUser = new Map(
    unpaidCounts.map((row) => [row.winnerId, row._count._all])
  );

  for (const userId of unique) {
    const own = ratings.filter((r) => r.ratedUserId === userId);
    result[userId] = summarizeReputation(
      own.map((r) => ({ role: r.role as 'SELLER' | 'BUYER', score: r.score })),
      unpaidByUser.get(userId) ?? 0
    );
  }
  return result;
}
