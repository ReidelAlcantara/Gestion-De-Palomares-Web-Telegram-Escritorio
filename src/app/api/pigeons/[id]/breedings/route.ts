// ============================================
// API: /api/pigeons/[id]/breedings - Reproducciones de una Paloma
// ============================================
// GET - Retorna todas las reproducciones donde esta paloma
//        participa (como macho, hembra, o corredor), ordenadas
//        por fecha descendente.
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

    // Obtener reproducciones donde esta paloma participa (como macho, hembra, o corredores)
    const breedings = await db.breeding.findMany({
      where: {
        deletedAt: null,
        userId,
        OR: [
          { maleId: pigeonId },
          { femaleId: pigeonId },
          { fosterMaleId: pigeonId },
          { fosterFemaleId: pigeonId },
        ],
      },
      include: {
        male: { select: { id: true, name: true, color: true, sex: true } },
        female: { select: { id: true, name: true, color: true, sex: true } },
        fosterMale: { select: { id: true, name: true, color: true, sex: true } },
        fosterFemale: { select: { id: true, name: true, color: true, sex: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    // Formatear respuesta indicando el rol de la paloma en cada reproducción
    const formattedBreedings = breedings.map((b) => {
      const roles: string[] = [];
      if (b.maleId === pigeonId) roles.push('Macho');
      if (b.femaleId === pigeonId) roles.push('Hembra');
      if (b.fosterMaleId === pigeonId) roles.push('Corredor Macho');
      if (b.fosterFemaleId === pigeonId) roles.push('Corredor Hembra');

      return {
        id: b.id,
        state: b.state,
        role: roles.join(', '),
        male: b.male,
        female: b.female,
        fosterMale: b.fosterMale,
        fosterFemale: b.fosterFemale,
        useFosters: b.useFosters,
        notes: b.notes,
        createdAt: b.createdAt.toISOString(),
        updatedAt: b.updatedAt.toISOString(),
      };
    });

    return NextResponse.json(formattedBreedings);
  } catch (error) {
    console.error('Error al obtener reproducciones de la paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
