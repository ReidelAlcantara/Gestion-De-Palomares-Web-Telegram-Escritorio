// ============================================
// API: /api/health/protocols/materialize — TICK del calendario sanitario
// ============================================
// GET (protegido por CRON_SECRET o admin) — materializa los
// recordatorios de las ocurrencias de [ayer, hoy+3 días] como
// Notification HEALTH_PROTOCOL. Idempotente por relatedId
// (`protocol:{id}:{fecha}`): replays del tick cada 15 min NO duplican.
//
// QUIÉN LLAMA: el workflow notifications-cron.yml (GitHub Actions, cada
// 15 min) pisa este tick ANTES de /api/notifications/process-pending —
// así los recordatorios del calendario entran por el MISMO pipeline del
// bot sin infraestructura adicional (Vercel Hobby ya agota sus 2 crons
// en el snapshot mensual y el recompute de genética).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { materializeProtocolReminders } from '@/lib/health-protocols';

// Secret de cron (mismo patrón que /api/notifications/process-pending:
// Bearer del workflow, o admin por sesión para pruebas manuales)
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
    const result = await materializeProtocolReminders(new Date());
    return NextResponse.json({
      success: true,
      message: `Calendario sanitario: ${result.protocolsScanned} planes revisados, ${result.remindersCreated} recordatorios nuevos`,
      ...result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Error materializando el calendario sanitario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al materializar el calendario' },
      { status: 500 },
    );
  }
}
