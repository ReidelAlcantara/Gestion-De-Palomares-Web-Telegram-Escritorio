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

    // Buscar el usuario (antes de la transacción — la tx usa user.id)
    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // v4.3.1 (hallazgo #5): el conteo acumulado y las creaciones van
    // ahora en UNA transacción con RE-CHEQUEO del límite DENTRO de la
    // tx — antes el count y los create corrían sueltos: dos POST
    // concurrentes con existingChicks=2 y 2 pichones cada uno pasaban
    // ambos el check y acababan con 4 pichones (TOCTOU).
    // v4.3.13 (P1-04, verificación externa 2026-11-24): la transacción
    // sola NO cierra el TOCTOU en PostgreSQL Read Committed — dos tx
    // concurrentes pueden leer el MISMO count (2) y crear 2 cada una.
    // El candado real: SELECT ... FOR UPDATE sobre la fila de la
    // reproducción DENTRO de la tx — el segundo POST espera a que la
    // primera tx confirme, re-cuenta (ya ve 3+) y rechaza.
    const createdChicks: Array<{ id: string; name: string; birthDate: string | null }> = [];
    let newState = breeding.state;

    await db.$transaction(async (tx) => {
      // FOR UPDATE serializa los registros concurrentes de la misma
      // reproducción (lock de fila hasta COMMIT/ROLLBACK de esta tx).
      await tx.$queryRaw`SELECT id FROM breedings WHERE id = ${breedingId} FOR UPDATE`;

      const existingChicks = await tx.pigeon.count({
        where: { birthBreedingId: breeding.id, deletedAt: null },
      });
      if (existingChicks + chicks.length > 3) {
        throw new Error(`MAX_CHICKS:${existingChicks}`);
      }
      for (let i = 0; i < chicks.length; i++) {
        const chickData = chicks[i];
        const birthDate = chickData.birthDate ? new Date(chickData.birthDate) : new Date();
        const name = chickData.name?.trim() || `Pichón ${String(createdChicks.length + 1).padStart(2, '0')}`;
        const colorEditableAt = new Date(birthDate.getTime() + 15 * 86400000);
        const sexEditableAt = new Date(birthDate.getTime() + 90 * 86400000);
        const roleEditableAt = new Date(birthDate.getTime() + 90 * 86400000);
        const chick = await tx.pigeon.create({
          data: {
            userId: user.id,
            name,
            color: 'Sin definir',
            sex: 'UNDEFINED',
            role: 'CHICK' as PigeonRole,
            status: 'ACTIVE',
            birthDate,
            birthBreedingId: breedingId,
            motherId: breeding.femaleId,
            fatherId: breeding.maleId,
            colorEditableAt,
            sexEditableAt,
            roleEditableAt,
          },
        });
        await tx.pigeonProfileHistory.create({
          data: {
            pigeonId: chick.id,
            module: 'BREEDING',
            action: 'BORN',
            summary: `Nacido de ${breeding.male.name} × ${breeding.female.name}`,
            relatedId: breedingId,
            metadata: JSON.stringify({
              fatherId: breeding.maleId,
              fatherName: breeding.male.name,
              motherId: breeding.femaleId,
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
      if (breeding.state !== 'CHICKS_BORN') {
        newState = 'CHICKS_BORN';
        await tx.breeding.update({ where: { id: breedingId }, data: { state: 'CHICKS_BORN' } });
      }
    });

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
    // Padres biológicos (SIEMPRE, no los corredores)
    const biologicalFatherId = breeding.maleId;
    const biologicalMotherId = breeding.femaleId;

    return NextResponse.json(
      {
        message: `${createdChicks.length} pichón(es) registrado(s) exitosamente`,
        chicks: createdChicks,
        breedingState: newState,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('MAX_CHICKS:')) {
      const registered = error.message.split(':')[1] ?? '?';
      return NextResponse.json(
        { error: `Máximo 3 pichones por reproducción (ya registrados: ${registered})` },
        { status: 400 }
      );
    }
    console.error('Error al registrar pichones:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al registrar pichones' },
      { status: 500 }
    );
  }
}
