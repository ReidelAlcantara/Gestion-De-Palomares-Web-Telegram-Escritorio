// ============================================
// API: /api/clubs/[id]/tournaments — Torneos de club (P4-2, V5 Fase E)
// ============================================
// GET  - Torneos del club (vivos) con estado derivado y jornadas.
//        Miembros activos (lectura); la tabla en vivo es P4-4 «Todos».
// POST - El ORGANIZADOR crea un torneo con puntuación configurable
//        (sanitizeScoring valida el input), fechas informativas y
//        categorías en la descripción. SANEAMIENTO del motor puro:
//        el scoring persistido es el SANEADO (nunca el input crudo).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { isClubOrganizer } from '@/lib/clubs';
import { sanitizeScoring, deriveTournamentStatus } from '@/lib/tournaments';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Miembro activo (o organizador — ambos tienen membresía ACTIVA)
    const membership = await db.clubMembership.findFirst({
      where: { clubId: id, userId, status: 'ACTIVE' },
    });
    const club = await db.club.findFirst({ where: { id, deletedAt: null } });
    if (!club || !membership) {
      return NextResponse.json({ error: 'Club no encontrado o no eres miembro' }, { status: 404 });
    }

    const tournaments = await db.tournament.findMany({
      where: { clubId: id, deletedAt: null },
      include: {
        rounds: {
          where: { deletedAt: null },
          orderBy: { number: 'asc' },
          include: { _count: { select: { results: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(
      tournaments.map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        // Estado REAL derivado de las jornadas (la tabla «en vivo»)
        status: deriveTournamentStatus(
          t.status === 'CANCELLED',
          t.rounds,
        ),
        scoring: sanitizeScoring(t.scoring) ?? [],
        startDate: t.startDate?.toISOString() ?? null,
        endDate: t.endDate?.toISOString() ?? null,
        rounds: t.rounds.map((r) => ({
          id: r.id,
          number: r.number,
          date: r.date.toISOString(),
          releasePoint: r.releasePoint,
          status: r.status,
          resultCount: r._count.results,
        })),
      })),
    );
  } catch (error) {
    console.error('Error al listar torneos del club:', error);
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

    // SOLO el organizador monta torneos (regla P4-2 del plan)
    if (!(await isClubOrganizer(userId, id))) {
      return NextResponse.json(
        { error: 'Solo el organizador del club puede crear torneos' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const description =
      typeof body?.description === 'string' ? body.description.trim() : '';
    const startDate = typeof body?.startDate === 'string' ? body.startDate : null;
    const endDate = typeof body?.endDate === 'string' ? body.endDate : null;

    if (!name || name.length < 3 || name.length > 80) {
      return NextResponse.json(
        { error: 'El nombre del torneo es obligatorio (3-80 caracteres)' },
        { status: 400 },
      );
    }

    // Puntuación configurable: saneo del motor puro (máx 10 categorías,
    // 1-999 pts, sin duplicados). El default 1º=10/2º=6/3º=4 reproduce
    // el espíritu del POINTS_BY_POSITION de competiciones globales.
    const scoring = sanitizeScoring(body?.scoring) ?? [
      { position: 1, points: 10 },
      { position: 2, points: 6 },
      { position: 3, points: 4 },
    ];

    const start = startDate ? new Date(startDate) : null;
    const end = endDate ? new Date(endDate) : null;
    if ((startDate && Number.isNaN(start?.getTime())) || (endDate && Number.isNaN(end?.getTime()))) {
      return NextResponse.json({ error: 'Fechas inválidas' }, { status: 400 });
    }
    if (start && end && start > end) {
      return NextResponse.json(
        { error: 'La fecha de inicio no puede ser posterior a la de fin' },
        { status: 400 },
      );
    }

    const tournament = await db.tournament.create({
      data: {
        clubId: id,
        name,
        description: description || null,
        scoring: scoring as unknown as object, // JSON saneado
        startDate: start,
        endDate: end,
      },
    });

    return NextResponse.json(
      {
        id: tournament.id,
        name: tournament.name,
        description: tournament.description,
        status: 'SCHEDULED',
        scoring,
        startDate: tournament.startDate?.toISOString() ?? null,
        endDate: tournament.endDate?.toISOString() ?? null,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear torneo:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
