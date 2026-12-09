// ============================================
// API: /api/auctions — Subastas temporales (P6-2, V5 Fase F, plan V5 §6.6)
// ============================================
// GET  - Tres secciones en una respuesta (minimiza idas del móvil):
//        · open: feed público de subastas abiertas (precio actual =
//          puja más alta o inicial, nº de pujas, cierre, reputación del
//          vendedor «visible en el anuncio» P6-3);
//        · mine: las del usuario (todos los estados);
//        · bidding: donde el usuario tiene puja (con su última puja).
//        Antes de listar, corre el cierre vencido best-effort (el cron
//        de 15 min también lo hace — dos caminos, mismo idempotente).
// POST - Publicar subasta: función Pro del plan («Todos — publicar:
//        Pro»); puja es de todos. El cierre es temporal (1 h–30 días)
//        y la primera puja vale desde inicial + incremento (motor puro).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { validateAuctionCreation } from '@/lib/auctions';
import { closeDueAuctions, getReputationBatch } from '@/lib/auctions-db';

// Tope del feed público (la tira de subastas es gasto acotado).
const FEED_LIMIT = 30;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }

    // Cierre vencido best-effort (normalmente cero filas — el cron de
    // 15 min ya lo hizo; este path da immediacy al abrir la pestaña).
    await closeDueAuctions().catch((err) => {
      console.error('[auctions] fallo del cierre best-effort en GET:', err);
    });

    // Momento de referencia común para las tres secciones.
    const now = new Date();

    // 1) Feed público de subastas ABIERTAS con su puja más alta.
    const openAuctions = await db.auction.findMany({
      where: { status: 'OPEN', closesAt: { gt: now } },
      include: {
        seller: { select: { id: true, username: true, loftName: true } },
        pigeon: { select: { id: true, name: true, color: true, photo: true } },
        bids: { orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], take: 1, select: { amount: true, bidderId: true } },
      },
      orderBy: { closesAt: 'asc' },
      take: FEED_LIMIT,
    });

    // 2) Las mías (todos los estados — el historial del vendedor).
    const mineAuctions = await db.auction.findMany({
      where: { sellerId: userId },
      include: {
        pigeon: { select: { id: true, name: true } },
        bids: { orderBy: [{ amount: 'desc' }, { createdAt: 'asc' }], take: 1, select: { amount: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: FEED_LIMIT,
    });

    // 3) Donde tengo puja: subastas con alguna puja mía.
    const biddingAuctions = await db.auction.findMany({
      where: {
        status: { in: ['OPEN', 'CLOSED', 'SETTLED'] },
        sellerId: { not: userId },
        bids: { some: { bidderId: userId } },
      },
      include: {
        seller: { select: { id: true, username: true, loftName: true } },
        bids: {
          where: { bidderId: userId },
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: { amount: true },
        },
      },
      orderBy: { closesAt: 'desc' },
      take: FEED_LIMIT,
    });

    // Reputación de los vendedores del feed en LOTE (P6-3 «visible en
    // el anuncio» — sin N+1).
    const sellers = openAuctions.map((a) => a.sellerId);
    const reputation = await getReputationBatch(sellers);

    // Conteo de pujas por subasta (una consulta agrupada, no N+1).
    const ids = [...openAuctions, ...mineAuctions, ...biddingAuctions].map((a) => a.id);
    const bidCounts = ids.length
      ? await db.bid.groupBy({ by: ['auctionId'], where: { auctionId: { in: ids } }, _count: { _all: true } })
      : [];
    const countByAuction = new Map(bidCounts.map((r) => [r.auctionId, r._count._all]));

    return NextResponse.json({
      open: openAuctions.map((a) => ({
        id: a.id,
        title: a.title,
        description: a.description,
        imageUrl: a.imageUrl,
        pigeonId: a.pigeonId,
        pigeonName: a.pigeon?.name ?? null,
        pigeonPhoto: a.pigeon?.photo ?? null,
        startPrice: parseFloat(a.startPrice.toString()),
        currentPrice: a.bids[0]
          ? parseFloat(a.bids[0].amount.toString())
          : parseFloat(a.startPrice.toString()),
        bidCount: countByAuction.get(a.id) ?? 0,
        currency: a.currency,
        closesAt: a.closesAt.toISOString(),
        extendedTimes: a.extendedTimes,
        status: a.status,
        seller: {
          id: a.seller.id,
          username: a.seller.username,
          loftName: a.seller.loftName,
        },
        sellerReputation: reputation[a.sellerId] ?? null,
      })),
      mine: mineAuctions.map((a) => ({
        id: a.id,
        title: a.title,
        startPrice: parseFloat(a.startPrice.toString()),
        currentPrice: a.bids[0]
          ? parseFloat(a.bids[0].amount.toString())
          : parseFloat(a.startPrice.toString()),
        bidCount: countByAuction.get(a.id) ?? 0,
        currency: a.currency,
        closesAt: a.closesAt.toISOString(),
        status: a.status,
        winnerId: a.winnerId,
        unpaidMarkedAt: a.unpaidMarkedAt?.toISOString() ?? null,
        settledAt: a.settledAt?.toISOString() ?? null,
        pigeonName: a.pigeon?.name ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
      bidding: biddingAuctions.map((a) => ({
        id: a.id,
        title: a.title,
        currency: a.currency,
        closesAt: a.closesAt.toISOString(),
        status: a.status,
        seller: { username: a.seller.username, loftName: a.seller.loftName },
        myBid: a.bids[0] ? parseFloat(a.bids[0].amount.toString()) : null,
        bidCount: countByAuction.get(a.id) ?? 0,
      })),
      generatedAt: now.toISOString(),
    });
  } catch (error) {
    console.error('Error al listar subastas:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar subastas' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD (orden del repo): auth fail-fast, luego compuerta Pro.
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase F (P6-2): publicar subastas es función Pro del plan
    // («Todos — publicar: Pro»); PUJAR es de todos.
    const proDeny = await requireProFeature(userId, 'auction');
    if (proDeny) return proDeny;

    const body = await request.json().catch(() => null);
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const description =
      typeof body?.description === 'string' && body.description.trim() ? body.description.trim() : null;
    const startPrice = typeof body?.startPrice === 'number' ? body.startPrice : NaN;
    const closesAtRaw = typeof body?.closesAt === 'string' ? body.closesAt : '';
    const pigeonId = typeof body?.pigeonId === 'string' && body.pigeonId ? body.pigeonId : null;
    const imageUrl = typeof body?.imageUrl === 'string' && body.imageUrl ? body.imageUrl : null;
    const currency = typeof body?.currency === 'string' && body.currency ? body.currency : 'USD';

    const closesAt = closesAtRaw ? new Date(closesAtRaw) : new Date(NaN);
    const creation = validateAuctionCreation({ title, description, startPrice, closesAt, now: new Date() });
    if (!creation.ok) {
      return NextResponse.json({ error: creation.message }, { status: 400 });
    }

    // Si referencia un ejemplar, debe ser PROPIO y vivo (no subastar la
    // paloma de otro — el control vive en el servidor, no en la UI).
    if (pigeonId) {
      const own = await db.pigeon.findFirst({
        where: { id: pigeonId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!own) {
        return NextResponse.json(
          { error: 'El ejemplar no existe o no es tuyo' },
          { status: 400 }
        );
      }
    }

    const auction = await db.auction.create({
      data: {
        sellerId: userId,
        pigeonId,
        title,
        description,
        imageUrl,
        startPrice,
        currency,
        closesAt,
        status: 'OPEN',
      },
    });

    return NextResponse.json(
      {
        id: auction.id,
        title: auction.title,
        startPrice: parseFloat(auction.startPrice.toString()),
        currency: auction.currency,
        closesAt: auction.closesAt.toISOString(),
        status: auction.status,
        createdAt: auction.createdAt.toISOString(),
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al publicar subasta:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al publicar la subasta' },
      { status: 500 }
    );
  }
}
