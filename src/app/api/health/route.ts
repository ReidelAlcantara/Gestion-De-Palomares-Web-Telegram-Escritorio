// ============================================
// API: HEALTHCHECK - PalomaGest
// GET /api/health
// ============================================
// I-10 (auditoría 2026-11-10, acción P1-15): antes no existía NINGÚN
// endpoint de salud — un fallo de la BD pasaba desapercibido hasta que
// un usuario lo reportaba. Este endpoint:
//
//   - Pinge Neon con SELECT 1 (dependencia crítica real)
//   - Responde 200 {status:'ok'} o 503 {status:'error'} — el código
//     HTTP es lo único que un monitor necesita
//   - Es PÚBLICO a propósito: no expone nada sensible (la versión ya
//     la publica /api/version) y los healthchecks no deben pelear
//     con auth
//
// Lo consumen:
//   - .github/workflows/health-monitor.yml (cada 30 min, alerta por
//     el bot de Telegram si falla)
// ============================================

import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';

export async function GET() {
  const startedAt = Date.now();

  try {
    // Ping mínimo a la única dependencia crítica (Neon)
    await db.$queryRaw`SELECT 1`;

    return NextResponse.json(
      {
        status: 'ok',
        db: 'up',
        version: APP_VERSION,
        latencyMs: Date.now() - startedAt,
        timestamp: new Date().toISOString(),
      },
      { status: 200 }
    );
  } catch (error) {
    console.error('[HEALTH] Fallo del ping a la BD:', error instanceof Error ? error.message : error);
    return NextResponse.json(
      {
        status: 'error',
        db: 'down',
        version: APP_VERSION,
        timestamp: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
