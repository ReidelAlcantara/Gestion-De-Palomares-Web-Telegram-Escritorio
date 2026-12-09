// ============================================
// API: /api/tournaments/[id]/rounds — Jornadas de torneo (P4-2)
// ============================================
// POST - El ORGANIZADOR abre una jornada (nº, fecha, punto de suelta
//        SOLO el nombre — privacidad por defecto del plan §5.3).
//        El número se asigna automático (máx existente + 1) si no llega.
// PATCH - El ORGANIZADOR cierra la jornada (CLOSED) — el cierre habilita
//        la carga de resultados (P4-3) y congela la jornada en la tabla.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { isClubOrganizer } from '@/lib/clubs';

/** Helper: torneo vivo con su club (para resolver el organizador). */
async function tournamentClubId(tournamentId: string): Promise<string | null> {
  const t = await db.tournament.findFirst({
    where: { id: tournamentId, deletedAt: null },
    select: { clubId: true },
  });
  return t?.clubId ?? null;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const clubId = await tournamentClubId(id);
    if (!clubId || !(await isClubOrganizer(userId, clubId))) {
      return NextResponse.json(
        { error: 'Solo el organizador del club puede abrir jornadas' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const dateStr = typeof body?.date === 'string' ? body.date : '';
    const releasePoint =
      typeof body?.releasePoint === 'string' ? body.releasePoint.trim() : '';
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';

    const date = new Date(dateStr);
    if (!dateStr || Number.isNaN(date.getTime())) {
      return NextResponse.json(
        { error: 'La fecha de la jornada es obligatoria y válida' },
        { status: 400 },
      );
    }
    if (releasePoint.length > 80) {
      return NextResponse.json(
        { error: 'El punto de suelta no puede superar 80 caracteres' },
        { status: 400 },
      );
    }

    // Número automático: máximo existente + 1 (dentro de la transacción)
    const round = await db.$transaction(async (tx) => {
      const last = await tx.tournamentRound.findFirst({
        where: { tournamentId: id },
        orderBy: { number: 'desc' },
        select: { number: true },
      });
      return tx.tournamentRound.create({
        data: {
          tournamentId: id,
          number: (last?.number ?? 0) + 1,
          date,
          releasePoint: releasePoint || null,
          notes: notes || null,
        },
      });
    });

    return NextResponse.json(
      {
        id: round.id,
        number: round.number,
        date: round.date.toISOString(),
        releasePoint: round.releasePoint,
        status: round.status,
        resultCount: 0,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al abrir jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const clubId = await tournamentClubId(id);
    if (!clubId || !(await isClubOrganizer(userId, clubId))) {
      return NextResponse.json(
        { error: 'Solo el organizador del club puede cerrar jornadas' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const roundId = typeof body?.roundId === 'string' ? body.roundId : '';
    const close = body?.close !== false; // default: cerrar

    if (!roundId) {
      return NextResponse.json({ error: 'roundId es requerido' }, { status: 400 });
    }

    const round = await db.tournamentRound.findFirst({
      where: { id: roundId, tournamentId: id, deletedAt: null },
    });
    if (!round) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    const updated = await db.tournamentRound.update({
      where: { id: round.id },
      data: { status: close ? 'CLOSED' : 'OPEN' },
    });

    return NextResponse.json({
      id: updated.id,
      number: updated.number,
      status: updated.status,
    });
  } catch (error) {
    console.error('Error al cerrar jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
