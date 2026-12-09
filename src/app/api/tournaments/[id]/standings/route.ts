// ============================================
// API: /api/tournaments/[id]/standings — Tabla en vivo (P4-4)
// ============================================
// GET - TABLA DE POSICIONES del torneo EN TIEMPO REAL: agregación de
//        los resultados de todas las jornadas cerradas con el motor
//        puro (buildStandings — puntos, medallero, desempates del plan)
//        + detalle por jornada. Miembros del club (y organizador);
//        la MISMA tabla sirve la página pública del club.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { buildStandings, sanitizeScoring, deriveTournamentStatus } from '@/lib/tournaments';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const tournament = await db.tournament.findFirst({
      where: { id, deletedAt: null },
      include: {
        club: {
          include: {
            memberships: {
              where: { status: 'ACTIVE' },
              include: { user: { select: { username: true } } },
            },
          },
        },
        rounds: {
          where: { deletedAt: null },
          orderBy: { number: 'asc' },
          include: {
            results: {
              where: { deletedAt: null },
              orderBy: { position: 'asc' },
              include: { member: { select: { username: true } } },
            },
          },
        },
      },
    });
    if (!tournament) {
      return NextResponse.json({ error: 'Torneo no encontrado' }, { status: 404 });
    }

    // Acceso: membresía activa en el club del torneo (organizador también)
    const isMember = tournament.club.memberships.some((m) => m.userId === userId);
    if (!isMember) {
      return NextResponse.json(
        { error: 'La tabla es para miembros del club (la pública vive en /clubs/[slug]/public)' },
        { status: 403 },
      );
    }

    const scoring = sanitizeScoring(tournament.scoring) ?? [];
    const memberNames = new Map(
      tournament.club.memberships.map((m) => [m.userId, m.user.username]),
    );

    const standings = buildStandings(
      tournament.rounds.map((r) => ({
        results: r.results.map((res) => ({
          memberId: res.memberId,
          pigeonName: res.pigeonName,
          position: res.position,
        })),
      })),
      scoring,
      memberNames,
    );

    return NextResponse.json({
      tournament: {
        id: tournament.id,
        name: tournament.name,
        status: deriveTournamentStatus(tournament.status === 'CANCELLED', tournament.rounds),
        scoring,
      },
      standings,
      rounds: tournament.rounds.map((r) => ({
        id: r.id,
        number: r.number,
        date: r.date.toISOString(),
        releasePoint: r.releasePoint,
        status: r.status,
        results: r.results.map((res) => ({
          pigeonName: res.pigeonName,
          position: res.position,
          memberName: res.member.username,
          points: scoring.find((e) => e.position === res.position)?.points ?? 0,
        })),
      })),
    });
  } catch (error) {
    console.error('Error al servir tabla de posiciones:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
