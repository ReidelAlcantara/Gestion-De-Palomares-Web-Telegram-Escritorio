// ============================================
// API: /api/badges/evaluate — Evaluación de hitos (P6-7, V5 Fase F)
// ============================================
// POST - Cuenta las métricas de uso REAL del usuario, desbloquea las
//        insignias nuevas (idempotente por unique userId+badgeId) y
//        materializa una Notification BADGE_EARNED por cada una (la
//        entrega el MISMO pipeline del bot de 15 min). Criterio de
//        aceptación de la fase: «insignia otorgada al alcanzar el
//        hito programado». Siembra el catálogo idempotente antes.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { evaluateUserBadges } from '@/lib/badges-db';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const result = await evaluateUserBadges(userId);
    return NextResponse.json({
      metrics: result.metrics,
      newBadges: result.newBadges,
      totalEarned: result.totalEarned,
    });
  } catch (error) {
    console.error('Error al evaluar insignias:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al evaluar insignias' },
      { status: 500 }
    );
  }
}
