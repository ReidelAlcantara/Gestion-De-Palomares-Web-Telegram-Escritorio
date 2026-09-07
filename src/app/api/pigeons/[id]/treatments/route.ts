// ============================================
// API: /api/pigeons/[id]/treatments - Tratamientos de una Paloma
// ============================================
// GET - Retorna todos los tratamientos aplicados a esta
//        paloma, ordenados por fecha descendente.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: pigeonId } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Verificar que la paloma exista y pertenezca al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id: pigeonId } });
    if (!pigeon || pigeon.userId !== userId) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso' },
        { status: 404 }
      );
    }

    // Obtener tratamientos donde esta paloma está asociada.
    // v4.2.0 (auditoría A2): excluir tratamientos con tumba del sync —
    // el listado de todo-el-palomar ya filtraba (línea de abajo) y este
    // primer query no: un tratamiento borrado reaparecía solo aquí.
    const treatmentPigeons = await db.treatmentPigeon.findMany({
      where: {
        pigeonId,
        treatment: { deletedAt: null },
      },
      include: {
        treatment: true,
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    // Obtener también tratamientos de palomar completo (isAllLoft = true)
    const allLoftTreatments = await db.treatment.findMany({
      where: {
        deletedAt: null,
        userId,
        isAllLoft: true,
      },
      orderBy: {
        startDate: 'desc',
      },
    });

    // Combinar y formatear respuesta
    const formattedTreatments = [
      ...treatmentPigeons.map((tp) => ({
        id: tp.treatment.id,
        disease: tp.treatment.disease,
        medication: tp.treatment.medication,
        dosage: tp.treatment.dosage,
        frequency: tp.treatment.frequency,
        duration: tp.treatment.duration,
        startDate: tp.treatment.startDate?.toISOString(),
        endDate: tp.treatment.endDate?.toISOString(),
        veterinarian: tp.treatment.veterinarian,
        observations: tp.treatment.observations,
        isAllLoft: tp.treatment.isAllLoft,
        createdAt: tp.treatment.createdAt.toISOString(),
      })),
      ...allLoftTreatments.map((t) => ({
        id: t.id,
        disease: t.disease,
        medication: t.medication,
        dosage: t.dosage,
        frequency: t.frequency,
        duration: t.duration,
        startDate: t.startDate?.toISOString(),
        endDate: t.endDate?.toISOString(),
        veterinarian: t.veterinarian,
        observations: t.observations,
        isAllLoft: t.isAllLoft,
        createdAt: t.createdAt.toISOString(),
      })),
    ].sort((a, b) => new Date(b.startDate || 0).getTime() - new Date(a.startDate || 0).getTime());

    return NextResponse.json(formattedTreatments);
  } catch (error) {
    console.error('Error al obtener tratamientos de la paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
