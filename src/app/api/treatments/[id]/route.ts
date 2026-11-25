// ============================================
// API: /api/treatments/[id] - Detalle, Actualización y Completar Tratamiento
// ============================================
// GET    - Obtener detalle completo con palomas asociadas
// PUT    - Actualizar datos del tratamiento
// PATCH  - Marcar como completado (cambiar endDate a hoy)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';
import { cancelTreatmentPlans } from '@/lib/notifications';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const treatment = await db.treatment.findUnique({
      where: { id },
      include: {
        treatmentPigeons: {
          include: {
            pigeon: {
              select: { id: true, name: true, color: true, sex: true, role: true, status: true, photo: true },
            },
          },
        },
      },
    });

    // v4.2.0 (auditoría A2): respetar las tumbas del sync también en
    // el detalle (un id borrado offline debe dar 404, no "revivir")
    if (!treatment || (treatment.userId !== userId) || treatment.deletedAt) {
      return NextResponse.json({ error: 'Tratamiento no encontrado o no tienes permiso' }, { status: 404 });
    }

    const today = new Date();
    const start = new Date(treatment.startDate);
    const end = new Date(treatment.endDate);
    const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    const elapsedDays = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    const progress = Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100)));
    const isActive = today >= start && today <= end;

    return NextResponse.json({
      id: treatment.id,
      disease: treatment.disease,
      medication: treatment.medication,
      dosage: treatment.dosage,
      frequency: treatment.frequency,
      startDate: treatment.startDate.toISOString(),
      endDate: treatment.endDate.toISOString(),
      duration: treatment.duration,
      veterinarian: treatment.veterinarian,
      observations: treatment.observations,
      isAllLoft: treatment.isAllLoft,
      createdAt: treatment.createdAt.toISOString(),
      updatedAt: treatment.updatedAt.toISOString(),
      progress,
      isActive,
      pigeonCount: treatment.isAllLoft ? -1 : treatment.treatmentPigeons.length,
      pigeons: treatment.treatmentPigeons.map((tp) => ({
        id: tp.pigeon.id,
        name: tp.pigeon.name,
        color: tp.pigeon.color,
        sex: tp.pigeon.sex,
        role: tp.pigeon.role,
        status: tp.pigeon.status,
        photo: tp.pigeon.photo,
      })),
    });
  } catch (error) {
    console.error('Error al obtener detalle de tratamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

// ============================================
// PUT /api/treatments/[id] - Actualizar tratamiento
// ============================================
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const existing = await db.treatment.findUnique({ where: { id } });
    // v4.3.14 (P1-11, 3ª verificación): tumba → 404 también en PUT
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json({ error: 'Tratamiento no encontrado o no tienes permiso para editarlo' }, { status: 404 });
    }

    const updateData: Record<string, unknown> = {};

    if (body.disease !== undefined) updateData.disease = body.disease.trim();
    if (body.medication !== undefined) updateData.medication = body.medication.trim();
    if (body.dosage !== undefined) updateData.dosage = body.dosage.trim();
    if (body.frequency !== undefined) updateData.frequency = body.frequency.trim();
    if (body.veterinarian !== undefined) updateData.veterinarian = body.veterinarian?.trim() || null;
    if (body.observations !== undefined) updateData.observations = body.observations?.trim() || null;

    if (body.startDate !== undefined) updateData.startDate = new Date(body.startDate);
    if (body.endDate !== undefined) updateData.endDate = new Date(body.endDate);

    // Recalcular duración si cambian las fechas
    const newStart = body.startDate ? new Date(body.startDate) : existing.startDate;
    const newEnd = body.endDate ? new Date(body.endDate) : existing.endDate;
    if (newStart > newEnd) {
      return NextResponse.json({ error: 'La fecha de inicio debe ser anterior a la de fin' }, { status: 400 });
    }
    updateData.duration = Math.max(1, Math.ceil((newEnd.getTime() - newStart.getTime()) / (1000 * 60 * 60 * 24)));

    const updated = await db.treatment.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({
      ...updated,
      startDate: updated.startDate.toISOString(),
      endDate: updated.endDate.toISOString(),
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al actualizar tratamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

// ============================================
// PATCH /api/treatments/[id] - Marcar como completado
// Cambia la endDate a la fecha actual para finalizar
// el tratamiento prematuramente.
// ============================================
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { action } = body;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    if (action === 'complete') {
      const existing = await db.treatment.findUnique({ where: { id } });
      // v4.3.14 (P1-11): tumba → 404 también en PATCH complete
      if (!existing || (existing.userId !== userId) || existing.deletedAt) {
        return NextResponse.json({ error: 'Tratamiento no encontrado o no tienes permiso' }, { status: 404 });
      }

      const today = new Date();

      // Solo completar si sigue activo
      if (today > existing.endDate) {
        return NextResponse.json(
          { error: 'El tratamiento ya ha finalizado según la fecha programada' },
          { status: 400 }
        );
      }

      const updated = await db.treatment.update({
        where: { id },
        data: {
          endDate: today,
          duration: Math.max(1, Math.ceil((today.getTime() - existing.startDate.getTime()) / (1000 * 60 * 60 * 24))),
        },
      });

      // Registrar en historial de las palomas del tratamiento
      const pigeonLinks = await db.treatmentPigeon.findMany({
        where: { treatmentId: id },
        select: { pigeonId: true },
      });

      if (existing.isAllLoft) {
        const activePigeons = await db.pigeon.findMany({ 
          where: { 
            deletedAt: null,
            status: 'ACTIVE',
            userId, // filtro estricto por usuario (Fase 0)
          }, 
          select: { id: true } 
        });
        await db.pigeonProfileHistory.createMany({
          data: activePigeons.map((p) => ({
            pigeonId: p.id,
            module: 'TREATMENT',
            action: 'UPDATED',
            summary: `Tratamiento de ${existing.disease} completado`,
            relatedId: id,
          })),
        });
      } else if (pigeonLinks.length > 0) {
        await db.pigeonProfileHistory.createMany({
          data: pigeonLinks.map((pl) => ({
            pigeonId: pl.pigeonId,
            module: 'TREATMENT',
            action: 'UPDATED',
            summary: `Tratamiento de ${existing.disease} completado`,
            relatedId: id,
          })),
        });
      }

      // Cancelar planes y notificaciones pendientes posteriores a hoy
      // (ya no tiene sentido enviar recordatorios de un tratamiento completado)
      try {
        await cancelTreatmentPlans(id);
      } catch (cancelError) {
        console.error('Error cancelando TreatmentPlans (no bloqueante):', cancelError);
      }

      return NextResponse.json({
        id: updated.id,
        endDate: updated.endDate.toISOString(),
        duration: updated.duration,
        message: 'Tratamiento marcado como completado',
      });
    }

    return NextResponse.json({ error: 'Acción no reconocida. Use "complete"' }, { status: 400 });
  } catch (error) {
    console.error('Error al completar tratamiento:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
