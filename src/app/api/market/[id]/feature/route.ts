// ============================================
// API: /api/market/[id]/feature — Destacar anuncio (P6-4, V5 Fase F)
// ============================================
// POST - «Posición destacada en el mercado por tiempo limitado»:
//        función Pro (plan §6.6 P6-4), SOLO el vendedor del anuncio
//        y SOLO sobre anuncios ACTIVOS. Cada destacado dura 7 días
//        (extensible: re-destacar renueva la ventana) y por higiene
//        del pedestal un usuario mantiene máx 2 destacados vigentes.
//        La columna es adición de estado del mercado (featuredAt/
//        featuredUntil) — caduca sola, sin cron de limpieza.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';

/** Vigencia del destacado (días) — «por tiempo limitado» del plan. */
const FEATURED_DAYS = 7;

/** Máx destacados VIGENTES por usuario (el pedestal se comparte). */
const MAX_ACTIVE_FEATURED = 2;

/** Milisegundos de un día. */
const DAY_MS = 24 * 60 * 60 * 1000;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase F (P6-4): destacar anuncios es función Pro del plan.
    const proDeny = await requireProFeature(userId, 'featured');
    if (proDeny) return proDeny;

    const { id } = await params;

    const listing = await db.marketListing.findUnique({
      where: { id },
      select: { id: true, sellerId: true, status: true },
    });
    if (!listing) {
      return NextResponse.json({ error: 'Anuncio no encontrado' }, { status: 404 });
    }
    if (listing.sellerId !== userId) {
      return NextResponse.json(
        { error: 'Solo el vendedor puede destacar su anuncio' },
        { status: 403 }
      );
    }
    if (listing.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'Solo se destacan anuncios activos' },
        { status: 409 }
      );
    }

    // Higiene del pedestal: máx 2 destacados VIGENTES por usuario.
    const now = new Date();
    const activeFeatured = await db.marketListing.count({
      where: {
        sellerId: userId,
        status: 'ACTIVE',
        featuredUntil: { gt: now },
      },
    });
    if (activeFeatured >= MAX_ACTIVE_FEATURED) {
      return NextResponse.json(
        {
          error: `Ya tienes ${MAX_ACTIVE_FEATURED} anuncios destacados vigentes — deja caducar uno para destacar otro`,
          code: 'FEATURED_LIMIT',
        },
        { status: 402 }
      );
    }

    const updated = await db.marketListing.update({
      where: { id },
      data: {
        featuredAt: now,
        featuredUntil: new Date(now.getTime() + FEATURED_DAYS * DAY_MS),
      },
    });

    return NextResponse.json({
      id,
      featuredAt: updated.featuredAt?.toISOString(),
      featuredUntil: updated.featuredUntil?.toISOString(),
      days: FEATURED_DAYS,
    });
  } catch (error) {
    console.error('Error al destacar el anuncio:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al destacar el anuncio' },
      { status: 500 }
    );
  }
}
