// ============================================
// API: /api/seasons — Temporadas deportivas del usuario (P3-1, V5 Fase D)
// ============================================
// GET  - Lista las temporadas del usuario con conteo de jornadas,
//        jornadas abiertas y capturas. La «temporada por omisión»
//        (todas las capturas sin jornada — la historia v4 completa) se
//        materializa al final SIN fila en BD (plan §5: «capturas
//        existentes → temporada por omisión» — cero backfill).
// POST - Crea una temporada. Cuota: Free 2 temporadas («Free básico /
//        Pro completo»), Pro ilimitado.
// Offline (principio rector n.º 3): las temporadas son ENTIDAD
// SINCRONIZADA (junto a jornadas y entrenamientos) — el ciclo completo
// temporada → jornada → captura funciona sin red y sincroniza al
// reconectar (criterio de salida de la fase: «ciclo offline de
// jornada»). Esta ruta es el camino ONLINE del mismo contrato.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    // Conteos en BD (filosofía del resto de estadísticas: agregados,
    // nunca colecciones en memoria): jornadas por temporada con include
    // _count, capturas agrupadas por jornada y re-mapeadas a temporada.
    const seasons = await db.season.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ startDate: 'asc' }, { createdAt: 'asc' }],
      include: {
        _count: { select: { rounds: { where: { deletedAt: null } } } },
      },
    });

    const [rounds, capturesByRound, capturesWithoutRound, openRounds] = await Promise.all([
      db.round.findMany({
        where: { userId, deletedAt: null },
        select: { id: true, seasonId: true },
      }),
      db.capture.groupBy({
        by: ['roundId'],
        where: { userId, deletedAt: null, roundId: { not: null } },
        _count: true,
      }),
      db.capture.count({ where: { userId, deletedAt: null, roundId: null } }),
      db.round.groupBy({
        by: ['seasonId'],
        where: { userId, deletedAt: null, status: 'OPEN' },
        _count: true,
      }),
    ]);

    // round → temporada (para atribuir las capturas de cada jornada)
    const seasonOfRound = new Map<string, string | null>(
      rounds.map((r) => [r.id, r.seasonId]),
    );
    const capturesPerSeason = new Map<string, number>();
    for (const row of capturesByRound) {
      const seasonId = row.roundId ? seasonOfRound.get(row.roundId) : null;
      if (seasonId) {
        capturesPerSeason.set(seasonId, (capturesPerSeason.get(seasonId) ?? 0) + row._count);
      }
    }
    const openRoundsBySeason = new Map<string, number>();
    let openUnassigned = 0;
    for (const row of openRounds) {
      if (row.seasonId) {
        openRoundsBySeason.set(row.seasonId, (openRoundsBySeason.get(row.seasonId) ?? 0) + row._count);
      } else {
        openUnassigned += row._count;
      }
    }
    const unassignedRounds = rounds.filter((r) => !r.seasonId).length;

    const result = seasons.map((s) => ({
      id: s.id,
      name: s.name,
      startDate: s.startDate ? s.startDate.toISOString() : null,
      endDate: s.endDate ? s.endDate.toISOString() : null,
      notes: s.notes,
      roundCount: s._count.rounds,
      openRoundCount: openRoundsBySeason.get(s.id) ?? 0,
      captureCount: capturesPerSeason.get(s.id) ?? 0,
      createdAt: s.createdAt.toISOString(),
      updatedAt: s.updatedAt.toISOString(),
    }));

    // «Temporada por omisión» (plan §5): capturas y jornadas sin
    // temporada — registro virtual id 'default' computado al vuelo. El
    // cliente lo pinta igual que una temporada real: la historia v4
    // queda integrada al nuevo modelo SIN reescribir una sola fila.
    const defaultSeason = {
      id: 'default',
      name: 'Capturas sin temporada',
      startDate: null,
      endDate: null,
      notes: null,
      roundCount: unassignedRounds,
      openRoundCount: openUnassigned,
      captureCount: capturesWithoutRound,
      createdAt: null,
      updatedAt: null,
      isDefault: true as const,
    };

    return NextResponse.json([...result, defaultSeason]);
  } catch (error) {
    console.error('Error al listar temporadas:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar temporadas' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y cuota ANTES de tocar el body (mismo
    // orden que el resto de rutas: 401 fail-fast, luego 402 del plan)
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase D (P3-1): temporadas «Free básico / Pro completo» —
    // Free arma 2 temporadas; Pro, ilimitadas.
    const quotaDeny = await requireFreeTierQuota(userId, 'season');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const { name, startDate, endDate, notes } = body ?? {};

    if (!name || typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { error: 'El nombre de la temporada es obligatorio' },
        { status: 400 },
      );
    }
    if (name.trim().length > 80) {
      return NextResponse.json(
        { error: 'El nombre de la temporada no puede exceder 80 caracteres' },
        { status: 400 },
      );
    }

    // Fechas opcionales (informativas): una temporada puede abrirse sin
    // rango y fijarse después (paridad con el sync push, que las acepta
    // nulas — mismo contrato en ambos caminos).
    let start: Date | null = null;
    let end: Date | null = null;
    if (startDate) {
      start = new Date(startDate);
      if (isNaN(start.getTime())) {
        return NextResponse.json({ error: 'Fecha de inicio inválida' }, { status: 400 });
      }
    }
    if (endDate) {
      end = new Date(endDate);
      if (isNaN(end.getTime())) {
        return NextResponse.json({ error: 'Fecha de cierre inválida' }, { status: 400 });
      }
    }
    if (start && end && end.getTime() < start.getTime()) {
      return NextResponse.json(
        { error: 'La fecha de cierre no puede ser anterior a la de inicio' },
        { status: 400 },
      );
    }

    const season = await db.season.create({
      data: {
        userId,
        name: name.trim(),
        startDate: start,
        endDate: end,
        notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null,
      },
    });

    return NextResponse.json(
      {
        ...season,
        startDate: season.startDate ? season.startDate.toISOString() : null,
        endDate: season.endDate ? season.endDate.toISOString() : null,
        createdAt: season.createdAt.toISOString(),
        updatedAt: season.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear temporada:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al crear la temporada' },
      { status: 500 },
    );
  }
}
