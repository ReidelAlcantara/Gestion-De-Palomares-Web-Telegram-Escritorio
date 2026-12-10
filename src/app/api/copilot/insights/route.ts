// ============================================
// API: /api/copilot/insights — Hallazgos semanales (P5-2, V5 Fase G)
// ============================================
// GET - Devuelve el informe semanal cacheado del usuario (la cache
//      copilot_insights: una fila por usuario, refrescada cuando
//      cambia la semana ISO). Si no existe aún, se genera AHORA
//      (primera vez que el usuario abre el panel) — siempre con
//      datos reales de la cuenta. Función Pro (plan §7.3).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { isoWeekOf, computeInsightSignals } from '@/lib/copilot-insights';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // V5 Fase G (plan §7.3): los hallazgos del copiloto son Pro.
    const proDeny = await requireProFeature(userId, 'copilot');
    if (proDeny) return proDeny;

    const isoWeek = isoWeekOf(new Date());
    const cached = await db.copilotInsight.findUnique({ where: { userId } });

    // Cache vigente (misma semana ISO): se sirve tal cual — se genera
    // UNA VEZ por palomar por semana, no por usuario conectado.
    if (cached && cached.isoWeek === isoWeek) {
      return NextResponse.json({
        isoWeek: cached.isoWeek,
        signals: {
          capturesTrend: cached.capturesTrend,
          inbreedingAlert: cached.inbreedingAlert,
          withdrawalAlert: cached.withdrawalAlert,
        },
        generatedAt: cached.generatedAt,
      });
    }

    // Primera vez de la semana (o primera vez EVER): generar y cachear
    const signals = await computeInsightSignals(userId);
    const saved = await db.copilotInsight.upsert({
      where: { userId },
      create: { userId, isoWeek, ...signals },
      update: { isoWeek, ...signals, generatedAt: new Date() },
    });

    return NextResponse.json({
      isoWeek: saved.isoWeek,
      signals,
      generatedAt: saved.generatedAt,
    });
  } catch (error) {
    console.error('[API COPILOT INSIGHTS] Error:', error);
    return NextResponse.json({ error: 'No se pudo cargar el informe semanal' }, { status: 500 });
  }
}
