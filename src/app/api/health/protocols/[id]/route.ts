// ============================================
// API: /api/health/protocols/[id] — Editar / pausar / eliminar plan (P2-1)
// ============================================
// PATCH  - Edita el plan preventivo (nombre, dosis, periodicidad, ancla,
//          ámbito, retirada, notas) y conmuta active (pausar/reanudar).
//          Pausar NO borra historia: el calendario lo conserva inactivo.
//          Reanudar en Free respeta la cuota de 1 plan ACTIVO.
// DELETE - Baja lógica (soft delete no aplica: el plan no se sincroniza
//          offline; se borra físicamente porque sus recordatorios
//          pendientes se cancelan en la misma operación).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';
import { computeOccurrences, occurrenceKey, reminderScheduledAt, MATERIALIZATION_HORIZON_DAYS } from '@/lib/health-protocols';
import { withdrawalDaysFor } from '@/lib/vademecum';
import type { Prisma } from '@/generated/prisma/client';

const MAX_GROUP_SIZE = 200;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const protocol = await db.healthProtocol.findUnique({ where: { id } });
    if (!protocol || protocol.userId !== userId) {
      return NextResponse.json({ error: 'Plan preventivo no encontrado' }, { status: 404 });
    }

    const body = await request.json();
    const { name, medication, dosage, intervalDays, anchorDate, isAllLoft, pigeonIds, withdrawalDays, notes, active } = body;

    // Cambios de campo con validación individual (solo los presentes)
    const data: Prisma.HealthProtocolUpdateInput = {};

    if (name !== undefined) {
      if (!String(name).trim())
        return NextResponse.json({ error: 'El nombre no puede quedar vacío' }, { status: 400 });
      data.name = String(name).trim();
    }
    if (medication !== undefined) {
      if (!String(medication).trim())
        return NextResponse.json({ error: 'El medicamento no puede quedar vacío' }, { status: 400 });
      data.medication = String(medication).trim();
    }
    if (dosage !== undefined) data.dosage = String(dosage).trim() || null;
    if (notes !== undefined) data.notes = String(notes).trim() || null;
    if (intervalDays !== undefined) {
      const interval = Number(intervalDays);
      if (!Number.isFinite(interval) || interval < 1 || interval > 3650) {
        return NextResponse.json(
          { error: 'La periodicidad debe ser entre 1 y 3650 días' },
          { status: 400 },
        );
      }
      data.intervalDays = Math.floor(interval);
    }
    if (anchorDate !== undefined) {
      const anchor = new Date(String(anchorDate));
      if (Number.isNaN(anchor.getTime())) {
        return NextResponse.json({ error: 'La fecha de referencia no es válida' }, { status: 400 });
      }
      data.anchorDate = anchor;
    }
    if (withdrawalDays !== undefined) {
      const days = Number(withdrawalDays);
      data.withdrawalDays = Number.isFinite(days)
        ? Math.min(Math.max(Math.floor(days), 0), 90)
        : withdrawalDaysFor(String(data.medication ?? protocol.medication));
    }
    if (isAllLoft !== undefined) data.isAllLoft = !!isAllLoft;

    // Cambio de ámbito con grupo: validar propiedad de los ejemplares
    let newGroupIds: string[] | null = null;
    if (isAllLoft === false) {
      if (!Array.isArray(pigeonIds) || pigeonIds.length === 0) {
        return NextResponse.json(
          { error: 'Selecciona al menos una paloma o marca "Todo el palomar"' },
          { status: 400 },
        );
      }
      newGroupIds = [...new Set(pigeonIds as string[])];
      if (newGroupIds.length > MAX_GROUP_SIZE) {
        return NextResponse.json(
          { error: `El grupo no puede superar ${MAX_GROUP_SIZE} ejemplares` },
          { status: 400 },
        );
      }
      const owned = await db.pigeon.count({
        where: { id: { in: newGroupIds }, userId, deletedAt: null },
      });
      if (owned !== newGroupIds.length) {
        return NextResponse.json(
          { error: 'Una o más palomas no pertenecen a tu palomar' },
          { status: 404 },
        );
      }
    }

    // Reanudar (active=true) en plan pausado respeta la cuota Free de
    // 1 ACTIVO: el guard cuenta activos; si ya hay otro activo, 402.
    const reactivating = active === true && protocol.active === false;
    if (reactivating) {
      const quotaDeny = await requireFreeTierQuota(userId, 'healthProtocol');
      if (quotaDeny) return quotaDeny;
    }
    if (active !== undefined) data.active = !!active;

    const updated = await db.$transaction(async (tx) => {
      const row = await tx.healthProtocol.update({ where: { id }, data });
      // Reemplazo del grupo (solo si el cuerpo lo pide explícitamente)
      if (newGroupIds !== null || isAllLoft === true) {
        await tx.healthProtocolPigeon.deleteMany({ where: { protocolId: id } });
        if (newGroupIds && newGroupIds.length > 0) {
          await tx.healthProtocolPigeon.createMany({
            data: newGroupIds.map((pigeonId) => ({ protocolId: id, pigeonId })),
          });
        }
      }
      return row;
    });

    // Re-materializar recordatorios del horizonte tras el cambio: la
    // edición puede mover la próxima cita. Los recordatorios YA enviados
    // no se tocan (historia); los PENDING con clave antigua de este plan
    // se cancelan y se crean los nuevos (la clave lleva la fecha de la
    // ocurrencia, así que un cambio de periodicidad no colisiona).
    if (updated.active) {
      try {
        await db.notification.updateMany({
          where: { userId, relatedId: { startsWith: `protocol:${id}:` }, status: 'PENDING' },
          data: { status: 'CANCELLED' },
        });
        const upcoming = computeOccurrences(
          updated.anchorDate,
          updated.intervalDays,
          new Date(),
          MATERIALIZATION_HORIZON_DAYS,
          0,
        ).filter((d) => d.getTime() > Date.now());
        for (const occurrence of upcoming) {
          const relatedId = occurrenceKey(updated.id, occurrence);
          const existing = await db.notification.findFirst({
            where: { relatedId },
            select: { id: true },
          });
          if (existing) continue;
          await db.notification.create({
            data: {
              userId,
              type: 'HEALTH_PROTOCOL',
              title: `🗓️ Calendario sanitario: ${updated.name}`,
              body:
                `Aplicación programada de ${updated.medication}` +
                (updated.dosage ? ` (${updated.dosage})` : '') +
                (updated.isAllLoft ? ' para todo el palomar.' : ' para el grupo del plan.') +
                ' Registra el tratamiento al aplicarlo.',
              actionUrl: null,
              relatedId,
              scheduledAt: reminderScheduledAt(occurrence),
              status: 'PENDING',
            },
          });
        }
      } catch (reminderError) {
        // No bloqueante: el tick de 15 min repara el calendario solo.
        console.error('Error re-materializando recordatorios (no bloqueante):', reminderError);
      }
    }

    return NextResponse.json({
      ...updated,
      anchorDate: updated.anchorDate.toISOString(),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al editar protocolo sanitario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al editar el protocolo' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const protocol = await db.healthProtocol.findUnique({ where: { id } });
    if (!protocol || protocol.userId !== userId) {
      return NextResponse.json({ error: 'Plan preventivo no encontrado' }, { status: 404 });
    }

    // Borrado físico del plan + CANCELLED de sus recordatorios PENDING
    // (los enviados son historia de notificación y se conservan).
    await db.$transaction(async (tx) => {
      await tx.notification.updateMany({
        where: { userId, relatedId: { startsWith: `protocol:${id}:` }, status: 'PENDING' },
        data: { status: 'CANCELLED' },
      });
      await tx.healthProtocol.delete({ where: { id } });
    });

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error al eliminar protocolo sanitario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al eliminar el protocolo' },
      { status: 500 },
    );
  }
}
