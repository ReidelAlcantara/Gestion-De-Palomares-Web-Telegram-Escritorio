// ============================================
// API: /api/trainings/[id] — Edición y baja de entrenamiento (P3-5)
// ============================================
// PUT    - Edita fecha/distancia/duración/notas/participantes (el
//          grupo se REEMPLAZA — paridad con la edición de pacientes de
//          tratamientos: la lista del body es la verdad).
// DELETE - Soft delete (tumba para el pull delta del sync).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

const MAX_GROUP_SIZE = 200;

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

    const existing = await db.training.findFirst({ where: { id, userId, deletedAt: null } });
    if (!existing) {
      return NextResponse.json({ error: 'Entrenamiento no encontrado' }, { status: 404 });
    }

    const body = await request.json();
    const data: Record<string, unknown> = {};

    if (body?.date !== undefined) {
      const d = new Date(body.date);
      if (isNaN(d.getTime())) {
        return NextResponse.json({ error: 'Fecha de entrenamiento inválida' }, { status: 400 });
      }
      data.date = d;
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
    if (body?.durationMin !== undefined) {
      if (body.durationMin === null) {
        data.durationMin = null;
      } else {
        const min = Number(body.durationMin);
        if (!Number.isFinite(min) || min <= 0 || min > 1440) {
          return NextResponse.json({ error: 'La duración debe estar entre 1 y 1440 minutos' }, { status: 400 });
        }
        data.durationMin = min;
      }
    }
    if (body?.notes !== undefined) {
      data.notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;
    }

    // Participantes: la lista del body REEMPLAZA al grupo (misma
    // semántica de la edición de pacientes de tratamientos). Sin
    // pigeonIds en el body, el grupo queda intacto.
    let newPigeonIds: string[] | null = null;
    if (body?.pigeonIds !== undefined) {
      const ids = Array.isArray(body.pigeonIds)
        ? body.pigeonIds.filter((p): p is string => typeof p === 'string' && p.length > 0)
        : [];
      if (ids.length > MAX_GROUP_SIZE) {
        return NextResponse.json({ error: `Máximo ${MAX_GROUP_SIZE} ejemplares` }, { status: 400 });
      }
      if (ids.length > 0) {
        const owned = await db.pigeon.count({ where: { id: { in: ids }, userId, deletedAt: null } });
        if (owned !== ids.length) {
          return NextResponse.json({ error: 'Alguno de los ejemplares no existe en tu palomar' }, { status: 404 });
        }
      }
      newPigeonIds = ids;
    }

    const training = await db.$transaction(async (tx) => {
      const row = await tx.training.update({ where: { id }, data });
      if (newPigeonIds !== null) {
        // Reemplazo completo del grupo dentro de la MISMA transacción:
        // o queda el grupo nuevo o el viejo — nunca un híbrido
        await tx.trainingPigeon.deleteMany({ where: { trainingId: id } });
        if (newPigeonIds.length > 0) {
          await tx.trainingPigeon.createMany({
            data: newPigeonIds.map((pigeonId) => ({ trainingId: id, pigeonId })),
            skipDuplicates: true,
          });
        }
      }
      return row;
    });

    return NextResponse.json({
      ...training,
      date: training.date.toISOString(),
      pigeonIds: newPigeonIds ?? undefined,
      createdAt: training.createdAt.toISOString(),
      updatedAt: training.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al editar entrenamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor al editar el entrenamiento' }, { status: 500 });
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

    const existing = await db.training.findFirst({ where: { id, userId } });
    if (!existing) {
      return NextResponse.json({ error: 'Entrenamiento no encontrado' }, { status: 404 });
    }

    // Soft delete (tumba): el pull delta replica la baja. El pivote
    // (participantes) se conserva — el historial del entrenamiento
    // sigue legible y la re-creación desde otro dispositivo es limpio.
    await db.training.update({ where: { id }, data: { deletedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error al eliminar entrenamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor al eliminar el entrenamiento' }, { status: 500 });
  }
}
