// ============================================
// API: /api/market/featured — Tira «Destacados» (P6-4, V5 Fase F)
// ============================================
// GET - Anuncios ACTIVOS con destacado VIGENTE (featuredUntil > ahora,
//        máx 6, el que más vigencia tiene primero). La tira encabeza
//        el mercado: «posición destacada por tiempo limitado». El feed
//        principal NO se toca (la paginación existente queda intacta —
//        el destacado caduca solo y baja del pedestal sin reordenar
//        nada).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

/** Máximo de anuncios en la tira (balance del mercado, no un cartel). */
const FEATURED_STRIP_LIMIT = 6;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const now = new Date();
    const listings = await db.marketListing.findMany({
      where: { status: 'ACTIVE', featuredUntil: { gt: now } },
      include: {
        seller: { select: { id: true, username: true, loftName: true, loftPhoto: true, location: true } },
        pigeon: {
          select: { id: true, name: true, color: true, breed: true, sex: true, role: true, photo: true },
        },
      },
      orderBy: { featuredUntil: 'desc' },
      take: FEATURED_STRIP_LIMIT,
    });

    return NextResponse.json(
      listings.map((l) => ({
        id: l.id,
        type: l.type,
        title: l.title,
        description: l.description,
        price: parseFloat(l.price.toString()),
        currency: l.currency,
        imageUrl: l.imageUrl,
        contactInfo: l.contactInfo,
        status: l.status,
        views: l.views,
        featuredUntil: l.featuredUntil?.toISOString() ?? null,
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
        isOwner: l.sellerId === userId,
        seller: l.seller,
        pigeon: l.pigeon,
      }))
    );
  } catch (error) {
    console.error('Error al listar destacados del mercado:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar destacados' },
      { status: 500 }
    );
  }
}
