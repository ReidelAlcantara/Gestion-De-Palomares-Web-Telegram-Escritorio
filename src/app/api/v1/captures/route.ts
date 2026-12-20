// ============================================
// API: /api/v1/captures — Registro de capturas (P7-1)
// ============================================
// GET - Capturas del dueño del token (orden cronológico inverso).
//       El feed alimenta los mismos análisis que la app (tendencia
//       de capturas del copiloto): id de la captora + fecha/hora +
//       clima + jornada. Solo lectura, sin PII de terceros (la
//       capturada es una paloma del nicho: nombre/anilla/color).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authenticateV1 } from '@/lib/api-v1';

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

export async function GET(request: NextRequest) {
  const auth = await authenticateV1(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const limitRaw = Number(searchParams.get('limit') ?? DEFAULT_LIMIT);
    const offsetRaw = Number(searchParams.get('offset') ?? 0);
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.trunc(limitRaw), 1), MAX_LIMIT) : DEFAULT_LIMIT;
    const offset = Number.isFinite(offsetRaw) && offsetRaw > 0 ? Math.trunc(offsetRaw) : 0;

    const where = { userId: auth.userId, deletedAt: null };

    const [rows, total] = await Promise.all([
      db.capture.findMany({
        where,
        orderBy: [{ captureDate: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
        take: limit,
        skip: offset,
        include: {
          capturerPigeon: { select: { id: true, name: true } },
        },
      }),
      db.capture.count({ where }),
    ]);

    const data = rows.map((c) => ({
      id: c.id,
      capturer: c.capturerPigeon
        ? { id: c.capturerPigeon.id, name: c.capturerPigeon.name }
        : null,
      capturedName: c.capturedName,
      ringNumber: c.ringNumber,
      capturedColor: c.capturedColor,
      capturedSex: c.capturedSex,
      capturedBreed: c.capturedBreed,
      captureDate: c.captureDate.toISOString().slice(0, 10),
      captureTime: c.captureTime,
      weatherConditions: c.weatherConditions,
      windDirection: c.windDirection,
      windSpeedKmh: c.windSpeedKmh,
      temperatureC: c.temperatureC,
      roundId: c.roundId,
      observations: c.observations,
      createdAt: c.createdAt.toISOString(),
    }));

    return NextResponse.json({ data, meta: { total, limit, offset } });
  } catch (error) {
    console.error('Error en /api/v1/captures:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar las capturas' },
      { status: 500 },
    );
  }
}
