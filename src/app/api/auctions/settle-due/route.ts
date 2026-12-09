// ============================================
// API: /api/auctions/settle-due — TICK de cierre de subastas (P6-2)
// ============================================
// GET (protegido por CRON_SECRET o admin) — cierra las subastas OPEN
// vencidas y materializa el aviso AUCTION_WON al ganador por el
// MISMO pipeline del bot (Notification + relatedId dedupe). Mismo
// contrato que /api/health/protocols/materialize de la Fase C: el
// workflow notifications-cron.yml pisa este tick cada 15 min ANTES de
// /api/notifications/process-pending. Idempotente: replays seguros.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { closeDueAuctions } from '@/lib/auctions-db';

// Secret de cron (mismo patrón del tick sanitario: Bearer del workflow
// o admin por sesión para pruebas manuales). FAIL-CLOSED sin secret.
const CRON_SECRET = process.env.CRON_SECRET || '';

async function handle(request: NextRequest) {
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
    const result = await closeDueAuctions(new Date());
    return NextResponse.json({
      success: true,
      message: `Subastas: ${result.scanned} vencidas revisadas, ${result.closed} cerradas, ${result.winnersNotified} ganadores notificados${result.errors ? `, ${result.errors} errores` : ''}`,
      ...result,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error('Error cerrando subastas vencidas:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al cerrar subastas' },
      { status: 500 }
    );
  }
}

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
