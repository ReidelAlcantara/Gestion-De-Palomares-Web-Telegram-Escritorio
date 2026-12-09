// ============================================
// API: /api/badges — Vitrina de insignias (P6-7, V5 Fase F)
// ============================================
// GET - Catálogo versionado (del contrato puro BADGE_CATALOG — llega
//        completo al cliente para pintar progreso offline) + las
//        insignias ganadas del usuario con sus textos y nivel. Marca
//        las nuevas como VISTAS (seenAt — el aviso «¡insignia nueva!»
//        se consume al abrirla; idempotente).
//        POST /api/badges/evaluate es quien EVALÚA los hitos.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { BADGES_VERSION, BADGE_CATALOG, CATEGORY_METRIC, nextMilestone } from '@/lib/badges';
import { listUserBadges, markBadgesSeen, collectBadgeMetrics } from '@/lib/badges-db';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const [earned, metrics] = await Promise.all([
      listUserBadges(userId),
      collectBadgeMetrics(userId),
    ]);

    // Progreso hacia el PRÓXIMO hito por categoría (para las barras
    // de progreso de la vitrina — mismas métricas que la evaluación).
    const progress = BADGE_CATALOG.reduce<
      Record<string, { metric: number; next: number | null }>
    >((acc, badge) => {
      if (badge.category in acc) return acc;
      const metric = metrics[CATEGORY_METRIC[badge.category]];
      const next = nextMilestone(badge.category, metric);
      acc[badge.category] = { metric, next: next ? next.threshold : null };
      return acc;
    }, {});

    // Las nuevas se consumen al verlas (idempotente: updateMany del
    // seenAt null — replays no duplican efecto).
    const hasNew = earned.some((b) => !b.seen);
    if (hasNew) {
      await markBadgesSeen(userId);
    }

    return NextResponse.json({
      version: BADGES_VERSION,
      earned,
      progress,
      hasNew,
    });
  } catch (error) {
    console.error('Error al listar insignias:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar insignias' },
      { status: 500 }
    );
  }
}
