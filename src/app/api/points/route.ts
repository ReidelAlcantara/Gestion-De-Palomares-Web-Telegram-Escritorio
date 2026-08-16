// ============================================
// API: /api/points - Puntos del Usuario
// ============================================
// GET - Retorna los puntos acumulados del usuario autenticado
//   + historial de transacciones
//   + progreso hacia canje de licencia (500 pts = 1 año)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

// Puntos necesarios para 1 año de licencia
const POINTS_FOR_LICENSE = 500;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // Obtener o crear UserPoints
    let userPoints = await db.userPoints.findUnique({
      where: { userId },
    });

    if (!userPoints) {
      userPoints = await db.userPoints.create({
        data: { userId },
      });
    }

    // Obtener historial de transacciones (últimas 50)
    const transactions = await db.pointTransaction.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });

    // Calcular progreso hacia licencia
    const availablePoints = userPoints.totalPoints - userPoints.pointsRedeemed;
    const progressPercent = Math.min(100, (availablePoints / POINTS_FOR_LICENSE) * 100);
    const pointsNeeded = Math.max(0, POINTS_FOR_LICENSE - availablePoints);

    return NextResponse.json({
      points: {
        total: userPoints.totalPoints,
        fromCompetitions: userPoints.pointsFromComps,
        fromRankings: userPoints.pointsFromRanks,
        redeemed: userPoints.pointsRedeemed,
        available: availablePoints,
      },
      licenseProgress: {
        pointsNeeded: POINTS_FOR_LICENSE,
        pointsCurrent: availablePoints,
        pointsRemaining: pointsNeeded,
        progressPercent: Math.round(progressPercent),
        canRedeem: availablePoints >= POINTS_FOR_LICENSE,
      },
      lastAwardDate: userPoints.lastAwardDate?.toISOString() || null,
      transactions: transactions.map(t => ({
        ...t,
        createdAt: t.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Error al obtener puntos:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
