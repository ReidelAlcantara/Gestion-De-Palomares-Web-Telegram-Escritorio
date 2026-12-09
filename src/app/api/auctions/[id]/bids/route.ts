// ============================================
// API: /api/auctions/[id]/bids — Pujar (P6-2, V5 Fase F)
// ============================================
// POST - Coloca una puja bajo el contrato del motor puro:
//        subasta abierta y no vencida, pujador ≠ vendedor, monto ≥
//        referencia + incremento mínimo. ANTI-SNIPING (plan §6.6):
//        puja en los últimos 2 minutos extiende el cierre otros 2 min
//        (solo se EXTIENDE, nunca se adelanta) y queda contada en
//        extendedTimes para la transparencia de la tira.
//        CONCURRENCIA: candado advisory POR SUBASTA dentro de la MISMA
//        transacción — dos pujas simultáneas se serializan y la segunda
//        re-valora contra la primera (mismo patrón del candado de
//        cuota por usuario, v4.24.0).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import {
  validateNewBid,
  snipeExtendsClosesAt,
  extendedClosesAt,
  roundToCents,
  SNIPE_WINDOW_MS,
} from '@/lib/auctions';

/** Candado de puja por subasta (pg_advisory_xact_lock por hashtext). */
const BID_LOCK_PREFIX = 'auction-bid:';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;

    const body = await request.json().catch(() => null);
    const amount = typeof body?.amount === 'number' ? body.amount : NaN;

    // TRANSACCIÓN con candado por subasta: la validación (puja más alta
    // vigente) y la inserción quedan serializadas frente a otra puja
    // concurrente sobre la MISMA subasta.
    const result = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${BID_LOCK_PREFIX + id}))`;

      const auction = await tx.auction.findUnique({
        where: { id },
        select: {
          id: true,
          sellerId: true,
          startPrice: true,
          closesAt: true,
          status: true,
          extendedTimes: true,
        },
      });
      if (!auction) return { status: 404 as const, payload: { error: 'Subasta no encontrada' } };

      // Puja más alta vigente (monto desc; empate → la más antigua).
      const highest = await tx.bid.findFirst({
        where: { auctionId: id },
        orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }],
        select: { amount: true, bidderId: true },
      });

      const now = new Date();
      const validation = validateNewBid({
        auction: {
          sellerId: auction.sellerId,
          startPrice: parseFloat(auction.startPrice.toString()),
          closesAt: auction.closesAt,
          status: auction.status,
        },
        bidderId: userId,
        amount,
        highestBid: highest
          ? { amount: parseFloat(highest.amount.toString()), bidderId: highest.bidderId }
          : null,
        now,
      });
      if (!validation.ok) {
        return { status: 400 as const, payload: { error: validation.message, code: validation.code } };
      }

      // ANTI-SNIPING (P6-2): puja en los últimos 2 min extiende el cierre.
      const extended = snipeExtendsClosesAt(auction, now);
      const bid = await tx.bid.create({
        data: {
          auctionId: id,
          bidderId: userId,
          amount: roundToCents(amount),
        },
      });
      if (extended) {
        await tx.auction.update({
          where: { id },
          data: {
            closesAt: extendedClosesAt(auction, now),
            extendedTimes: auction.extendedTimes + 1,
          },
        });
      }

      return {
        status: 201 as const,
        payload: {
          id: bid.id,
          amount: parseFloat(bid.amount.toString()),
          placedAt: bid.createdAt.toISOString(),
          extended: extended,
          // El cierre resultante (original o extendido) + la ventana
          // anti-snipe para que la UI explique la regla.
          closesAt: (extended ? extendedClosesAt(auction, now) : auction.closesAt).toISOString(),
          snipeWindowMs: SNIPE_WINDOW_MS,
        },
      };
    });

    return NextResponse.json(result.payload, { status: result.status });
  } catch (error) {
    console.error('Error al pujar:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al pujar' },
      { status: 500 }
    );
  }
}
