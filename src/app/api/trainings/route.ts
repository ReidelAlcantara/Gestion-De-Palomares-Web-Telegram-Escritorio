// ============================================
// API: /api/trainings — Entrenamientos (P3-5, V5 Fase D)
// ============================================
// GET  - Lista los entrenamientos del usuario con el grupo de
//        ejemplares que participó (pivote TrainingPigeon — mismo
//        patrón de pacientes de tratamientos: la fila viaja con
//        pigeonIds planos para el espejo offline).
// POST - Crea un entrenamiento con sus participantes (pigeonIds).
//        Cuota: Free 2 entrenamientos, Pro ilimitado.
// Offline (principio rector n.º 3): entrenamiento es ENTIDAD
// SINCRONIZADA — se registra sin red y sincroniza al reconectar. Esta
// ruta es el camino ONLINE del mismo contrato que usa el push.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';

// Sanidad del payload: un grupo de tirón real (mismo espíritu que el
// MAX_GROUP_SIZE de los protocolos de la Fase C)
const MAX_GROUP_SIZE = 200;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }

    const trainings = await db.training.findMany({
      where: { userId, deletedAt: null },
      orderBy: { date: 'desc' },
      take: 200,
      include: {
        pigeons: {
          include: { pigeon: { select: { id: true, name: true, color: true, sex: true, role: true, photo: true } } },
        },
      },
    });

    // pigeonIds planos en la fila (patrón del pull de tratamientos: el
    // cliente resuelve el grupo desde su espejo sin tabla extra)
    return NextResponse.json(
      trainings.map((t) => ({
        id: t.id,
        date: t.date.toISOString(),
        distanceKm: t.distanceKm,
        durationMin: t.durationMin,
        notes: t.notes,
        pigeonIds: t.pigeons.map((tp) => tp.pigeonId),
        pigeons: t.pigeons.map((tp) => tp.pigeon),
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
      })),
    );
  } catch (error) {
    console.error('Error al listar entrenamientos:', error);
    return NextResponse.json({ error: 'Error interno del servidor al listar entrenamientos' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y cuota ANTES de tocar el body
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase D (P3-5): entrenamientos «Free básico / Pro completo»
    const quotaDeny = await requireFreeTierQuota(userId, 'training');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const { date, distanceKm, durationMin, notes, pigeonIds } = body ?? {};

    if (!date) {
      return NextResponse.json({ error: 'La fecha del entrenamiento es obligatoria' }, { status: 400 });
    }
    const trainingDate = new Date(date);
    if (isNaN(trainingDate.getTime())) {
      return NextResponse.json({ error: 'Fecha de entrenamiento inválida' }, { status: 400 });
    }

    let distance: number | null = null;
    if (distanceKm !== undefined && distanceKm !== null) {
      distance = Number(distanceKm);
      if (!Number.isFinite(distance) || distance <= 0 || distance > 2000) {
        return NextResponse.json({ error: 'La distancia debe estar entre 0 y 2000 km' }, { status: 400 });
      }
    }
    let duration: number | null = null;
    if (durationMin !== undefined && durationMin !== null) {
      duration = Number(durationMin);
      if (!Number.isFinite(duration) || duration <= 0 || duration > 1440) {
        return NextResponse.json({ error: 'La duración debe estar entre 1 y 1440 minutos' }, { status: 400 });
      }
    }

    // Participantes (grupo del tirón): validados como del usuario y en
    // una sola transacción con el entrenamiento (atomicidad del efecto
    // completo — paridad con pacientes de tratamientos)
    const ids = Array.isArray(pigeonIds)
      ? pigeonIds.filter((p): p is string => typeof p === 'string' && p.length > 0)
      : [];
    if (ids.length > MAX_GROUP_SIZE) {
      return NextResponse.json({ error: `Máximo ${MAX_GROUP_SIZE} ejemplares por entrenamiento` }, { status: 400 });
    }
    if (ids.length > 0) {
      const owned = await db.pigeon.count({
        where: { id: { in: ids }, userId, deletedAt: null },
      });
      if (owned !== ids.length) {
        return NextResponse.json(
          { error: 'Alguno de los ejemplares no existe en tu palomar' },
          { status: 404 },
        );
      }
    }

    const training = await db.$transaction(async (tx) => {
      const row = await tx.training.create({
        data: {
          userId,
          date: trainingDate,
          distanceKm: distance,
          durationMin: duration,
          notes: typeof notes === 'string' && notes.trim() ? notes.trim().slice(0, 500) : null,
        },
      });
      if (ids.length > 0) {
        await tx.trainingPigeon.createMany({
          data: ids.map((pigeonId) => ({ trainingId: row.id, pigeonId })),
          // Idempotencia defensiva: el unique(trainingId,pigeonId) del
          // pivote protege duplicados en la misma tx
          skipDuplicates: true,
        });
      }
      return row;
    });

    return NextResponse.json(
      {
        ...training,
        date: training.date.toISOString(),
        pigeonIds: ids,
        createdAt: training.createdAt.toISOString(),
        updatedAt: training.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear entrenamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor al crear el entrenamiento' }, { status: 500 });
  }
}
