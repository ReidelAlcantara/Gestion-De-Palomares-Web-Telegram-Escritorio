// ============================================
// API: /api/breedings/[id]/register-chick - Registrar Nacimiento de Pichones
// ============================================
// POST - Registrar el nacimiento de uno o más pichones
//   Crea registros de Pigeon con:
//   - role = 'Pichón'
//   - status = 'ACTIVE'
//   - birthDate = ahora o fecha especificada por usuario
//   - colorEditableAt = birthDate + 15 días
//   - sexEditableAt = birthDate + 90 días
//   - roleEditableAt = birthDate + 90 días
//   - birthBreedingId = esta reproducción
//   - motherId / fatherId = padres biológicos (NO corredores)
//   - Crea entrada en PigeonProfileHistory para cada pichón
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';
import { PigeonRole } from '@/generated/prisma/client';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: breedingId } = await params;

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida.
    // 2026-11-14 (auditoría S-4): auth y licencia ANTES de parsear el
    // body — era la única de las 11 rutas de escritura que validaba
    // primero el body (feedback 400 a llamadores sin sesión)
    const userId = await extractUserId(request);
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

    const body = await request.json();
    const { chicks } = body; // Array de { name?: string, birthDate?: string }

    if (!chicks || !Array.isArray(chicks) || chicks.length === 0) {
      return NextResponse.json(
        { error: 'Debes registrar al menos un pichón' },
        { status: 400 }
      );
    }

    if (chicks.length > 3) {
      return NextResponse.json(
        { error: 'Máximo 3 pichones por reproducción' },
        { status: 400 }
      );
    }

    // Verificar que la reproducción existe y pertenece al usuario
    const breeding = await db.breeding.findUnique({
      where: { id: breedingId },
      include: {
        male: { select: { id: true, name: true } },
        female: { select: { id: true, name: true } },
      },
    });

    if (!breeding || (breeding.userId !== userId)) {
      return NextResponse.json({ error: 'Reproducción no encontrada o no tienes permiso' }, { status: 404 });
    }

    // v4.2.0 (auditoría A4): límite de 3 pichones ACUMULADOS por
    // reproducción — antes solo se validaba el lote actual y por REST
    // se podían registrar infinitos (el camino offline ya lo validaba).
    const existingChicks = await db.pigeon.count({
      where: { birthBreedingId: breeding.id, deletedAt: null },
    });
    if (existingChicks + chicks.length > 3) {
      return NextResponse.json(
        {
          error: `Máximo 3 pichones por reproducción (ya registrados: ${existingChicks})`,
        },
        { status: 400 }
      );
    }

    if (breeding.state === 'FAILED' || breeding.state === 'COMPLETED') {
      return NextResponse.json(
        { error: 'No se pueden registrar pichones en una reproducción completada o fallida' },
        { status: 400 }
      );
    }

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Padres biológicos (SIEMPRE, no los corredores)
    const biologicalFatherId = breeding.maleId;
    const biologicalMotherId = breeding.femaleId;

    // Crear cada pichón
    const createdChicks: Array<{ id: string; name: string; birthDate: string | null }> = [];
    for (let i = 0; i < chicks.length; i++) {
       const chickData = chicks[i];
       // Fecha de nacimiento: la proporcionada o la fecha actual
       const birthDate = chickData.birthDate ? new Date(chickData.birthDate) : new Date();
       // Nombre: el proporcionado o auto-generado
       const name = chickData.name?.trim() || `Pichón ${String(createdChicks.length + 1).padStart(2, '0')}`;

       // Calcular fechas de restricción de edición
       const colorEditableAt = new Date(birthDate.getTime() + 15 * 24 * 60 * 60 * 1000);
       const sexEditableAt = new Date(birthDate.getTime() + 90 * 24 * 60 * 60 * 1000);
       const roleEditableAt = new Date(birthDate.getTime() + 90 * 24 * 60 * 60 * 1000);

       // Crear el registro del pichón
       const chick = await db.pigeon.create({
         data: {
           userId: user.id,
           name,
           color: 'Sin definir',
           sex: 'UNDEFINED',
           role: 'CHICK' as PigeonRole,
           status: 'ACTIVE',
           birthDate,
           birthBreedingId: breedingId,
           motherId: biologicalMotherId,
           fatherId: biologicalFatherId,
           colorEditableAt,
           sexEditableAt,
           roleEditableAt,
         },
       });

      // Crear entrada en historial permanente del perfil
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: chick.id,
          module: 'BREEDING',
          action: 'BORN',
          summary: `Nacido de ${breeding.male.name} × ${breeding.female.name}`,
          relatedId: breedingId,
          metadata: JSON.stringify({
            fatherId: biologicalFatherId,
            fatherName: breeding.male.name,
            motherId: biologicalMotherId,
            motherName: breeding.female.name,
            birthBreedingId: breedingId,
          }),
        },
      });

      createdChicks.push({
        id: chick.id,
        name: chick.name,
        birthDate: chick.birthDate ? chick.birthDate.toISOString() : null,
      });
    }

    // Actualizar estado de la reproducción a CHICKS_BORN si no lo estaba
    let newState = breeding.state;
    if (breeding.state !== 'CHICKS_BORN') {
      newState = 'CHICKS_BORN';
      await db.breeding.update({
        where: { id: breedingId },
        data: { state: 'CHICKS_BORN' },
      });
    }

    return NextResponse.json(
      {
        message: `${createdChicks.length} pichón(es) registrado(s) exitosamente`,
        chicks: createdChicks,
        breedingState: newState,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al registrar pichones:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al registrar pichones' },
      { status: 500 }
    );
  }
}
