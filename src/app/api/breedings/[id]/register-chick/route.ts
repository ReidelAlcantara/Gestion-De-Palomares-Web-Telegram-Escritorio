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
import { acquireUserQuotaLock, requireFreeTierQuota, reserveFreeTierQuotaInTx } from '@/lib/freemium';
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

    // v4.7.0 (freemium real): la creación respeta los límites del
    // plan Free (8 palomas, 2 reproducciones, ...); el plan Pro es
    // ilimitado. Editar y borrar es siempre libre.
    // v4.25.0 (auditoría 4.24.0, N-02 — P1): este pre-chequeo de UN
    // cupo es solo un fast-fail amable (usuario 8/8); NO es la
    // autoridad: el guard contaba 1 paloma antes de parsear `chicks`
    // y permitía registrar hasta 3 pichones sin revalidar el TOTAL
    // del usuario. La reserva REAL (current + chicks.length ≤ límite)
    // corre ahora DENTRO de la transacción, bajo el candado por
    // usuario compartido con REST y sync (acquireUserQuotaLock), así
    // que ni los 3 pichones de golpe ni dos POST concurrentes pueden
    // superar la cuota.
    const quotaDeny = await requireFreeTierQuota(userId, 'pigeon');
    if (quotaDeny) return quotaDeny;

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
    // v4.3.14 (P1-04, 3ª verificación externa): el estado se lee
    // DENTRO de la transacción (con el candado tomado) y se aborta
    // ANTES de crear nada — antes el check vivía DESPUÉS del commit:
    // en una reproducción FAILED se creaban los pichones, se pasaba a
    // CHICKS_BORN, se confirmaba, y solo entonces salía el 400 (datos
    // ya mutados con un error de respuesta).
    const createdChicks: Array<{ id: string; name: string; birthDate: string | null }> = [];
    let newState = breeding.state;
    // v4.25.0 (N-02): la respuesta 402 de la reserva se captura aquí y
    // se devuelve DESPUÉS de que el throw revierta la transacción (sin
    // crear nada) — el catch la reconoce por el centinela y no la
    // convierte en 500.
    let quotaDenyResponse: NextResponse | null = null;

    await db.$transaction(async (tx) => {
      // v4.25.0 (N-02, candado por usuario — ANTES del lock de fila de
      // la reproducción, mismo orden en todos los caminos de cuota):
      // serializa este alta contra cualquier POST REST, push de sync o
      // register-chick concurrente del MISMO usuario. El conteo total
      // de palomas que sigue corre BAJO este candado.
      await acquireUserQuotaLock(tx, userId);

      // FOR UPDATE serializa los registros concurrentes de la misma
      // reproducción (lock de fila hasta COMMIT/ROLLBACK de esta tx)
      // y devuelve el estado FRESCO de la fila (el de ANTES de la tx
      // podía estar obsoleto).
      const rows = await tx.$queryRaw<Array<{ state: string }>>`
        SELECT state FROM breedings WHERE id = ${breedingId} FOR UPDATE
      `;
      const lockedState = rows[0]?.state ?? breeding.state;

      // Estado terminal: abortar ANTES de tocar nada — el throw revierte
      // la tx (nada creado) y el catch exterior responde 400 limpio.
      if (lockedState === 'FAILED' || lockedState === 'COMPLETED') {
        throw new Error('BREEDING_CLOSED');
      }

      const existingChicks = await tx.pigeon.count({
        where: { birthBreedingId: breeding.id, deletedAt: null },
      });
      if (existingChicks + chicks.length > 3) {
        throw new Error(`MAX_CHICKS:${existingChicks}`);
      }

      // v4.25.0 (N-02 — LA corrección): reservar chicks.length cupos del
      // TOTAL de palomas del usuario, dentro de la tx y bajo el candado
      // por usuario. Antes solo existía el pre-chequeo de 1 cupo (arriba)
      // — un usuario 7/8 podía registrar 3 pichones y acabar con 10/8.
      // Return temprano del callback (no throw): la transacción confirma
      // SIN escribir nada y el flujo devuelve la 402 detallada tras ella.
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'pigeon', chicks.length);
      if (deny) {
        quotaDenyResponse = deny;
        return;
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
      if (lockedState !== 'CHICKS_BORN') {
        newState = 'CHICKS_BORN';
        await tx.breeding.update({ where: { id: breedingId }, data: { state: 'CHICKS_BORN' } });
      }
    });

    // v4.25.0 (N-02): la reserva de cuota rechazó el lote completo
    // (transacción revertida, cero pichones creados) — devolver el 402
    // con el code FREE_LIMIT_REACHED que la UI ya sabe mostrar.
    if (quotaDenyResponse) {
      return quotaDenyResponse;
    }

    // v4.3.19 (auditoría 5ª verificación): if (!userId) muerto eliminado —
    // userId ya se valida al inicio de la ruta (línea ~33) y una request
    // sin sesión nunca llega aquí; el bloque sobraba tras la transacción.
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
    // v4.3.14 (P1-04): reproducción fallida/completada detectada DENTRO
    // de la tx (con el candado) — la tx revirtió (nada se creó ni
    // mutó); se responde 400 limpio, no 500.
    if (error instanceof Error && error.message === 'BREEDING_CLOSED') {
      return NextResponse.json(
        { error: 'No se pueden registrar pichones en una reproducción completada o fallida' },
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
