// ============================================
// API: /api/seasons/[id] — Detalle, edición y baja de temporada (P3-1)
// ============================================
// GET    - Ficha de la temporada con sus jornadas (orden por fecha) y
//          el resumen de capturas/velocidad por jornada.
// PUT    - Edita nombre/fechas/notas (la temporada es del usuario).
// DELETE - Soft delete (tumba para el pull delta del sync). Las
//          jornadas quedan «sueltas» (FK SET NULL → temporada por
//          omisión): ninguna captura se pierde ni se reescribe.
// La «temporada por omisión» (id 'default') NO vive en BD: el GET con
// id=default responde el resumen virtual de capturas sin jornada.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;

    // Temporada por omisión: resumen virtual (capturas sin jornada y
    // jornadas sueltas) — mismo contrato de respuesta que una real.
    if (id === 'default') {
      const [rounds, captureCount] = await Promise.all([
        db.round.findMany({
          where: { userId, deletedAt: null, seasonId: null },
          orderBy: [{ date: 'desc' }, { number: 'desc' }],
        }),
        db.capture.count({ where: { userId, deletedAt: null, roundId: null } }),
      ]);
      return NextResponse.json({
        id: 'default',
        name: 'Capturas sin temporada',
        startDate: null,
        endDate: null,
        notes: null,
        isDefault: true,
        roundCount: rounds.length,
        captureCount,
        rounds: rounds.map((r) => ({
          ...r,
          date: r.date.toISOString(),
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
          captureCount: null, // se rellena abajo con las agrupadas
        })),
      });
    }

    const season = await db.season.findFirst({
      where: { id, userId, deletedAt: null },
      include: {
        rounds: {
          where: { deletedAt: null },
          orderBy: [{ date: 'asc' }, { number: 'asc' }],
        },
        enrollments: {
          where: { deletedAt: null },
          include: { pigeon: { select: { id: true, name: true, color: true, sex: true, role: true, photo: true } } },
        },
      },
    });
    if (!season) {
      return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
    }

    // Capturas por jornada (agregado en BD) — alimenta el resumen
    const capturesByRound = await db.capture.groupBy({
      by: ['roundId'],
      where: { userId, deletedAt: null, roundId: { not: null } },
      _count: true,
    });
    const captureCountByRound = new Map<string, number>();
    for (const row of capturesByRound) {
      if (row.roundId) captureCountByRound.set(row.roundId, row._count);
    }
    const captureCount = season.rounds.reduce(
      (acc, r) => acc + (captureCountByRound.get(r.id) ?? 0),
      0,
    );

    return NextResponse.json({
      id: season.id,
      name: season.name,
      startDate: season.startDate ? season.startDate.toISOString() : null,
      endDate: season.endDate ? season.endDate.toISOString() : null,
      notes: season.notes,
      roundCount: season.rounds.length,
      captureCount,
      rounds: season.rounds.map((r) => ({
        ...r,
        date: r.date.toISOString(),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        captureCount: captureCountByRound.get(r.id) ?? 0,
      })),
      enrollments: season.enrollments.map((e) => ({
        id: e.id,
        pigeonId: e.pigeonId,
        pigeon: e.pigeon,
        createdAt: e.createdAt.toISOString(),
      })),
      createdAt: season.createdAt.toISOString(),
      updatedAt: season.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al obtener temporada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al obtener la temporada' }, { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;
    if (id === 'default') {
      return NextResponse.json({ error: 'La temporada por omisión no se edita' }, { status: 400 });
    }

    const existing = await db.season.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) {
      return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const { name, startDate, endDate, notes } = body ?? {};
    const data: Record<string, unknown> = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || !name.trim()) {
        return NextResponse.json({ error: 'El nombre de la temporada es obligatorio' }, { status: 400 });
      }
      if (name.trim().length > 80) {
        return NextResponse.json({ error: 'El nombre no puede exceder 80 caracteres' }, { status: 400 });
      }
      data.name = name.trim();
    }
    if (startDate !== undefined) {
      if (startDate === null) {
        data.startDate = null;
      } else {
        const d = new Date(startDate);
        if (isNaN(d.getTime())) {
          return NextResponse.json({ error: 'Fecha de inicio inválida' }, { status: 400 });
        }
        data.startDate = d;
      }
    }
    if (endDate !== undefined) {
      if (endDate === null) {
        data.endDate = null;
      } else {
        const d = new Date(endDate);
        if (isNaN(d.getTime())) {
          return NextResponse.json({ error: 'Fecha de cierre inválida' }, { status: 400 });
        }
        data.endDate = d;
      }
    }
    if (notes !== undefined) {
      data.notes = typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null;
    }

    const start = data.startDate instanceof Date ? data.startDate : existing.startDate;
    const end = data.endDate instanceof Date ? data.endDate : existing.endDate;
    if (start && end && end.getTime() < start.getTime()) {
      return NextResponse.json(
        { error: 'La fecha de cierre no puede ser anterior a la de inicio' },
        { status: 400 },
      );
    }

    const season = await db.season.update({ where: { id }, data });
    return NextResponse.json({
      ...season,
      startDate: season.startDate ? season.startDate.toISOString() : null,
      endDate: season.endDate ? season.endDate.toISOString() : null,
      createdAt: season.createdAt.toISOString(),
      updatedAt: season.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al editar temporada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al editar la temporada' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;
    if (id === 'default') {
      return NextResponse.json({ error: 'La temporada por omisión no se elimina' }, { status: 400 });
    }

    const existing = await db.season.findFirst({ where: { id, userId } });
    if (!existing) {
      return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
    }

    // Soft delete (tumba): el sync delta replica la baja. Las jornadas
    // quedan sueltas por el FK SET NULL — caen en la temporada por
    // omisión y NINGUNA captura se pierde (compatibilidad v4 intacta).
    await db.season.update({ where: { id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error al eliminar temporada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al eliminar la temporada' }, { status: 500 });
  }
}
