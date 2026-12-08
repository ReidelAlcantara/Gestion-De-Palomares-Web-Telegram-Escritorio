// ============================================
// API: /api/rounds — Jornadas (P3-2, V5 Fase D)
// ============================================
// GET  - Jornadas del usuario (con conteo de capturas). Filtros:
//        ?status=OPEN|CLOSED (el selector de captura usa OPEN) y
//        ?seasonId= (jornadas de una temporada).
// POST - Crea una jornada (abierta por defecto). Cuota: Free 4
//        jornadas ABIERTAS (cerrar libera el cupo), Pro ilimitado.
//        Valida que la temporada indicada sea del usuario.
// Offline (principio rector n.º 3): jornada es ENTIDAD SINCRONIZADA —
// el ciclo abrir jornada → capturar → cerrar funciona sin red (criterio
// de salida «ciclo offline de jornada»). Esta ruta es el camino ONLINE
// del mismo contrato que usa el push del sync.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';

// La hora de suelta se valida con el motor puro de velocidad (misma
// función del cliente: sin duplicar la regex ni el criterio)
import { parseHHmm } from '@/lib/speed';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');
    const seasonId = searchParams.get('seasonId');

    const where: Record<string, unknown> = { userId, deletedAt: null };
    if (status === 'OPEN' || status === 'CLOSED') {
      where.status = status;
    }
    if (seasonId === 'default') {
      // Jornadas sueltas (temporada por omisión)
      where.seasonId = null;
    } else if (seasonId) {
      where.seasonId = seasonId;
    }

    const rounds = await db.round.findMany({
      where,
      orderBy: [{ date: 'desc' }, { number: 'desc' }],
      take: 200,
    });

    // Conteo de capturas por jornada (agregado en BD)
    const ids = rounds.map((r) => r.id);
    const grouped = ids.length
      ? await db.capture.groupBy({
          by: ['roundId'],
          where: { userId, deletedAt: null, roundId: { in: ids } },
          _count: true,
        })
      : [];
    const countByRound = new Map<string, number>();
    for (const row of grouped) {
      if (row.roundId) countByRound.set(row.roundId, row._count);
    }

    return NextResponse.json(
      rounds.map((r) => ({
        ...r,
        date: r.date.toISOString(),
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
        captureCount: countByRound.get(r.id) ?? 0,
      })),
    );
  } catch (error) {
    console.error('Error al listar jornadas:', error);
    return NextResponse.json({ error: 'Error interno del servidor al listar jornadas' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y cuota ANTES de tocar el body
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase D (P3-2): jornadas «Free básico / Pro completo» — Free
    // mantiene 4 jornadas ABIERTAS (cerrar la jornada libera el cupo:
    // el historial cerrado queda visible para siempre); Pro, ilimitadas.
    const quotaDeny = await requireFreeTierQuota(userId, 'round');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const { seasonId, number, date, releasePoint, distanceKm, releaseTime, notes } = body ?? {};

    // Nº de jornada (entero positivo — el cliente manda la posición
    // siguiente; el sync offline usa la misma regla)
    const roundNumber = Number(number);
    if (!Number.isInteger(roundNumber) || roundNumber < 1 || roundNumber > 999) {
      return NextResponse.json(
        { error: 'El número de jornada debe ser un entero entre 1 y 999' },
        { status: 400 },
      );
    }

    if (!date) {
      return NextResponse.json({ error: 'La fecha de la jornada es obligatoria' }, { status: 400 });
    }
    const roundDate = new Date(date);
    if (isNaN(roundDate.getTime())) {
      return NextResponse.json({ error: 'Fecha de jornada inválida' }, { status: 400 });
    }

    // Temporidad: si trae temporada, debe ser del usuario (aislamiento
    // por cuenta — jamás una temporada ajena por id a ciegas)
    let seasonIdValue: string | null = null;
    if (seasonId) {
      const season = await db.season.findFirst({
        where: { id: seasonId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!season) {
        return NextResponse.json(
          { error: 'La temporada indicada no existe o no es tuya' },
          { status: 404 },
        );
      }
      seasonIdValue = season.id;
    }

    // Distancia positiva (km) — alimenta la velocidad; opcional
    let distance: number | null = null;
    if (distanceKm !== undefined && distanceKm !== null) {
      distance = Number(distanceKm);
      if (!Number.isFinite(distance) || distance <= 0 || distance > 2000) {
        return NextResponse.json(
          { error: 'La distancia debe estar entre 0 y 2000 km' },
          { status: 400 },
        );
      }
    }

    // Hora de suelta HH:mm (motor puro de velocidad como validador —
    // paridad exacta con el camino offline del sync)
    if (releaseTime !== undefined && releaseTime !== null && releaseTime !== '' && parseHHmm(releaseTime) === null) {
      return NextResponse.json(
        { error: 'La hora de suelta debe tener formato HH:mm' },
        { status: 400 },
      );
    }

    const round = await db.round.create({
      data: {
        userId,
        seasonId: seasonIdValue,
        number: roundNumber,
        date: roundDate,
        releasePoint:
          typeof releasePoint === 'string' && releasePoint.trim()
            ? releasePoint.trim().slice(0, 120)
            : null,
        distanceKm: distance,
        releaseTime:
          typeof releaseTime === 'string' && releaseTime.trim() ? releaseTime.trim() : null,
        notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null,
      },
    });

    return NextResponse.json(
      {
        ...round,
        date: round.date.toISOString(),
        createdAt: round.createdAt.toISOString(),
        updatedAt: round.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al crear la jornada' }, { status: 500 });
  }
}
