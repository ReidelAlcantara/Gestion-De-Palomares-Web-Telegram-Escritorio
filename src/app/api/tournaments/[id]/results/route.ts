// ============================================
// API: /api/tournaments/[id]/results — Carga de resultados (P4-3)
// ============================================
// POST - El ORGANIZADOR carga los resultados de una jornada CERRADA:
//        [{ memberId, pigeonName, position }] — los PUNTOS los calcula
//        el motor del scoring del torneo (nunca se confían del input)
//        y cada carga deja AUDITORÍA (TournamentResultAudit). La carga
//        REEMPLAZA la anterior de esa jornada (compensación completa:
//        borra las filas viejas y escribe las nuevas + tumba nada — el
//        soft delete es para correcciones parciales, la recarga total
//        es el flujo del organizador real).
// GET  - Resultados de una jornada (query roundId) con puntaje calculado
//        — alimenta la tabla de la jornada en la UI.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { isClubOrganizer } from '@/lib/clubs';
import { sanitizeScoring, pointsForPosition } from '@/lib/tournaments';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const roundId = searchParams.get('roundId');
    if (!roundId) {
      return NextResponse.json({ error: 'roundId es requerido' }, { status: 400 });
    }

    const round = await db.tournamentRound.findFirst({
      where: { id: roundId, tournamentId: id, deletedAt: null },
      include: {
        results: {
          where: { deletedAt: null },
          orderBy: { position: 'asc' },
          include: { member: { select: { username: true } } },
        },
      },
    });
    if (!round) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    const tournament = await db.tournament.findUnique({ where: { id } });
    const scoring = sanitizeScoring(tournament?.scoring) ?? [];

    return NextResponse.json(
      round.results.map((r) => ({
        pigeonName: r.pigeonName,
        position: r.position,
        memberName: r.member.username,
        points: pointsForPosition(scoring, r.position),
        notes: r.notes,
      })),
    );
  } catch (error) {
    console.error('Error al listar resultados de jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // SOLO el rol organizador carga resultados (regla P4-3 del plan)
    const tournament = await db.tournament.findFirst({
      where: { id, deletedAt: null },
    });
    if (!tournament) {
      return NextResponse.json({ error: 'Torneo no encontrado' }, { status: 404 });
    }
    if (!(await isClubOrganizer(userId, tournament.clubId))) {
      return NextResponse.json(
        { error: 'Solo el organizador del club puede cargar resultados' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const roundId = typeof body?.roundId === 'string' ? body.roundId : '';
    const results = Array.isArray(body?.results) ? body.results : [];

    if (!roundId || results.length === 0) {
      return NextResponse.json(
        { error: 'roundId y al menos un resultado son requeridos' },
        { status: 400 },
      );
    }
    if (results.length > 200) {
      return NextResponse.json(
        { error: 'Máximo 200 resultados por jornada' },
        { status: 400 },
      );
    }

    const round = await db.tournamentRound.findFirst({
      where: { id: roundId, tournamentId: id, deletedAt: null },
    });
    if (!round) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }
    if (round.status !== 'CLOSED') {
      return NextResponse.json(
        { error: 'La jornada debe estar CERRADA para cargar resultados' },
        { status: 409 },
      );
    }

    // Validación de cada resultado: memberId activo del club + posición
    // única en esta jornada + nombre del ejemplar
    const seenPositions = new Set<number>();
    for (const r of results) {
      const memberId = typeof r?.memberId === 'string' ? r.memberId : '';
      const pigeonName = typeof r?.pigeonName === 'string' ? r.pigeonName.trim() : '';
      const position = Number(r?.position);
      if (!memberId || !pigeonName || !Number.isInteger(position) || position < 1) {
        return NextResponse.json(
          { error: 'Cada resultado requiere memberId, pigeonName y posición ≥ 1' },
          { status: 400 },
        );
      }
      if (seenPositions.has(position)) {
        return NextResponse.json(
          { error: `Posición ${position} repetida en el envío` },
          { status: 400 },
        );
      }
      seenPositions.add(position);
    }

    // Miembros ACTIVOS del club (los resultados solo apuntan a miembros)
    const memberIds = [
      ...new Set(
        results.map((r) => (typeof (r as Record<string, unknown>)?.memberId === 'string'
          ? (r as Record<string, unknown>).memberId
          : '')),
      ),
    ].filter(Boolean) as string[];
    const activeMembers = await db.clubMembership.findMany({
      where: { clubId: tournament.clubId, userId: { in: memberIds }, status: 'ACTIVE' },
      select: { userId: true },
    });
    const activeSet = new Set(activeMembers.map((m) => m.userId));
    const notMember = memberIds.filter((m) => !activeSet.has(m));
    if (notMember.length > 0) {
      return NextResponse.json(
        { error: 'Hay miembros del envío que no pertenecen (activamente) al club' },
        { status: 400 },
      );
    }

    // TRANSACCIÓN: reemplazo completo + auditoría (P4-3)
    const scoring = sanitizeScoring(tournament.scoring) ?? [];
    await db.$transaction(async (tx) => {
      // Recarga total: la tumba de las filas anteriores de ESTA jornada
      // (corrección = filas nuevas; la auditoría registra el cambio)
      await tx.tournamentResult.updateMany({
        where: { roundId, deletedAt: null },
        data: { deletedAt: new Date() },
      });
      await tx.tournamentResult.createMany({
        data: results.map((r: { memberId: string; pigeonName: string; position: number }) => ({
          roundId,
          memberId: r.memberId,
          pigeonName: r.pigeonName.trim(),
          position: Math.floor(r.position),
        })),
      });
      // AUDITORÍA: quién cargó, cuándo y el resumen legible del cambio
      const summary = results
        .slice(0, 3)
        .map(
          (r: { position: number; pigeonName: string }) =>
            `${r.position}º ${r.pigeonName}`,
        )
        .join(', ');
      await tx.tournamentResultAudit.create({
        data: {
          roundId,
          actorId: userId,
          summary: `${results.length} resultados: ${summary}${results.length > 3 ? '…' : ''}`,
        },
      });
    });

    // Respuesta con los puntajes calculados (motor puro — nunca el input)
    return NextResponse.json(
      {
        roundId,
        saved: results.length,
        scored: results.map((r: { memberId: string; pigeonName: string; position: number }) => ({
          pigeonName: r.pigeonName,
          position: r.position,
          points: pointsForPosition(scoring, r.position),
        })),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al cargar resultados:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
