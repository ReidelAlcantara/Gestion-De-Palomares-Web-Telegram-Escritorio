// ============================================
// API: /api/ratings — Reputación tras venta verificada (P6-3, V5 Fase F)
// ============================================
// POST - Valoración del CONTRARIO de una subasta SETTLED (pago
//        confirmado): el ganador califica al vendedor (SELLER), el
//        vendedor califica al ganador (BUYER) — el papel se deriva en
//        el servidor del participante que eres, NUNCA del input.
//        UNA valoración por (subasta, calificador): unique BD + 409
//        explícito si llega a colisionar. Visible en el anuncio vía
//        /api/reputation (el resumen público del calificado).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { validateRatingInput, ratingRoleFor } from '@/lib/ratings';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const input = {
      auctionId: typeof body?.auctionId === 'string' ? body.auctionId : '',
      score: typeof body?.score === 'number' ? body.score : NaN,
      comment: typeof body?.comment === 'string' ? body.comment : null,
    };
    const validation = validateRatingInput(input);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.message }, { status: 400 });
    }

    // Venta verificada: SOLO una subasta SETTLED puede valorarse.
    const auction = await db.auction.findUnique({
      where: { id: input.auctionId },
      select: { id: true, sellerId: true, winnerId: true, status: true, title: true },
    });
    if (!auction) {
      return NextResponse.json({ error: 'Subasta no encontrada' }, { status: 404 });
    }
    if (auction.status !== 'SETTLED') {
      return NextResponse.json(
        { error: 'Solo se valora una subasta con pago confirmado (SETTLED)' },
        { status: 409 }
      );
    }

    // El papel del CALIFICADO se deriva del participante que soy.
    const role = ratingRoleFor({
      raterId: userId,
      sellerId: auction.sellerId,
      winnerId: auction.winnerId,
    });
    if (!role) {
      return NextResponse.json(
        { error: 'Solo el vendedor y el ganador pueden valorar esta subasta' },
        { status: 403 }
      );
    }
    const ratedUserId =
      role === 'SELLER' ? auction.sellerId : (auction.winnerId as string);

    // Unique (auctionId, raterId): colisión explícita (la carrera la
    // gana el constraint — el mensaje explica el contrato).
    try {
      const rating = await db.rating.create({
        data: {
          auctionId: auction.id,
          raterId: userId,
          ratedUserId,
          role,
          score: input.score,
          comment: validation.comment,
        },
      });
      return NextResponse.json(
        {
          id: rating.id,
          role,
          score: rating.score,
          createdAt: rating.createdAt.toISOString(),
        },
        { status: 201 }
      );
    } catch (err) {
      if ((err as { code?: string }).code === 'P2002') {
        return NextResponse.json(
          { error: 'Ya valoraste esta subasta (una valoración por subasta)' },
          { status: 409 }
        );
      }
      throw err;
    }
  } catch (error) {
    console.error('Error al registrar la valoración:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al registrar la valoración' },
      { status: 500 }
    );
  }
}
