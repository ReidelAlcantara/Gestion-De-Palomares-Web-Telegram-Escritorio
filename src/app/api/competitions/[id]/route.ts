// ============================================
// API: /api/competitions/[id] - Detalle, Actualizar, Eliminar
// ============================================
// GET    - Detalle de competición (todos los usuarios)
// PUT    - Actualizar competición (SOLO admin)
// DELETE - Eliminar competición (SOLO admin)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';


export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const competition = await db.competition.findUnique({
      where: { id },
      include: {
        results: {
          orderBy: { position: 'asc' },
        },
        createdBy: { select: { username: true, loftName: true } },
      },
    });

    if (!competition) {
      return NextResponse.json({ error: 'Competición no encontrada' }, { status: 404 });
    }

    return NextResponse.json({
      ...competition,
      date: competition.date.toISOString(),
      createdAt: competition.createdAt.toISOString(),
      updatedAt: competition.updatedAt.toISOString(),
      results: competition.results.map(r => ({ ...r, createdAt: r.createdAt.toISOString() })),
    });
  } catch (error) {
    console.error('Error al obtener competición:', error);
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

    // 2026-11-14 (auditoría S-2): admin ANTES que licencia — la
    // administración no depende de la licencia del propio dueño
    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const competition = await db.competition.findUnique({ where: { id } });
    if (!competition) {
      return NextResponse.json({ error: 'Competición no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const { name, type, status, date, location, distance, weather, notes, imageUrl } = body;

    const updated = await db.competition.update({
      where: { id },
      data: {
        name: name?.trim() || undefined,
        type: type || undefined,
        status: status || undefined,
        date: date ? new Date(date) : undefined,
        location: location !== undefined ? (location?.trim() || null) : undefined,
        distance: distance !== undefined ? (distance ? parseFloat(distance) : null) : undefined,
        weather: weather !== undefined ? (weather?.trim() || null) : undefined,
        notes: notes !== undefined ? (notes?.trim() || null) : undefined,
        imageUrl: imageUrl !== undefined ? (imageUrl?.trim() || null) : undefined,
      },
    });

    return NextResponse.json({
      ...updated,
      date: updated.date.toISOString(),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al actualizar competición:', error);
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

    // 2026-11-14 (auditoría S-2): admin ANTES que licencia — la
    // administración no depende de la licencia del propio dueño
    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const competition = await db.competition.findUnique({ where: { id } });
    if (!competition) {
      return NextResponse.json({ error: 'Competición no encontrada' }, { status: 404 });
    }

    await db.competition.delete({ where: { id } });

    return NextResponse.json({ success: true, message: 'Competición eliminada' });
  } catch (error) {
    console.error('Error al eliminar competición:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
