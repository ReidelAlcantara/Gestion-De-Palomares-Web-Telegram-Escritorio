// ============================================
// API: /api/competitions/[id]/results - Subir Resultados
// ============================================
// POST - Subir resultados de una competición (SOLO admin)
//   Body: { results: [{ pigeonName, pigeonOwner, ownerId?, position?, time?, speed?, notes? }] }
//   Los puntos se calculan automáticamente:
//     1º = 100pts, 2º = 60pts, 3º = 40pts
//   Si el ownerId está presente, se otorgan puntos al usuario
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';


// Puntos por posición
const POINTS_BY_POSITION: Record<number, number> = {
  1: 100,
  2: 60,
  3: 40,
};

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // 2026-11-14 (auditoría S-2): admin ANTES que licencia — la
    // administración no depende de la licencia del propio dueño
    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const competition = await db.competition.findUnique({ where: { id } });
    if (!competition) {
      return NextResponse.json({ error: 'Competición no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const { results } = body;

    if (!Array.isArray(results) || results.length === 0) {
      return NextResponse.json({ error: 'Se requiere un array de resultados' }, { status: 400 });
    }

    // v4.3.3 (P2-27 del informe): validar referencias ANTES de escribir.
    // Es ruta de admin, pero IDs huérfanos apuntaban puntos a usuarios
    // inexistentes y palomas ajenas: el ranking premiado quedaba roto.
    const ownerIds = [...new Set(results.map((r: { ownerId?: string }) => r.ownerId).filter(Boolean))] as string[];
    if (ownerIds.length > 0) {
      const existingOwners = await db.user.findMany({
        where: { id: { in: ownerIds } },
        select: { id: true },
      });
      const existing = new Set(existingOwners.map((u) => u.id));
      const missing = ownerIds.filter((oid) => !existing.has(oid));
      if (missing.length > 0) {
        return NextResponse.json(
          { error: `Los siguientes usuarios (ownerId) no existen: ${missing.join(', ')}` },
          { status: 400 }
        );
      }
    }
    // Si se indica pigeonId, la paloma debe existir y pertenecer al
    // ownerId del resultado (o no indicar ownerId)
    const pigeonRefs = results.filter(
      (r: { pigeonId?: string }) => typeof r.pigeonId === 'string' && r.pigeonId
    ) as { pigeonId: string; ownerId?: string }[];
    if (pigeonRefs.length > 0) {
      const pigeonIds = [...new Set(pigeonRefs.map((r) => r.pigeonId))];
      const pigeons = await db.pigeon.findMany({
        where: { id: { in: pigeonIds } },
        select: { id: true, userId: true },
      });
      const pigeonMap = new Map(pigeons.map((p) => [p.id, p.userId]));
      for (const r of pigeonRefs) {
        const owner = pigeonMap.get(r.pigeonId);
        if (owner === undefined) {
          return NextResponse.json(
            { error: `La paloma ${r.pigeonId} no existe` },
            { status: 400 }
          );
        }
        if (r.ownerId && owner !== r.ownerId) {
          return NextResponse.json(
            { error: `La paloma ${r.pigeonId} no pertenece al usuario ${r.ownerId}` },
            { status: 400 }
          );
        }
      }
    }

    // Crear nuevos resultados + otorgar puntos.
    // v4.2.0 (auditoría A5): todo dentro de UNA transacción que primero
    // COMPENSA los puntos del envío anterior de resultados para esta
    // misma competición — antes, re-subir resultados re-otorgaba
    // 100/60/40 pts a los mismos usuarios tantas veces como se
    // re-subiera (la economía de puntos, canjeable por licencia,
    // quedaba inflada).
    const created = await db.$transaction(async (tx) => {
      const previous = await tx.competitionResult.findMany({
        where: { competitionId: id, points: { gt: 0 }, ownerId: { not: null } },
      });
      for (const prev of previous) {
        if (!prev.ownerId) continue;
        await tx.userPoints.updateMany({
          where: { userId: prev.ownerId },
          data: {
            totalPoints: { decrement: prev.points },
            pointsFromComps: { decrement: prev.points },
          },
        });
        // Evitar saldos negativos si el usuario canjeó puntos mientras
        // tanto (los puntos ya gastados no se "des-canje-an")
        await tx.userPoints.updateMany({
          where: { userId: prev.ownerId, totalPoints: { lt: 0 } },
          data: { totalPoints: 0 },
        });
        await tx.pointTransaction.deleteMany({
          where: {
            userId: prev.ownerId,
            reason: `competition_${prev.position === 1 ? '1st' : prev.position === 2 ? '2nd' : '3rd'}`,
            description: `${prev.position}º lugar en "${competition.name}"`,
          },
        });
      }

      // Eliminar resultados anteriores
      await tx.competitionResult.deleteMany({ where: { competitionId: id } });

      const resultsCreated: any[] = [];

      for (const r of results) {
        if (!r.pigeonName?.trim()) continue;

        const position = r.position ? parseInt(r.position) : null;
        const points = position ? (POINTS_BY_POSITION[position] || 0) : 0;

        const result = await tx.competitionResult.create({
          data: {
            competitionId: id,
            pigeonId: r.pigeonId || null,
            pigeonName: r.pigeonName.trim(),
            pigeonOwner: r.pigeonOwner?.trim() || null,
            ownerId: r.ownerId || null,
            position,
            time: r.time?.trim() || null,
            speed: r.speed ? parseFloat(r.speed) : null,
            points,
            notes: r.notes?.trim() || null,
          },
        });
        resultsCreated.push(result);

        // Si hay ownerId y puntos > 0, otorgar puntos al usuario
        if (r.ownerId && points > 0) {
          // Upsert UserPoints
          await tx.userPoints.upsert({
            where: { userId: r.ownerId },
            update: {
              totalPoints: { increment: points },
              pointsFromComps: { increment: points },
              lastAwardDate: new Date(),
            },
            create: {
              userId: r.ownerId,
              totalPoints: points,
              pointsFromComps: points,
              lastAwardDate: new Date(),
            },
          });

          // Crear transacción de puntos
          await tx.pointTransaction.create({
            data: {
              userId: r.ownerId,
              amount: points,
              reason: `competition_${position === 1 ? '1st' : position === 2 ? '2nd' : '3rd'}`,
              description: `${position}º lugar en "${competition.name}"`,
            },
          });
        }
      }

      // Marcar competición como completada
      await tx.competition.update({
        where: { id },
        data: { status: 'COMPLETED' },
      });

      return resultsCreated;
    });

    return NextResponse.json({
      success: true,
      message: `${created.length} resultados subidos. Puntos otorgados automáticamente.`,
      results: created,
    }, { status: 201 });
  } catch (error) {
    console.error('Error al subir resultados:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
