// ============================================
// API: /api/rounds/[id] — Detalle, edición, cierre y baja de jornada (P3-2)
// ============================================
// GET    - Ficha de la jornada con sus capturas + velocidad de cada
//          una (motor puro compartido con el cliente) y mini-ranking
//          de velocidad de la jornada.
// PUT    - Edita jornada (número/fecha/suelta/distancia/hora/notas).
// DELETE - Soft delete (tumba para el pull delta). Las capturas quedan
//          «sueltas» por el FK SET NULL: ninguna se pierde (van a la
//          temporada por omisión) — compatibilidad v4 intacta.
// PATCH  - Cierre/apertura de la jornada { status: 'CLOSED' | 'OPEN' }:
//          el CICLO de la jornada (abrir → capturar → cerrar) completo
//          online; offline corre por el sync update del mismo campo.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { computeVelocityMPerMin, aggregateVelocity } from '@/lib/speed';
import { parseHHmm } from '@/lib/speed';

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

    const round = await db.round.findFirst({ where: { id, userId, deletedAt: null } });
    if (!round) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    const captures = await db.capture.findMany({
      where: { userId, deletedAt: null, roundId: id },
      orderBy: [{ captureDate: 'desc' }, { id: 'desc' }],
      include: {
        capturerPigeon: { select: { id: true, name: true, color: true, role: true, sex: true, photo: true, status: true } },
      },
      take: 200,
    });

    // Velocidad de cada captura con el MOTOR PURO (misma fórmula que
    // computa el cliente offline sobre el espejo — cero deriva)
    const capturesWithVelocity = captures.map((c) => ({
      id: c.id,
      capturerPigeonId: c.capturerPigeonId,
      capturerPigeon: c.capturerPigeon,
      capturedName: c.capturedName,
      ringNumber: c.ringNumber,
      capturedColor: c.capturedColor,
      capturedSex: c.capturedSex,
      captureDate: c.captureDate.toISOString(),
      captureTime: c.captureTime,
      weatherConditions: c.weatherConditions,
      rival: c.rival,
      windDirection: c.windDirection,
      windSpeedKmh: c.windSpeedKmh,
      temperatureC: c.temperatureC,
      observations: c.observations,
      velocity: computeVelocityMPerMin(round.distanceKm, round.releaseTime, c.captureTime),
    }));

    // Mini-ranking de la jornada por seductor (promedio y mejor marca)
    const byCaptor = new Map<string, { name: string; velocities: Array<number | null>; captures: number }>();
    for (const c of capturesWithVelocity) {
      const entry =
        byCaptor.get(c.capturerPigeonId) ??
        { name: c.capturerPigeon?.name ?? '—', velocities: [], captures: 0 };
      entry.captures += 1;
      entry.velocities.push(c.velocity);
      byCaptor.set(c.capturerPigeonId, entry);
    }
    const ranking = [...byCaptor.entries()]
      .map(([pigeonId, v]) => {
        const { avg, best } = aggregateVelocity(v.velocities);
        return { pigeonId, name: v.name, captures: v.captures, avgVelocity: avg, bestVelocity: best };
      })
      .sort((a, b) => {
        if (a.avgVelocity !== null && b.avgVelocity !== null) return b.avgVelocity - a.avgVelocity;
        if (a.avgVelocity !== null) return -1;
        if (b.avgVelocity !== null) return 1;
        return b.captures - a.captures;
      });

    return NextResponse.json({
      round: {
        ...round,
        date: round.date.toISOString(),
        createdAt: round.createdAt.toISOString(),
        updatedAt: round.updatedAt.toISOString(),
      },
      captures: capturesWithVelocity,
      ranking,
    });
  } catch (error) {
    console.error('Error al obtener jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al obtener la jornada' }, { status: 500 });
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

    const existing = await db.round.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const data: Record<string, unknown> = {};

    if (body?.number !== undefined) {
      const n = Number(body.number);
      if (!Number.isInteger(n) || n < 1 || n > 999) {
        return NextResponse.json({ error: 'Número de jornada inválido' }, { status: 400 });
      }
      data.number = n;
    }
    if (body?.date !== undefined) {
      const d = new Date(body.date);
      if (isNaN(d.getTime())) {
        return NextResponse.json({ error: 'Fecha de jornada inválida' }, { status: 400 });
      }
      data.date = d;
    }
    if (body?.releasePoint !== undefined) {
      data.releasePoint =
        typeof body.releasePoint === 'string' && body.releasePoint.trim()
          ? body.releasePoint.trim().slice(0, 120)
          : null;
    }
    if (body?.distanceKm !== undefined) {
      if (body.distanceKm === null) {
        data.distanceKm = null;
      } else {
        const km = Number(body.distanceKm);
        if (!Number.isFinite(km) || km <= 0 || km > 2000) {
          return NextResponse.json({ error: 'La distancia debe estar entre 0 y 2000 km' }, { status: 400 });
        }
        data.distanceKm = km;
      }
    }
    if (body?.releaseTime !== undefined) {
      if (body.releaseTime === null || body.releaseTime === '') {
        data.releaseTime = null;
      } else if (parseHHmm(body.releaseTime) === null) {
        return NextResponse.json({ error: 'La hora de suelta debe tener formato HH:mm' }, { status: 400 });
      } else {
        data.releaseTime = String(body.releaseTime).trim();
      }
    }
    if (body?.notes !== undefined) {
      data.notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;
    }

    const round = await db.round.update({ where: { id }, data });
    return NextResponse.json({
      ...round,
      date: round.date.toISOString(),
      createdAt: round.createdAt.toISOString(),
      updatedAt: round.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al editar jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al editar la jornada' }, { status: 500 });
  }
}

// PATCH — cierre/apertura de la jornada (ciclo de la jornada, P3-2):
// el camino online del mismo campo que sincroniza offline por push.
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;

    const existing = await db.round.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const status = body?.status;
    if (status !== 'OPEN' && status !== 'CLOSED') {
      return NextResponse.json({ error: "El estado de la jornada debe ser 'OPEN' o 'CLOSED'" }, { status: 400 });
    }

    const round = await db.round.update({ where: { id }, data: { status } });
    return NextResponse.json({
      ...round,
      date: round.date.toISOString(),
      createdAt: round.createdAt.toISOString(),
      updatedAt: round.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al cambiar el estado de la jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al cambiar el estado' }, { status: 500 });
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

    const existing = await db.round.findFirst({ where: { id, userId } });
    if (!existing) {
      return NextResponse.json({ error: 'Jornada no encontrada' }, { status: 404 });
    }

    // Soft delete (tumba): el pull delta replica la baja a los otros
    // dispositivos. Las capturas de la jornada quedan sueltas (FK SET
    // NULL → temporada por omisión): NINGUNA captura se pierde.
    await db.round.update({ where: { id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error al eliminar jornada:', error);
    return NextResponse.json({ error: 'Error interno del servidor al eliminar la jornada' }, { status: 500 });
  }
}
