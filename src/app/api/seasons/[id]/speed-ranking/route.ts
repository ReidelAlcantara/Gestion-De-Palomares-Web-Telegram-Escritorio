// ============================================
// API: /api/seasons/[id]/speed-ranking — Ranking de velocidad (P3-4,
// V5 Fase D, criterio de salida de la fase)
// ============================================
// GET - Ranking de los seductores por VELOCIDAD (m/min) en la
//       temporada: para cada captura dentro de las jornadas de la
//       temporada con distancia + hora de suelta + hora de captura, la
//       velocidad se computa con el MOTOR PURO compartido con el
//       cliente (src/lib/speed.ts — paridad offline: la jornada en el
//       espejo local computa el mismo número sin red).
// Orden: promedio de velocidad DESC; quien no tiene ninguna velocidad
// computable queda al final (listado por capturas).
// id=default → temporada por omisión (jornadas sueltas del usuario).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { computeVelocityMPerMin, aggregateVelocity } from '@/lib/speed';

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

    // Jornadas de la temporada (o sueltas para la por omisión) con lo
    // justo para computar velocidad; ids para el filtro de capturas.
    const rounds = await db.round.findMany({
      where: { userId, deletedAt: null, ...(id === 'default' ? { seasonId: null } : { seasonId: id }) },
      select: { id: true, number: true, date: true, distanceKm: true, releaseTime: true },
    });
    if (id !== 'default') {
      // La temporada debe existir y ser del usuario (la por omisión no
      // necesita fila: es el agregado virtual de siempre)
      const season = await db.season.findFirst({ where: { id, userId, deletedAt: null } });
      if (!season) {
        return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
      }
    }
    const roundIds = rounds.map((r) => r.id);
    if (roundIds.length === 0) {
      return NextResponse.json({ rounds: [], ranking: [], bestOverall: null });
    }

    // Capturas de esas jornadas: columnas justas (fila chica — la
    // velocidad y la agregación corren en JS sobre el subconjunto con
    // jornada; el conteo total queda agrupado en BD en el detalle).
    const captures = await db.capture.findMany({
      where: { userId, deletedAt: null, roundId: { in: roundIds } },
      select: { id: true, capturerPigeonId: true, roundId: true, captureTime: true },
    });

    const roundById = new Map(rounds.map((r) => [r.id, r]));
    // Velocidad por captura (motor puro — misma fórmula del cliente)
    const velocityByCapture = new Map<string, number | null>();
    for (const c of captures) {
      const round = c.roundId != null ? roundById.get(c.roundId) : undefined;
      velocityByCapture.set(
        c.id,
        round ? computeVelocityMPerMin(round.distanceKm, round.releaseTime, c.captureTime) : null,
      );
    }

    // Agregar por seductor: capturas totales y las velocidades computables
    type Agg = { pigeonId: string; captures: number; velocities: Array<number | null> };
    const byCaptor = new Map<string, Agg>();
    for (const c of captures) {
      const agg = byCaptor.get(c.capturerPigeonId) ?? { pigeonId: c.capturerPigeonId, captures: 0, velocities: [] };
      agg.captures += 1;
      agg.velocities.push(velocityByCapture.get(c.id) ?? null);
      byCaptor.set(c.capturerPigeonId, agg);
    }

    const captorIds = [...byCaptor.keys()];
    const pigeons = captorIds.length
      ? await db.pigeon.findMany({
          where: { id: { in: captorIds } },
          select: { id: true, name: true, color: true, role: true, sex: true, photo: true, status: true },
        })
      : [];
    const pigeonById = new Map(pigeons.map((p) => [p.id, p]));

    const ranking = [...byCaptor.values()].map((agg) => {
      const { avg, best, count } = aggregateVelocity(agg.velocities);
      return {
        pigeon: pigeonById.get(agg.pigeonId) ?? null,
        pigeonId: agg.pigeonId,
        captures: agg.captures,
        withVelocity: count,
        avgVelocity: avg,
        bestVelocity: best,
      };
    });
    // Orden: promedio de velocidad (quien tenga) DESC — sin velocidad
    // computable van al final ordenados por capturas (el ranking es
    // honesto: nunca ordena por un 0 ficticio).
    ranking.sort((a, b) => {
      const aHas = a.avgVelocity !== null;
      const bHas = b.avgVelocity !== null;
      if (aHas && bHas) return (b.avgVelocity as number) - (a.avgVelocity as number);
      if (aHas) return -1;
      if (bHas) return 1;
      return b.captures - a.captures;
    });

    // Mejor marca global de la temporada (la foto del podio)
    const bestOverall = (() => {
      const { best } = aggregateVelocity(
        ranking.map((r) => r.bestVelocity),
      );
      return best;
    })();

    // Resumen por jornada (para la vista de detalle de temporada)
    const roundSummaries = rounds.map((r) => {
      const roundCaptures = captures.filter((c) => c.roundId === r.id);
      const { avg, best, count } = aggregateVelocity(
        roundCaptures.map((c) => velocityByCapture.get(c.id) ?? null),
      );
      return {
        roundId: r.id,
        number: r.number,
        date: r.date.toISOString(),
        captures: roundCaptures.length,
        withVelocity: count,
        avgVelocity: avg,
        bestVelocity: best,
      };
    });

    return NextResponse.json({ rounds: roundSummaries, ranking, bestOverall });
  } catch (error) {
    console.error('Error al computar ranking de velocidad:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al computar el ranking de velocidad' },
      { status: 500 },
    );
  }
}
