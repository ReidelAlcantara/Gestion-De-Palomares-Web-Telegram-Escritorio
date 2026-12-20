// ============================================
// API: /api/pigeons/[id] - Detalle, Actualización y Eliminación
// ============================================
// GET    - Obtener una paloma por ID con todas sus relaciones
//          (madre, padre, historial de perfil). Incluye edad calculada.
// PUT    - Actualizar datos de una paloma existente.
//          CRÍTICO: Verifica restricciones de edición condicional
//          (colorEditableAt, sexEditableAt, roleEditableAt) antes de
//          permitir cambios en campos restringidos para pichones.
// DELETE - Eliminación suave: establece status = 'INACTIVE'.
//          NO borra físicamente el registro de la base de datos.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { calculateAge, type AgeResult } from '@/lib/age-calculator';

// ============================================
// GET /api/pigeons/[id] - Obtener detalle de una paloma
// Incluye relaciones completas:
//   - madre (name, id)
//   - padre (name, id)
//   - profileHistory (historial permanente ordenado por fecha descendente)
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

    // Buscar la paloma por ID con su relación de usuario
    const pigeon = await db.pigeon.findUnique({
      where: { id },
      include: {
        // Incluir datos de la madre (si existe)
        mother: { select: { id: true, name: true, color: true, role: true, sex: true } },
        // Incluir datos del padre (si existe)
        father: { select: { id: true, name: true, color: true, role: true, sex: true } },
        // Incluir descendencia (como madre y como padre)
        children: { select: { id: true, name: true, color: true, role: true, sex: true, birthDate: true } },
        sons: { select: { id: true, name: true, color: true, role: true, sex: true, birthDate: true } },
        // Incluir historial permanente del perfil ordenado por fecha descendente
        profileHistory: {
          orderBy: { createdAt: 'desc' },
        },
      },
    });

    // Verificar que la paloma exista y pertenezca al usuario (o compatibilidad findFirst)
    if (!pigeon || (pigeon.userId !== userId) || pigeon.deletedAt) { // v4.3.1: tumba → 404 (antes quedaba legible)
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso para verla' },
        { status: 404 }
      );
    }

    // Calcular edad si tiene fecha de nacimiento
    const age: AgeResult | null = pigeon.birthDate
      ? calculateAge(new Date(pigeon.birthDate))
      : null;

    return NextResponse.json({
      ...pigeon,
      birthDate: pigeon.birthDate?.toISOString() ?? null,
      bajaDate: pigeon.bajaDate?.toISOString() ?? null,
      colorEditableAt: pigeon.colorEditableAt?.toISOString() ?? null,
      sexEditableAt: pigeon.sexEditableAt?.toISOString() ?? null,
      roleEditableAt: pigeon.roleEditableAt?.toISOString() ?? null,
      createdAt: pigeon.createdAt.toISOString(),
      updatedAt: pigeon.updatedAt.toISOString(),
      age,
    });
  } catch (error) {
    console.error('Error al obtener paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener la paloma' },
      { status: 500 }
    );
  }
}

// ============================================
// PUT /api/pigeons/[id] - Actualizar datos de una paloma
//
// CRÍTICO - REGLAS DE EDICIÓN CONDICIONAL:
// Si la paloma es un pichón nacido de reproducción
// (tiene birthBreedingId), se verifican los plazos:
//   - COLOR: No editable hasta 15 días después del nacimiento
//   - SEXO: No editable hasta 90 días después del nacimiento
//   - ROL: No editable hasta 90 días después del nacimiento
//
// Estos campos tienen fechas de edición (colorEditableAt,
// sexEditableAt, roleEditableAt) que indican cuándo se
// pueden modificar. Si la fecha actual es anterior, se
// rechaza la edición con un mensaje descriptivo.
//
// Los campos editables dependen de qué campos se envíen
// en el body de la petición.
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


    // Verificar que la paloma exista y pertenezca al usuario
    // v4.3.13 (P1-11, verificación externa 2026-11-24): tumba → 404 en
    // PUT también (el GET ya lo hacía; editar una paloma borrada
    // "revivía" datos parciales en el espejo)
    const existing = await db.pigeon.findUnique({ where: { id } });
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso para editarla' },
        { status: 404 }
      );
    }

    // Verificar restricciones de edición condicional para pichones
    const now = new Date();
    const errors: string[] = [];

    // Verificar si se intenta editar el color antes del plazo permitido
    if (body.color && body.color !== existing.color && existing.colorEditableAt && now < existing.colorEditableAt) {
      const daysRemaining = Math.ceil(
        (existing.colorEditableAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
      );
      errors.push(
        `No se puede editar el color. Faltan ${daysRemaining} días (mínimo 15 días desde el nacimiento).`
      );
    }

    // Verificar si se intenta editar el sexo antes del plazo permitido
    if (body.sex && body.sex !== existing.sex && existing.sexEditableAt && now < existing.sexEditableAt) {
      const daysRemaining = Math.ceil(
        (existing.sexEditableAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
      );
      errors.push(
        `No se puede editar el sexo. Faltan ${daysRemaining} días (mínimo 90 días desde el nacimiento).`
      );
    }

    // Verificar si se intenta editar el rol antes del plazo permitido
    if (body.role && body.role !== existing.role && existing.roleEditableAt && now < existing.roleEditableAt) {
      const daysRemaining = Math.ceil(
        (existing.roleEditableAt.getTime() - now.getTime()) / (1000 * 60 * 60 * 24)
      );
      errors.push(
        `No se puede editar el rol. Faltan ${daysRemaining} días (mínimo 90 días desde el nacimiento).`
      );
    }

    // Si hay errores de restricción, devolverlos todos
    if (errors.length > 0) {
      return NextResponse.json({ error: errors.join(' ') }, { status: 403 });
    }

    // Construir objeto de actualización solo con campos proporcionados
    const updateData: Record<string, unknown> = {};

    // v4.2.0 (auditoría M6): los padres referenciados deben ser propios
    const changedParents = [body.motherId, body.fatherId].filter(Boolean);
    if (changedParents.length > 0) {
      const own = await db.pigeon.count({
        where: { id: { in: changedParents as string[] }, userId },
      });
      if (own !== changedParents.length) {
        return NextResponse.json(
          { error: 'La madre o el padre no existen en tu palomar' },
          { status: 400 }
        );
      }
    }

    if (body.name !== undefined) updateData.name = body.name.trim();
    // v4.3.15: No. de anilla editable (opcional — trim o NULL)
    // v4.3.19 (N-03, 5ª verificación): contrato del servidor — string
    // ≤ 40 chars tras trim (antes solo lo validaba la UI)
    if (body.ringNumber !== undefined) {
      if (
        body.ringNumber !== null &&
        (typeof body.ringNumber !== 'string' || body.ringNumber.trim().length > 40)
      ) {
        return NextResponse.json(
          { error: 'La anilla debe ser un texto de 40 caracteres o menos' },
          { status: 400 }
        );
      }
      updateData.ringNumber = body.ringNumber?.trim() || null;
    }
    // V5 Fase H (P7-4, telemetría): chip/RFID editable — contrato del
    // servidor string ≤ 64 tras trim (sin unicidad, ver schema). El
    // NULL explícito limpia el chip; undefined lo deja como está.
    if (body.chipCode !== undefined) {
      if (
        body.chipCode !== null &&
        (typeof body.chipCode !== 'string' || body.chipCode.trim().length > 64)
      ) {
        return NextResponse.json(
          { error: 'El chip/RFID debe ser un texto de 64 caracteres o menos' },
          { status: 400 }
        );
      }
      updateData.chipCode = body.chipCode?.trim() || null;
    }
    if (body.color !== undefined) updateData.color = body.color.trim();
    if (body.breed !== undefined) updateData.breed = body.breed?.trim() || null;
    // v4.3.1 (ciclos genealógicos): una paloma no puede ser su propio
  // padre/madre, y padre=madre rompe el pedigrí — rechazar ambos.
  if ((body.motherId && body.motherId === id) || (body.fatherId && body.fatherId === id)) {
    return NextResponse.json(
      { error: 'Una paloma no puede ser su propio padre o madre' },
      { status: 400 }
    );
  }
  if (body.motherId && body.motherId === body.fatherId) {
    return NextResponse.json(
      { error: 'El padre y la madre no pueden ser la misma paloma' },
      { status: 400 }
    );
  }
  if (body.sex !== undefined) {
      // v4.2.0 (auditoría B12): validar enum (el POST ya lo hacía;
      // sin esto un valor inválido producía error Prisma 500)
      if (!['MALE', 'FEMALE', 'UNDEFINED'].includes(body.sex)) {
        return NextResponse.json({ error: 'Sexo inválido (MALE, FEMALE o UNDEFINED)' }, { status: 400 });
      }
      updateData.sex = body.sex;
    }
    if (body.role !== undefined) {
      // v4.3.13 (P1-01, verificación externa 2026-11-24): validar el
      // enum del rol — sin esto un valor inválido producía error Prisma
      // 500 en el UPDATE. Mismo mensaje estilo que el POST.
      if (!['SEDUCTOR', 'REPRODUCTOR', 'CORREDOR', 'CAPTURE', 'CHICK', 'UNDEFINED'].includes(body.role)) {
        return NextResponse.json({ error: 'Rol inválido (SEDUCTOR, REPRODUCTOR, CORREDOR, CAPTURE, CHICK o UNDEFINED)' }, { status: 400 });
      }
      updateData.role = body.role;
    }
    if (body.photo !== undefined) updateData.photo = body.photo || null;
    if (body.observations !== undefined) updateData.observations = body.observations?.trim() || null;
    if (body.motherId !== undefined) updateData.motherId = body.motherId || null;
    if (body.fatherId !== undefined) updateData.fatherId = body.fatherId || null;

    // V5 Fase B (plan V5 §5 P1): fenotipo y linaje del ejemplar.
    // Contrato del servidor (mismo estilo N-03 del anilla): texto ≤ 120
    // tras trim, o null. El linaje NO valida existencia contra la tabla
    // lineages: es una referencia suave que se resuelve al consultar
    // (el catálogo se gestiona aparte y un nombre aún sin catalogar
    // sigue siendo un dato legítimo del criador).
    for (const [field, label] of [
      ['eyeColor', 'color de ojo'],
      ['featherPattern', 'patrón de plumaje'],
      ['lineageName', 'linaje'],
    ] as const) {
      if (body[field] !== undefined) {
        const value = body[field];
        if (
          value !== null &&
          (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > 120)
        ) {
          return NextResponse.json(
            { error: `El ${label} debe ser un texto de 1 a 120 caracteres` },
            { status: 400 }
          );
        }
        updateData[field] = value?.trim() || null;
      }
    }

    // Permitir actualizar fecha de nacimiento siempre
    if (body.birthDate !== undefined) {
      if (body.birthDate) {
        const birth = new Date(body.birthDate);
        updateData.birthDate = birth;
        // Calcular fechas de edición condicional
        updateData.colorEditableAt = new Date(birth.getTime() + 15 * 24 * 60 * 60 * 1000);
        updateData.sexEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
        updateData.roleEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
      } else {
        updateData.birthDate = null;
        updateData.colorEditableAt = null;
        updateData.sexEditableAt = null;
        updateData.roleEditableAt = null;
      }
    }

    // Realizar la actualización en la base de datos
    const pigeon = await db.pigeon.update({
      where: { id },
      data: updateData,
    });

    // Registrar la actualización en el historial permanente del perfil
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId: pigeon.id,
        module: 'GENERAL',
        action: 'UPDATED',
        summary: `Datos de "${pigeon.name}" actualizados`,
        metadata: JSON.stringify(updateData),
      },
    });

    // Devolver la paloma actualizada con edad calculada
    return NextResponse.json({
      ...pigeon,
      birthDate: pigeon.birthDate?.toISOString() ?? null,
      bajaDate: pigeon.bajaDate?.toISOString() ?? null,
      colorEditableAt: pigeon.colorEditableAt?.toISOString() ?? null,
      sexEditableAt: pigeon.sexEditableAt?.toISOString() ?? null,
      roleEditableAt: pigeon.roleEditableAt?.toISOString() ?? null,
      createdAt: pigeon.createdAt.toISOString(),
      updatedAt: pigeon.updatedAt.toISOString(),
      age: pigeon.birthDate ? calculateAge(new Date(pigeon.birthDate)) : null,
    });
  } catch (error) {
    console.error('Error al actualizar paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al actualizar la paloma' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE /api/pigeons/[id] - Eliminación suave (soft delete)
//
// En lugar de borrar el registro físicamente, se establece
// status = 'INACTIVE'. Los datos se preservan permanentemente.
//
// NOTA: Para una baja formal (muerte, pérdida, venta), usar
// el endpoint dedicado: POST /api/pigeons/[id]/baja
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


    // Verificar que la paloma exista y pertenezca al usuario
    // v4.3.13 (P1-11): tumba → 404 en DELETE también (dar de baja una
    // paloma ya borrada es un no-op confuso, no un 200)
    const existing = await db.pigeon.findUnique({ where: { id } });
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json(
        { error: 'Paloma no encontrada' },
        { status: 404 }
      );
    }

    // Actualizar el estado a INACTIVO
    // v4.3.19 (P1-19, 5ª verificación): bajaDate SIEMPRE — sin ella, una
    // paloma INACTIVE sin bajaDate se clasifica como activa en todos los
    // cierres mensuales del snapshot (criterio createdAt/bajaDate)
    const pigeon = await db.pigeon.update({
      where: { id },
      data: { status: 'INACTIVE', bajaDate: existing.bajaDate ?? new Date() },
    });

    // Registrar en el historial permanente
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId: pigeon.id,
        module: 'GENERAL',
        action: 'DELETED',
        summary: `"${pigeon.name}" dada de baja del palomar`,
      },
    });

    return NextResponse.json({
      message: 'Paloma dada de baja exitosamente',
      id: pigeon.id,
    });
  } catch (error) {
    console.error('Error al eliminar paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al dar de baja la paloma' },
      { status: 500 }
    );
  }
}
