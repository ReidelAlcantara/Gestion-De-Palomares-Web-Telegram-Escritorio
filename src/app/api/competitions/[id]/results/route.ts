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
import { extractUserId } from '@/lib/auth';

async function isAdmin(userId: string): Promise<boolean> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { telegramId: true },
  });
  return user?.telegramId === process.env.ADMIN_TELEGRAM_ID;
}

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

    const admin = await isAdmin(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    const competition = await db.competition.findUnique({ where: { id } });
    if (!competition) {
      return NextResponse.json({ error: 'Competición no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const { results } = body;

    if (!Array.isArray(results) || results.length === 0) {
      return NextResponse.json({ error: 'Se requiere un array de resultados' }, { status: 400 });
    }

    // Eliminar resultados anteriores si existen
    await db.competitionResult.deleteMany({ where: { competitionId: id } });

    // Crear nuevos resultados + otorgar puntos
    const created = await db.$transaction(async (tx) => {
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
