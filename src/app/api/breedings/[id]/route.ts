// ============================================
// API: /api/breedings/[id] - Detalle, Actualización y Eliminación de Reproducción
// ============================================
// GET    - Obtener detalle completo de una reproducción con todas sus relaciones
// PUT    - Actualizar datos de la reproducción (fechas, notas, corredores)
// DELETE - Marcar como FALLIDA (soft delete lógico)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';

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

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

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

    // v4.2.0 (auditoría A3): respetar las tumbas del sync en el detalle
    if (!breeding || (breeding.userId !== userId) || breeding.deletedAt) {
      return NextResponse.json({ error: 'Reproducción no encontrada o no tienes permiso' }, { status: 404 });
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

    // Verificar que la reproducción existe y pertenece al usuario
    // v4.3.13 (P1-11, verificación externa 2026-11-24): tumba → 404 en
    // PUT también (el GET ya lo hacía)
    const existing = await db.breeding.findUnique({ where: { id } });
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json({ error: 'Reproducción no encontrada o no tienes permiso para editarla' }, { status: 404 });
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
    }
    // v4.3.1 (hallazgo del informe): el orden de estos handlers
    // permitía (a) IDs de adoptivos IGUALES a los biológicos o entre
    // sí, (b) adoptivos INACTIVOS, y (c) que un body {useFosters:false,
    // fosterMaleId:'x'} re-seteara los IDs DESPUÉS de la limpieza,
    // dejando useFosters:false con IDs activos. Ahora: validación
    // completa de cada adoptivo (propiedad + sexo + ACTIVE) y la
    // limpieza de IDs se aplica al FINAL si useFosters termina false.
    if (body.fosterMaleId !== undefined) {
      if (body.fosterMaleId) {
        const fm = await db.pigeon.findUnique({ where: { id: body.fosterMaleId } });
        if (!fm || (fm.userId !== userId)) return NextResponse.json({ error: 'Macho corredor no encontrado o sin permiso' }, { status: 404 });
        // v4.3.1: corredor debe ser macho y estar activo (paridad con POST)
        if (fm.sex !== 'MALE') return NextResponse.json({ error: 'El padre adoptivo debe ser un macho' }, { status: 400 });
        if (fm.status !== 'ACTIVE' || fm.deletedAt) return NextResponse.json({ error: 'El padre adoptivo no está activo' }, { status: 400 });
      }
      updateData.fosterMaleId = body.fosterMaleId || null;
    }
    if (body.fosterFemaleId !== undefined) {
      if (body.fosterFemaleId) {
        const ff = await db.pigeon.findUnique({ where: { id: body.fosterFemaleId } });
        if (!ff || (ff.userId !== userId)) return NextResponse.json({ error: 'Hembra corredora no encontrada o sin permiso' }, { status: 404 });
        // v4.3.1: corredora debe ser hembra y estar activa (paridad con POST)
        if (ff.sex !== 'FEMALE') return NextResponse.json({ error: 'La madre adoptiva debe ser una hembra' }, { status: 400 });
        if (ff.status !== 'ACTIVE' || ff.deletedAt) return NextResponse.json({ error: 'La madre adoptiva no está activa' }, { status: 400 });
      }
      updateData.fosterFemaleId = body.fosterFemaleId || null;
    }
    // v4.3.1: adoptivos ≠ biológicos y ≠ entre sí (sin ciclos de
    // parentesco sin sentido biológico)
    {
      const finalFosterMale = updateData.fosterMaleId !== undefined ? updateData.fosterMaleId : existing.fosterMaleId;
      const finalFosterFemale = updateData.fosterFemaleId !== undefined ? updateData.fosterFemaleId : existing.fosterFemaleId;
      if (finalFosterMale && (finalFosterMale === existing.maleId || finalFosterMale === existing.femaleId)) {
        return NextResponse.json({ error: 'El padre adoptivo no puede ser un padre biológico' }, { status: 400 });
      }
      if (finalFosterFemale && (finalFosterFemale === existing.maleId || finalFosterFemale === existing.femaleId)) {
        return NextResponse.json({ error: 'La madre adoptiva no puede ser una madre biológica' }, { status: 400 });
      }
      if (finalFosterMale && finalFosterFemale && finalFosterMale === finalFosterFemale) {
        return NextResponse.json({ error: 'El padre y la madre adoptiva no pueden ser la misma paloma' }, { status: 400 });
      }
      // useFosters final en false → limpiar los IDs de adoptivos (la
      // limpieza vive AQUÍ, después de que los handlers hayan podido
      // setearlos: antes un {useFosters:false, fosterMaleId} dejaba
      // useFosters:false CON IDs establecidos)
      const finalUseFosters = updateData.useFosters !== undefined ? updateData.useFosters : existing.useFosters;
      if (finalUseFosters === false || finalUseFosters === undefined) {
        if (finalUseFosters === false) {
          updateData.fosterMaleId = null;
          updateData.fosterFemaleId = null;
        }
      }
    }

    // Recalcular fecha esperada de eclosión si se actualizan las fechas
    // de huevos. v4.2.0 (auditoría B11): secondEggDate: null debe LIMPIAR
    // la eclosión esperada (antes se recalculaba desde el valor previo
    // y quedaba huérfano/stale — el camino sync ya lo hacía bien)
    const newSecondEgg = body.secondEggDate === undefined
      ? existing.secondEggDate
      : body.secondEggDate
        ? new Date(body.secondEggDate)
        : null;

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

    const breeding = await db.breeding.findUnique({ where: { id } });
    // v4.3.14 (P1-11, 3ª verificación): tumba → 404 también en DELETE
    if (!breeding || (breeding.userId !== userId) || breeding.deletedAt) {
      return NextResponse.json({ error: 'Reproducción no encontrada o no tienes permiso para marcarla como fallida' }, { status: 404 });
    }

    if (breeding.state === 'COMPLETED' || breeding.state === 'FAILED') {
      return NextResponse.json(
        { error: 'La reproducción ya está completada o fallida' },
        { status: 400 }
      );
    }

    // Leer el motivo del body de la petición
    let failedReason: string | undefined;
    try {
      const body = await request.json();
      failedReason = body.failedReason?.trim() || undefined;
    } catch {
      // Sin body, sin motivo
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
        summary: `Reproducción fallida`,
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
