// ============================================
// API: /api/auctions/[id]/manage — Ciclo del vendedor (P6-2, V5 Fase F)
// ============================================
// POST - Tres transiciones que SOLO el vendedor ejecuta:
//   · cancel: retirar la subasta ABIERTA SIN pujas (con pujas vivas el
//     vendedor espera el cierre — la confianza de la plaza no se rompe).
//   · settle: confirmar el pago del ganador (CLOSED con ganador →
//     SETTLED: desbloquea las valoraciones cruzadas P6-3).
//   · unpaid: CONSTANCIA de ganador que no pagó (regla del plan §6.6:
//     «deja constancia y afecta reputación») — append puro, no se
//     puede desmarcar.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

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
    const action = typeof body?.action === 'string' ? body.action : '';

    const auction = await db.auction.findUnique({
      where: { id },
      select: { id: true, sellerId: true, status: true, winnerId: true, unpaidMarkedAt: true },
    });
    if (!auction) {
      return NextResponse.json({ error: 'Subasta no encontrada' }, { status: 404 });
    }
    if (auction.sellerId !== userId) {
      return NextResponse.json(
        { error: 'Solo el vendedor puede gestionar su subasta' },
        { status: 403 }
      );
    }

    if (action === 'cancel') {
      if (auction.status !== 'OPEN') {
        return NextResponse.json(
          { error: 'Solo se puede retirar una subasta abierta' },
          { status: 409 }
        );
      }
      const bids = await db.bid.count({ where: { auctionId: id } });
      if (bids > 0) {
        return NextResponse.json(
          {
            error:
              'La subasta ya tiene pujas — espera su cierre para no perjudicar a los pujadores',
          },
          { status: 409 }
        );
      }
      const updated = await db.auction.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      return NextResponse.json({ id, status: updated.status });
    }

    if (action === 'settle') {
      if (auction.status !== 'CLOSED' || !auction.winnerId) {
        return NextResponse.json(
          { error: 'Solo se confirma el pago de una subasta cerrada con ganador' },
          { status: 409 }
        );
      }
      const updated = await db.auction.update({
        where: { id },
        data: { status: 'SETTLED', settledAt: new Date() },
      });
      return NextResponse.json({ id, status: updated.status, settled: true });
    }

    if (action === 'unpaid') {
      if (auction.status !== 'CLOSED' || !auction.winnerId) {
        return NextResponse.json(
          { error: 'La constancia de impago requiere subasta cerrada con ganador' },
          { status: 409 }
        );
      }
      if (auction.unpaidMarkedAt) {
        return NextResponse.json(
          { error: 'La constancia de impago ya fue registrada (append puro)' },
          { status: 409 }
        );
      }
      const updated = await db.auction.update({
        where: { id },
        data: { unpaidMarkedAt: new Date() },
      });
      return NextResponse.json({
        id,
        unpaidMarkedAt: updated.unpaidMarkedAt?.toISOString(),
      });
    }

    return NextResponse.json(
      { error: 'Acción desconocida (cancel | settle | unpaid)' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error al gestionar la subasta:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al gestionar la subasta' },
      { status: 500 }
    );
  }
}
