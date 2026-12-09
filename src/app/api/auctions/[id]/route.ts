// ============================================
// API: /api/auctions/[id] — Detalle de la subasta (P6-2)
// ============================================
// GET - Subasta + historial completo de pujas (autores anonimizados
//       como «Usuario …» para privacidad) + reputación del vendedor
//       y del ganador (P6-3) + estado efectivo (OPEN vencida → CLOSED
//       sin esperar al cron) + mis datos como visitante (mi puja y
//       si puedo valorar tras SETTLED).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { effectiveAuctionStatus, minIncrementFor } from '@/lib/auctions';
import { getReputationBatch } from '@/lib/auctions-db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;

    const auction = await db.auction.findUnique({
      where: { id },
      include: {
        seller: { select: { id: true, username: true, loftName: true, loftPhoto: true } },
        winner: { select: { id: true, username: true, loftName: true } },
        pigeon: { select: { id: true, name: true, ringNumber: true, color: true, breed: true, photo: true, shareToken: true } },
        bids: {
          orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }],
          include: { bidder: { select: { username: true } } },
        },
      },
    });
    if (!auction) {
      return NextResponse.json({ error: 'Subasta no encontrada' }, { status: 404 });
    }

    const now = new Date();
    const status = effectiveAuctionStatus(auction, now);

    // Reputaciones «en el anuncio» (P6-3): vendedor siempre; ganador
    // cuando la subasta cerró con ganador.
    const reputationTargets = [auction.sellerId];
    if (auction.winnerId) reputationTargets.push(auction.winnerId);
    const reputation = await getReputationBatch(reputationTargets);

    // ¿Ya valoré esta subasta? (para la UI: una por (subasta, calificador)).
    const myRating = await db.rating.findFirst({
      where: { auctionId: auction.id, raterId: userId },
      select: { id: true, score: true, role: true },
    });

    // Máximo de la puja vigente para la UI (minAmount de la próxima).
    const highest = auction.bids[0]
      ? parseFloat(auction.bids[0].amount.toString())
      : parseFloat(auction.startPrice.toString());

    return NextResponse.json({
      id: auction.id,
      title: auction.title,
      description: auction.description,
      imageUrl: auction.imageUrl,
      currency: auction.currency,
      startPrice: parseFloat(auction.startPrice.toString()),
      currentPrice: highest,
      nextMinBid:
        status === 'OPEN'
          ? highest + minIncrementFor(parseFloat(auction.startPrice.toString()))
          : null,
      closesAt: auction.closesAt.toISOString(),
      extendedTimes: auction.extendedTimes,
      status, // efectivo (OPEN vencida → CLOSED)
      isSeller: auction.sellerId === userId,
      seller: {
        id: auction.seller.id,
        username: auction.seller.username,
        loftName: auction.seller.loftName,
        loftPhoto: auction.seller.loftPhoto,
        reputation: reputation[auction.sellerId] ?? null,
      },
      winner: auction.winner
        ? {
            id: auction.winner.id,
            username: auction.winner.username,
            reputation: reputation[auction.winnerId as string] ?? null,
          }
        : null,
      pigeon: auction.pigeon
        ? {
            id: auction.pigeon.id,
            name: auction.pigeon.name,
            ringNumber: auction.pigeon.ringNumber,
            color: auction.pigeon.color,
            breed: auction.pigeon.breed,
            photo: auction.pigeon.photo,
            // Enlace público de la ficha si el dueño lo activó (tarjeta
            // para presumir P6-6: ver al ejemplar antes de pujar).
            shareToken: auction.pigeon.shareToken,
          }
        : null,
      unpaidMarkedAt: auction.unpaidMarkedAt?.toISOString() ?? null,
      settledAt: auction.settledAt?.toISOString() ?? null,
      bids: auction.bids.map((b) => ({
        id: b.id,
        amount: parseFloat(b.amount.toString()),
        bidderName: b.bidder.username,
        createdAt: b.createdAt.toISOString(),
      })),
      myRating: myRating
        ? { score: myRating.score, role: myRating.role }
        : null,
      canRate:
        auction.status === 'SETTLED' &&
        !myRating &&
        (userId === auction.sellerId || userId === auction.winnerId),
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    console.error('Error al consultar la subasta:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar la subasta' },
      { status: 500 }
    );
  }
}
