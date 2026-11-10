// ============================================
// API: /api/treatments/[id]/pigeons - Gestión de Palomas en Tratamiento
// ============================================
// POST   - Agregar una paloma a un tratamiento existente
//          Verifica duplicados antes de agregar
// DELETE - Eliminar una paloma de un tratamiento
//          Body: { pigeonId }
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireActiveLicense } from "@/lib/license-guard";

// ============================================
// POST /api/treatments/[id]/pigeons - Agregar paloma a tratamiento
// Body: { pigeonId: string }
// ============================================
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // SEGURIDAD: autenticación y licencia ANTES de tocar el
    // body — un llamador sin sesión recibe 401 fail-fast y no
    // feedback de validación (mismo orden que los GET)
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: 401 },
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const { id: treatmentId } = await params;
    const body = await request.json();
    const { pigeonId } = body;

    if (!pigeonId) {
      return NextResponse.json(
        { error: "El ID de la paloma es obligatorio" },
        { status: 400 },
      );
    }

    // Verificar que el tratamiento existe y pertenece al usuario
    const treatment = await db.treatment.findUnique({
      where: { id: treatmentId },
    });
    if (!treatment || treatment.userId !== userId) {
      return NextResponse.json(
        { error: "Tratamiento no encontrado o no tienes permiso" },
        { status: 404 },
      );
    }

    // No agregar a tratamientos de palomar completo
    if (treatment.isAllLoft) {
      return NextResponse.json(
        {
          error:
            "No se pueden agregar palomas individuales a un tratamiento de todo el palomar",
        },
        { status: 400 },
      );
    }

    // Verificar que la paloma existe y pertenece al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id: pigeonId } });
    if (!pigeon || pigeon.userId !== userId) {
      return NextResponse.json(
        { error: "Paloma no encontrada o no tienes permiso" },
        { status: 404 },
      );
    }

    // Verificar duplicado: misma paloma en este tratamiento
    const existing = await db.treatmentPigeon.findUnique({
      where: {
        treatmentId_pigeonId: { treatmentId, pigeonId },
      },
    });
    if (existing) {
      return NextResponse.json(
        { error: "Esta paloma ya está en este tratamiento" },
        { status: 400 },
      );
    }

    // Verificar duplicado de enfermedad+medicamento para la misma paloma en tratamientos que se superpongan
    const overlapping = await db.treatment.findFirst({
      where: {
        deletedAt: null,
        disease: treatment.disease,
        medication: treatment.medication,
        startDate: { lte: treatment.endDate },
        endDate: { gte: treatment.startDate },
        id: { not: treatmentId },
        treatmentPigeons: { some: { pigeonId } },
      },
    });
    if (overlapping) {
      return NextResponse.json(
        {
          error: `"${pigeon.name}" ya tiene un tratamiento activo de ${treatment.disease} con ${treatment.medication}`,
        },
        { status: 400 },
      );
    }

    // Agregar la paloma al tratamiento
    await db.treatmentPigeon.create({
      data: { treatmentId, pigeonId },
    });

    // Registrar en historial
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId,
        module: "TREATMENT",
        action: "CREATED",
        summary: `Agregada a tratamiento de ${treatment.disease} con ${treatment.medication}`,
        relatedId: treatmentId,
        metadata: JSON.stringify({
          treatmentId,
          disease: treatment.disease,
          medication: treatment.medication,
        }),
      },
    });

    return NextResponse.json({
      message: `"${pigeon.name}" agregada al tratamiento exitosamente`,
    });
  } catch (error) {
    console.error("Error al agregar paloma a tratamiento:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}

// ============================================
// DELETE /api/treatments/[id]/pigeons - Eliminar paloma de tratamiento
// Body: { pigeonId: string }
// ============================================
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id: treatmentId } = await params;
    const body = await request.json();
    const { pigeonId } = body;

    if (!pigeonId) {
      return NextResponse.json(
        { error: "El ID de la paloma es obligatorio" },
        { status: 400 },
      );
    }

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: 401 },
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    // Verificar permisos sobre el tratamiento
    const treatment = await db.treatment.findUnique({
      where: { id: treatmentId },
    });
    if (!treatment || treatment.userId !== userId) {
      return NextResponse.json(
        { error: "Tratamiento no encontrado o no tienes permiso" },
        { status: 404 },
      );
    }
    // v4.2.0 (paridad con la op sync remove_patient — auditoría M1):
    // un tratamiento de todo-el-palomar no tiene pacientes que retirar
    if (treatment.isAllLoft) {
      return NextResponse.json(
        {
          error:
            "Los tratamientos de todo el palomar no tienen pacientes específicos",
        },
        { status: 400 },
      );
    }

    // Verificar que la asociación existe
    const link = await db.treatmentPigeon.findUnique({
      where: {
        treatmentId_pigeonId: { treatmentId, pigeonId },
      },
    });
    if (!link) {
      return NextResponse.json(
        { error: "La paloma no está en este tratamiento" },
        { status: 404 },
      );
    }

    // Eliminar la asociación
    await db.treatmentPigeon.delete({
      where: {
        treatmentId_pigeonId: { treatmentId, pigeonId },
      },
    });

    // v4.2.0 (paridad con la op sync remove_patient — auditoría M1):
    // tocar updatedAt del tratamiento para que la baja viaje en el
    // pull delta y se replique en los otros dispositivos. Sin esto,
    // una baja hecha por REST nunca llegaba al espejo de nadie.
    await db.treatment.update({
      where: { id: treatmentId },
      data: { updatedAt: new Date() },
    });

    // Registrar en historial
    const pigeon = await db.pigeon.findUnique({ where: { id: pigeonId } });

    await db.pigeonProfileHistory.create({
      data: {
        pigeonId,
        module: "TREATMENT",
        action: "DELETED",
        summary: `Eliminada del tratamiento de ${treatment?.disease || "desconocida"}`,
        relatedId: treatmentId,
      },
    });

    return NextResponse.json({
      message: `"${pigeon?.name || "Paloma"}" eliminada del tratamiento`,
    });
  } catch (error) {
    console.error("Error al eliminar paloma de tratamiento:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}
