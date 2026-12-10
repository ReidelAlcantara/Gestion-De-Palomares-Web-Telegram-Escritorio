// ============================================
// API: /api/copilot/insights/materialize — TICK semanal del copiloto
// ============================================
// GET (protegido por CRON_SECRET o admin) — materializa el informe
// semanal de TODOS los palomares activos: actualiza la cache
// copilot_insights si cambió la semana ISO y crea la Notification
// COPILOT_INSIGHTS (relatedId idempotente por usuario+semana) con
// entrega lunes 09:00 UTC por el MISMO pipeline del bot.
//
// QUIÉN LLAMA: notifications-cron.yml (GitHub Actions, cada 15 min)
// pisa este tick ANTES de /api/notifications/process-pending — así el
// informe semanal entra sin infraestructura adicional (mismo patrón
// verificado de health/protocols/materialize y auctions/settle-due).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { materializeCopilotInsights } from '@/lib/copilot-insights';

const CRON_SECRET = process.env.CRON_SECRET || '';

export async function GET(request: NextRequest) {
  // Autorización FAIL-CLOSED: cron con secret O usuario admin
  const authHeader = request.headers.get('Authorization');
  const isCron = !!CRON_SECRET && authHeader === `Bearer ${CRON_SECRET}`;

  let isAdmin = false;
  if (!isCron) {
    try {
      const uid = await extractUserId(request);
      isAdmin = !!uid && (await isAdminUser(uid));
    } catch {
      isAdmin = false;
    }
  }

  if (!isCron && !isAdmin) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
  }

  try {
    const result = await materializeCopilotInsights();
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    console.error('[API COPILOT INSIGHTS MATERIALIZE] Error:', error);
    return NextResponse.json({ error: 'Tick del copiloto falló' }, { status: 500 });
  }
}
