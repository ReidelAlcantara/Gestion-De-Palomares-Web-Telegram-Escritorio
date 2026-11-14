// ============================================
// API: /api/market/[id] - Detalle, Actualizar, Eliminar, Comprar
// ============================================
// GET    - Detalle de publicación (todos)
// PUT    - Actualizar (solo el vendedor)
// DELETE - Eliminar (solo el vendedor)
// PATCH  - Marcar como vendido / cancelar / incrementar vistas
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const listing = await db.marketListing.findUnique({
      where: { id },
      include: {
        seller: {
          select: { id: true, username: true, loftName: true, loftPhoto: true, location: true },
        },
        pigeon: {
          select: { id: true, name: true, color: true, breed: true, sex: true, role: true, photo: true },
        },
      },
    });

    if (!listing) {
      return NextResponse.json({ error: 'Publicación no encontrada' }, { status: 404 });
    }

    // Incrementar contador de vistas
    await db.marketListing.update({
      where: { id },
      data: { views: { increment: 1 } },
    });

    return NextResponse.json({
      ...listing,
      price: parseFloat(listing.price.toString()),
      createdAt: listing.createdAt.toISOString(),
      updatedAt: listing.updatedAt.toISOString(),
      isOwner: listing.sellerId === userId,
    });
  } catch (error) {
    console.error('Error al obtener publicación:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const listing = await db.marketListing.findUnique({ where: { id } });
    if (!listing) {
      return NextResponse.json({ error: 'Publicación no encontrada' }, { status: 404 });
    }
    if (listing.sellerId !== userId) {
      return NextResponse.json({ error: 'Solo el vendedor puede editar' }, { status: 403 });
    }

    const body = await request.json();
    const updated = await db.marketListing.update({
      where: { id },
      data: {
        title: body.title?.trim() || undefined,
        description: body.description?.trim() || undefined,
        price: body.price !== undefined ? parseFloat(body.price) : undefined,
        currency: body.currency?.trim() || undefined,
        imageUrl: body.imageUrl?.trim() || undefined,
        contactInfo: body.contactInfo?.trim() || undefined,
      },
    });

    return NextResponse.json({
      ...updated,
      price: parseFloat(updated.price.toString()),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al actualizar publicación:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const listing = await db.marketListing.findUnique({ where: { id } });
    if (!listing) {
      return NextResponse.json({ error: 'Publicación no encontrada' }, { status: 404 });
    }
    if (listing.sellerId !== userId) {
      return NextResponse.json({ error: 'Solo el vendedor puede eliminar' }, { status: 403 });
    }

    await db.marketListing.delete({ where: { id } });
    return NextResponse.json({ success: true, message: 'Publicación eliminada' });
  } catch (error) {
    console.error('Error al eliminar publicación:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

// PATCH: marcar como vendido, cancelar, o incrementar vistas
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const body = await request.json();
    const { action } = body;

    const listing = await db.marketListing.findUnique({ where: { id } });
    if (!listing) {
      return NextResponse.json({ error: 'Publicación no encontrada' }, { status: 404 });
    }

    if (action === 'sold') {
      // Solo el vendedor puede marcar como vendido
      if (listing.sellerId !== userId) {
        return NextResponse.json({ error: 'Solo el vendedor puede marcar como vendido' }, { status: 403 });
      }
      // 2026-11-14 (auditoría S-6): soldToId es FK a users — un buyerId
      // arbitrario rompería la constraint con un 500; validar formato cuid
      const buyerId = typeof body.buyerId === 'string' ? body.buyerId.trim() : '';
      if (body.buyerId !== undefined && body.buyerId !== null && buyerId && !/^c[a-z0-9]{20,}$/.test(buyerId)) {
        return NextResponse.json({ error: 'buyerId inválido' }, { status: 400 });
      }
      const updated = await db.marketListing.update({
        where: { id },
        data: { status: 'SOLD', soldToId: buyerId || null },
      });
      return NextResponse.json({ success: true, message: 'Marcado como vendido', listing: updated });
    }

    if (action === 'cancel') {
      if (listing.sellerId !== userId) {
        return NextResponse.json({ error: 'Solo el vendedor puede cancelar' }, { status: 403 });
      }
      const updated = await db.marketListing.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      return NextResponse.json({ success: true, message: 'Publicación cancelada', listing: updated });
    }

    return NextResponse.json({ error: 'Acción no reconocida' }, { status: 400 });
  } catch (error) {
    console.error('Error en PATCH:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
