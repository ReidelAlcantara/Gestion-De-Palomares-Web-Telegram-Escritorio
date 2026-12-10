// ============================================
// API: /api/copilot/forecast — Pronóstico de temporada (P5-5, V5 Fase G)
// ============================================
// GET ?season=<id> — proyección ESTADÍSTICA de las capturas restantes
// de la temporada del usuario: ritmo observado (media diaria real),
// estimación central con INTERVALOS 68 %/95 % y etiquetado explícito
// de estimación (plan: «nunca promesa de resultados»).
//
// La temporada es SIEMPRE del usuario que pregunta (404 si es ajena)
// y la proyección se calcula sobre sus capturas reales de la Season
// (capturas con round de esa temporada o suelta vinculada).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { forecastSeason } from '@/lib/copilot-forecast';
import { checkCopilotQuota } from '@/lib/copilot-quota';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // V5 Fase G (plan §7.3): el pronóstico del copiloto es Pro.
    const proDeny = await requireProFeature(userId, 'copilot');
    if (proDeny) return proDeny;

    // El pronóstico consulta datos pero no es «una pregunta»: cuenta a
    // la cuota con la misma regla (límite diario del copiloto Pro).
    const quota = await checkCopilotQuota(userId);
    if (!quota.allowed) {
      return NextResponse.json(
        {
          error: `Has agotado tus ${quota.used} consultas de hoy. El límite diario se reinicia a medianoche (UTC).`,
          code: 'COPILOT_QUOTA_EXCEEDED',
        },
        { status: 429 }
      );
    }

    const { searchParams } = new URL(request.url);
    const seasonId = searchParams.get('season');
    if (!seasonId) {
      return NextResponse.json({ error: 'Falta la temporada (?season=…)' }, { status: 400 });
    }

    // Temporada del usuario (aislamiento por cuenta)
    const season = await db.season.findFirst({
      where: { id: seasonId, userId, deletedAt: null },
      select: { id: true, name: true, startDate: true, endDate: true },
    });
    if (!season) {
      return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
    }

    // Ventana de la temporada: inicio/fin reales, con default 1-ene →
    // hoy+60d si la temporada no declara fechas (informativas en v4).
    const now = new Date();
    const start = season.startDate ?? new Date(now.getFullYear(), 0, 1);
    const end = season.endDate ?? new Date(now.getFullYear(), 11, 31);

    // Capturas de la temporada: jornada de la Season (roundId → round
    // → seasonId) o captura suelta DENTRO de la ventana
    const [captures, roundIds] = await Promise.all([
      db.capture.findMany({
        where: {
          userId,
          captureDate: { gte: start, lte: end },
          round: { is: null },
        },
        select: { captureDate: true },
      }),
      db.round.findMany({
        where: { userId, seasonId: season.id, deletedAt: null },
        select: { id: true, date: true },
      }),
    ]);
    const roundCaptures = roundIds.length
      ? await db.capture.findMany({
          where: { userId, roundId: { in: roundIds.map(r => r.id) } },
          select: { captureDate: true },
        })
      : [];

    const allDates = [...captures, ...roundCaptures].map(c => new Date(c.captureDate).getTime());
    const soFar = allDates.filter(t => t <= now.getTime()).length;

    // Días transcurridos/pendientes sobre la ventana REAL
    const daysElapsed = Math.max(1, Math.ceil((now.getTime() - start.getTime()) / 86_400_000));
    const daysRemaining = Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86_400_000));

    if (daysRemaining === 0) {
      return NextResponse.json({
        season: { id: season.id, name: season.name },
        text: `La temporada «${season.name}» ya cerró (o su fin es hoy): no quedan días por proyectar. Cierre con ${soFar} capturas registradas en su ventana.`,
        forecast: null,
      });
    }

    const forecast = forecastSeason(soFar, daysElapsed, daysRemaining);
    if (!forecast) {
      return NextResponse.json({ error: 'La temporada no tiene datos para proyectar' }, { status: 422 });
    }

    return NextResponse.json({
      season: { id: season.id, name: season.name },
      capturesSoFar: soFar,
      daysElapsed,
      forecast: {
        expected: forecast.expected,
        interval68: [forecast.low68, forecast.high68],
        interval95: [forecast.low95, forecast.high95],
      },
      text: forecast.text,
    });
  } catch (error) {
    console.error('[API COPILOT FORECAST] Error:', error);
    return NextResponse.json({ error: 'El pronóstico no pudo calcularse' }, { status: 500 });
  }
}
