// ============================================
// API: /api/breedings/[id] - Detalle, Actualización y Eliminación de Reproducción
// ============================================
// GET    - Obtener detalle completo de una reproducción con todas sus relaciones
// PUT    - Actualizar datos de la reproducción (fechas, notas, corredores)
// DELETE - Marcar como FALLIDA (soft delete lógico)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

// ============================================
// GET /api/breedings/[id] - Detalle completo
// Incluye: male, female, fosterMale, fosterFemale, chicks con edad calculada
// ============================================
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    const breeding = await db.breeding.findUnique({
      where: { id },
      include: {
        male: { select: { id: true, name: true, color: true, sex: true, role: true, birthDate: true, status: true, photo: true } },
        female: { select: { id: true, name: true, color: true, sex: true, role: true, birthDate: true, status: true, photo: true } },
        fosterMale: { select: { id: true, name: true, color: true, sex: true, role: true } },
        fosterFemale: { select: { id: true, name: true, color: true, sex: true, role: true } },
        chicks: {
          select: {
            id: true, name: true, color: true, sex: true, role: true,
            birthDate: true, status: true, photo: true, createdAt: true,
          },
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    if (!breeding) {
      return NextResponse.json({ error: 'Reproducción no encontrada' }, { status: 404 });
    }

    // Importar calculateAge dinámicamente para no importar en ámbito superior
    const { calculateAge } = await import('@/lib/age-calculator');

    return NextResponse.json({
      id: breeding.id,
      maleId: breeding.maleId,
      femaleId: breeding.femaleId,
      firstEggDate: breeding.firstEggDate?.toISOString() ?? null,
      secondEggDate: breeding.secondEggDate?.toISOString() ?? null,
      expectedHatchDate: breeding.expectedHatchDate?.toISOString() ?? null,
      useFosters: breeding.useFosters,
      fosterMaleId: breeding.fosterMaleId,
      fosterFemaleId: breeding.fosterFemaleId,
      state: breeding.state,
      notes: breeding.notes,
      failedReason: breeding.failedReason,
      createdAt: breeding.createdAt.toISOString(),
      updatedAt: breeding.updatedAt.toISOString(),
      male: breeding.male,
      female: breeding.female,
      fosterMale: breeding.fosterMale,
      fosterFemale: breeding.fosterFemale,
      chickCount: breeding.chicks.length,
      chicks: breeding.chicks.map((c) => ({
        ...c,
        birthDate: c.birthDate?.toISOString() ?? null,
        age: c.birthDate ? calculateAge(new Date(c.birthDate)) : null,
        createdAt: c.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Error al obtener detalle de reproducción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ============================================
// PUT /api/breedings/[id] - Actualizar reproducción
// Campos editables:
//   - firstEggDate, secondEggDate → recalcula expectedHatchDate
//   - useFosters, fosterMaleId, fosterFemaleId
//   - notes
// ============================================
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();

    // Verificar que la reproducción existe
    const existing = await db.breeding.findUnique({ where: { id } });
    if (!existing) {
      return NextResponse.json({ error: 'Reproducción no encontrada' }, { status: 404 });
    }

    // No permitir editar reproducciones completadas o fallidas
    if (existing.state === 'COMPLETED' || existing.state === 'FAILED') {
      return NextResponse.json(
        { error: 'No se puede editar una reproducción completada o fallida' },
        { status: 400 }
      );
    }

    // Construir datos de actualización
    const updateData: Record<string, unknown> = {};

    if (body.firstEggDate !== undefined) {
      updateData.firstEggDate = body.firstEggDate ? new Date(body.firstEggDate) : null;
    }
    if (body.secondEggDate !== undefined) {
      updateData.secondEggDate = body.secondEggDate ? new Date(body.secondEggDate) : null;
    }
    if (body.notes !== undefined) {
      updateData.notes = body.notes?.trim() || null;
    }
    if (body.useFosters !== undefined) {
      updateData.useFosters = !!body.useFosters;
      if (!body.useFosters) {
        // Si se desactivan corredores, limpiar sus IDs
        updateData.fosterMaleId = null;
        updateData.fosterFemaleId = null;
      }
    }
    if (body.fosterMaleId !== undefined) {
      updateData.fosterMaleId = body.fosterMaleId || null;
    }
    if (body.fosterFemaleId !== undefined) {
      updateData.fosterFemaleId = body.fosterFemaleId || null;
    }

    // Recalcular fecha esperada de eclosión si se actualizan las fechas de huevos
    const newSecondEgg = body.secondEggDate !== undefined
      ? (body.secondEggDate ? new Date(body.secondEggDate) : existing.secondEggDate)
      : existing.secondEggDate;

    if (newSecondEgg) {
      updateData.expectedHatchDate = new Date(newSecondEgg.getTime() + 17 * 24 * 60 * 60 * 1000);
    } else {
      updateData.expectedHatchDate = null;
    }

    // Actualizar estado si se proporcionan fechas de huevos y estaba en CROSS_REGISTERED
    const newState = body.firstEggDate || body.secondEggDate || existing.firstEggDate || existing.secondEggDate;
    if (existing.state === 'CROSS_REGISTERED' && newState) {
      updateData.state = 'EGGS_LAID';
    }

    const updated = await db.breeding.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({
      id: updated.id,
      ...updated,
      firstEggDate: updated.firstEggDate?.toISOString() ?? null,
      secondEggDate: updated.secondEggDate?.toISOString() ?? null,
      expectedHatchDate: updated.expectedHatchDate?.toISOString() ?? null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al actualizar reproducción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al actualizar' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE /api/breedings/[id] - Marcar como FALLIDA
// No elimina realmente, solo cambia el estado a FAILED
// y opcionalmente guarda el motivo de la falla.
// ============================================
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Leer el motivo del body de la petición
    let failedReason: string | undefined;
    try {
      const body = await request.json();
      failedReason = body.failedReason?.trim() || undefined;
    } catch {
      // Sin body, sin motivo
    }

    const breeding = await db.breeding.findUnique({ where: { id } });
    if (!breeding) {
      return NextResponse.json({ error: 'Reproducción no encontrada' }, { status: 404 });
    }

    if (breeding.state === 'COMPLETED' || breeding.state === 'FAILED') {
      return NextResponse.json(
        { error: 'La reproducción ya está completada o fallida' },
        { status: 400 }
      );
    }

    // Marcar como fallida
    const updated = await db.breeding.update({
      where: { id },
      data: {
        state: 'FAILED',
        failedReason: failedReason || 'Reproducción marcada como fallida',
      },
    });

    // Registrar en historial de perfiles del macho y hembra
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId: breeding.maleId,
        module: 'BREEDING',
        action: 'DELETED',
        summary: `Reproducción con fallida`,
        relatedId: id,
      },
    });
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId: breeding.femaleId,
        module: 'BREEDING',
        action: 'DELETED',
        summary: `Reproducción fallida`,
        relatedId: id,
      },
    });

    return NextResponse.json({
      id: updated.id,
      state: updated.state,
      message: 'Reproducción marcada como fallida',
    });
  } catch (error) {
    console.error('Error al eliminar reproducción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
