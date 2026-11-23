// ============================================
// API: /api/rankings/award - Otorgar Puntos de Ranking
// ============================================
// POST - Otorga puntos a los top 3 del período seleccionado.
//        SOLO el admin puede ejecutar esto.
//
// Body: { period: 'month' | 'year' }
//   1º = 200pts, 2º = 120pts, 3º = 80pts
//
// Este endpoint se llama manualmente por el admin al final
// de cada mes o año para premiar a los ganadores.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';


const RANK_POINTS: Record<number, number> = {
  1: 200,
  2: 120,
  3: 80,
};

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    // (después del chequeo de admin: la administración no depende de
    // la licencia del propio dueño)
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const body = await request.json();
    const { period } = body;

    if (!['month', 'year'].includes(period)) {
      return NextResponse.json({ error: 'Period debe ser "month" o "year"' }, { status: 400 });
    }

    // Calcular período: el mes o año anterior completo
    const now = new Date();
    let startDate: Date;
    let endDate: Date;
    let periodLabel: string;

    if (period === 'month') {
      // Mes anterior
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      const monthName = startDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      periodLabel = `Ranking mensual ${monthName}`;
    } else {
      // Año anterior
      startDate = new Date(now.getFullYear() - 1, 0, 1);
      endDate = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59);
      periodLabel = `Ranking anual ${now.getFullYear() - 1}`;
    }

    // v4.2.0 (auditoría A5/B8): idempotencia — si este período ya fue
    // premiado, rechazar en vez de re-premiar (cada llamada del admin
    // re-otorgaba los puntos completos). La marca es la reason de las
    // pointTransactions: "ranking_month_YYYY-MM_1st" / "ranking_year_YYYY_1st".
    //
    // v4.3.1 (hallazgo #7 del informe): la clave de periodo omitía
    // mes/año — tras el primer premio mensual, TODOS los meses
    // posteriores devolvían 409 (la marca "ranking_month_" matcheaba
    // cualquier mes). Ahora la clave incluye el periodo CONCRETO
    // (año-mes o año), igual que la reason que se escribe abajo.
    const periodId =
      period === 'month'
        ? `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}`
        : `${now.getFullYear() - 1}`;
    const periodKey = `ranking_${period}_${periodId}`;
    const alreadyAwarded = await db.pointTransaction.findFirst({
      where: { reason: { startsWith: periodKey } },
      select: { id: true },
    });
    if (alreadyAwarded) {
      return NextResponse.json(
        { success: false, error: `El período ${period} ya fue premiado anteriormente` },
        { status: 409 }
      );
    }

    // Obtener top 3 por capturas en el período (sin tumbas del sync)
    const rankings = await db.capture.groupBy({
      by: ['userId'],
      where: {
        captureDate: { gte: startDate, lte: endDate },
        deletedAt: null,
      },
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
      take: 3,
    });

    if (rankings.length === 0) {
      return NextResponse.json({
        success: false,
        message: `No hay capturas registradas en el período ${periodLabel}`,
      });
    }

    // Otorgar puntos en transacción
    const awarded = await db.$transaction(async (tx) => {
      const results: any[] = [];

      for (let i = 0; i < rankings.length; i++) {
        const rank = i + 1;
        const targetUserId = rankings[i].userId;
        const captures = rankings[i]._count.id;
        const points = RANK_POINTS[rank] || 0;

        if (points === 0) continue;

        // Upsert UserPoints
        await tx.userPoints.upsert({
          where: { userId: targetUserId },
          update: {
            totalPoints: { increment: points },
            pointsFromRanks: { increment: points },
            lastAwardDate: new Date(),
          },
          create: {
            userId: targetUserId,
            totalPoints: points,
            pointsFromRanks: points,
            lastAwardDate: new Date(),
          },
        });

        // Crear transacción
        await tx.pointTransaction.create({
          data: {
            userId: targetUserId,
            amount: points,
            reason: `ranking_${period}_${periodId}_${rank === 1 ? '1st' : rank === 2 ? '2nd' : '3rd'}`,
            description: `${rank}º lugar en ${periodLabel} (${captures} capturas)`,
          },
        });

        results.push({
          rank,
          userId: targetUserId,
          captures,
          points,
        });
      }

      return results;
    });

    return NextResponse.json({
      success: true,
      message: `Premiación ${periodLabel} completada. ${awarded.length} usuarios premiados.`,
      period: periodLabel,
      awarded,
    });
  } catch (error) {
    console.error('Error al otorgar puntos de ranking:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
