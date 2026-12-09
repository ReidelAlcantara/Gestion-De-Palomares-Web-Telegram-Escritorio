// ============================================
// API: /api/market - Mercado Común
// ============================================
// GET  - Lista las publicaciones activas (visible para todos)
//        Sprint 2 (auditoría 2026-11-14): paginación limit/offset con
//        límite por defecto — es el único feed global entre usuarios y
//        crece sin techo con el tiempo; la UI encadena páginas con
//        "Cargar más" (response = array plano: length === limit ⇒ hay
//        más filas).
// POST - Crea una nueva publicación (cualquier usuario autenticado)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from '@/lib/freemium';
import { parseListPagination } from '@/lib/pagination';
import { getReputationBatch } from '@/lib/auctions-db';

// Página por defecto del mercado: ~2-3 pantallas de tarjetas
const MARKET_DEFAULT_LIMIT = 60;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type');   // PIGEON | ARTICLE
    const status = searchParams.get('status'); // ACTIVE | SOLD | CANCELLED
    const mine = searchParams.get('mine');     // 'true' = solo mis publicaciones

    // Sprint 2: paginación con defaultLimit 60 (validación fail-fast)
    const pagination = parseListPagination(searchParams, { defaultLimit: MARKET_DEFAULT_LIMIT });
    if (!pagination.ok) {
      return NextResponse.json({ error: pagination.error }, { status: 400 });
    }

    const where: any = {};
    if (type) where.type = type;
    if (status) where.status = status;
    else where.status = 'ACTIVE'; // Por defecto solo activas
    if (mine === 'true') where.sellerId = userId;

    const listings = await db.marketListing.findMany({
      where,
      include: {
        seller: {
          select: { id: true, username: true, loftName: true, loftPhoto: true, location: true },
        },
        pigeon: {
          select: { id: true, name: true, color: true, breed: true, sex: true, role: true, photo: true },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: pagination.take,
      skip: pagination.skip,
    });

    // V5 Fase F (P6-3): reputación del vendedor «visible en el anuncio»
    // — resumen en LOTE para la página (sin N+1): una consulta de
    // valoraciones + una de constancias de impago ganadas.
    const reputation = await getReputationBatch(
      listings.map((l) => l.sellerId)
    );

    const result = listings.map(l => ({
      ...l,
      price: parseFloat(l.price.toString()),
      createdAt: l.createdAt.toISOString(),
      updatedAt: l.updatedAt.toISOString(),
      featuredUntil: l.featuredUntil?.toISOString() ?? null, // P6-4: tira de destacados
      isOwner: l.sellerId === userId,
      sellerReputation: reputation[l.sellerId] ?? null, // P6-3
    }));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error al listar mercado:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // v4.7.0 (freemium real): la creación respeta los límites del
    // plan Free (8 palomas, 2 reproducciones, ...); el plan Pro es
    // ilimitado. Editar y borrar es siempre libre.
    // v4.25.0 (auditoría 4.24.0, N-04): fast-fail; la reserva REAL va
    // dentro de la transacción de creación, bajo el candado por usuario.
    const quotaDeny = await requireFreeTierQuota(userId, 'marketListing');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const { type, title, description, price, currency, pigeonId, imageUrl, contactInfo } = body;

    // 2026-11-14 (auditoría S-6): validación de entrada endurecida —
    // antes `type` solo se comprobaba por presencia, un `price` no
    // numérico ("abc" < 0 es false) llegaba a parseFloat → NaN → Prisma
    // lanzaba → 500 con stack en logs
    if (type !== 'PIGEON' && type !== 'ARTICLE') {
      return NextResponse.json({ error: 'El tipo debe ser PIGEON o ARTICLE' }, { status: 400 });
    }
    if (!title?.trim()) return NextResponse.json({ error: 'El título es obligatorio' }, { status: 400 });
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      return NextResponse.json({ error: 'El precio debe ser un número mayor o igual a 0' }, { status: 400 });
    }
    // v4.2.0 (auditoría M6): solo se puede publicar una paloma PROPIA —
    // sin esto cualquier usuario podía exponer la foto/nombre de la
    // paloma de otro en el mercado común
    if (pigeonId) {
      const own = await db.pigeon.count({ where: { id: pigeonId, userId } });
      if (own === 0) {
        return NextResponse.json({ error: 'La paloma no existe en tu palomar' }, { status: 400 });
      }
    }

    // v4.25.0 (N-04): candado + reserva + create en UNA transacción —
    // antes el conteo de cuota y el create corrían sueltos (TOCTOU).
    let quotaDenyTx: NextResponse | null = null;
    const listing = await db.$transaction(async (tx) => {
      await acquireUserQuotaLock(tx, userId);
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'marketListing');
      if (deny) {
        quotaDenyTx = deny;
        return null;
      }
      return tx.marketListing.create({
        data: {
          sellerId: userId,
          type,
          title: title.trim(),
          description: description?.trim() || null,
          price: parsedPrice,
          currency: currency?.trim() || 'USD',
          pigeonId: pigeonId || null,
          imageUrl: imageUrl?.trim() || null,
          contactInfo: contactInfo?.trim() || null,
        },
      });
    });
    if (quotaDenyTx) return quotaDenyTx;
    if (!listing) {
      return NextResponse.json({ error: 'No se pudo crear la publicación' }, { status: 500 });
    }

    return NextResponse.json({
      ...listing,
      price: parseFloat(listing.price.toString()),
      createdAt: listing.createdAt.toISOString(),
      updatedAt: listing.updatedAt.toISOString(),
    }, { status: 201 });
  } catch (error) {
    console.error('Error al crear publicación:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
