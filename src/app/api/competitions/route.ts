// ============================================
// API: /api/competitions - Listar y Crear Competiciones
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    const where: any = { userId };
    if (status) where.status = status;

    const competitions = await db.competition.findMany({
      where,
      include: {
        results: {
          include: {
            pigeon: { select: { id: true, name: true, color: true, photo: true, role: true } },
          },
          orderBy: { position: 'asc' },
        },
      },
      orderBy: { date: 'desc' },
    });

    const result = competitions.map(c => ({
      ...c,
      date: c.date.toISOString(),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      results: c.results.map(r => ({ ...r, createdAt: r.createdAt.toISOString() })),
    }));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error al listar competiciones:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const body = await request.json();
    const { name, type, date, location, distance, weather, notes } = body;

    if (!name?.trim()) return NextResponse.json({ error: 'El nombre es obligatorio' }, { status: 400 });
    if (!type) return NextResponse.json({ error: 'El tipo es obligatorio' }, { status: 400 });
    if (!date) return NextResponse.json({ error: 'La fecha es obligatoria' }, { status: 400 });

    const competition = await db.competition.create({
      data: {
        userId,
        name: name.trim(),
        type,
        date: new Date(date),
        location: location?.trim() || null,
        distance: distance ? parseFloat(distance) : null,
        weather: weather?.trim() || null,
        notes: notes?.trim() || null,
      },
    });

    return NextResponse.json({
      ...competition,
      date: competition.date.toISOString(),
      createdAt: competition.createdAt.toISOString(),
      updatedAt: competition.updatedAt.toISOString(),
    }, { status: 201 });
  } catch (error) {
    console.error('Error al crear competición:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
