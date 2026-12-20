// ============================================
// API: /api/export/csv — Exportación a hoja de cálculo (P7-3)
// ============================================
// GET ?type=pigeons|captures — CSV en convención española (; y coma
// decimal, BOM UTF-8 — ver src/lib/csv-export.ts) para Excel del
// nicho. Función Pro (requireProFeature 'export', misma compuerta
// del respaldo completo): es la pieza de «sacar los datos» del plan.
// Lectura única por petición (sin paginación: los listados topean en
// 200 por la regla global — el CSV es para el palomar entero).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import {
  CAPTURE_CSV_HEADERS,
  PIGEON_CSV_HEADERS,
  toCsv,
  type CsvRow,
} from '@/lib/csv-export';
import { computeVelocityMPerMin } from '@/lib/speed';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    // P7-3: la exportación de datos es función Pro (misma compuerta
    // del respaldo JSON — «exportar tus datos» se paga una vez).
    const proDeny = await requireProFeature(userId, 'export');
    if (proDeny) return proDeny;

    const { searchParams } = new URL(request.url);
    const type = searchParams.get('type') === 'captures' ? 'captures' : 'pigeons';

    let csv: string;
    if (type === 'captures') {
      const captures = await db.capture.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ captureDate: 'desc' }, { createdAt: 'desc' }],
        include: {
          capturerPigeon: { select: { name: true } },
          round: { select: { distanceKm: true, releaseTime: true } },
        },
      });
      // Velocidad con el MISMO motor puro del ranking (distancia de la
      // jornada ÷ tiempo de vuelo — cero deriva con la app).
      const rows: CsvRow[] = captures.map((c) => ({
        'Fecha': c.captureDate.toISOString().slice(0, 10),
        'Hora': c.captureTime ?? '',
        'Seductor': c.capturerPigeon?.name ?? '',
        'Capturada': c.capturedName,
        'Anilla capturada': c.ringNumber ?? '',
        'Jornada': c.roundId ? 'Sí' : 'Suelta',
        'Clima': c.weatherConditions ?? '',
        'Viento': c.windDirection ?? '',
        'Velocidad (m/min)': computeVelocityMPerMin(
          c.round?.distanceKm,
          c.round?.releaseTime,
          c.captureTime,
        ),
        'Rival': c.rival ?? '',
        'Observaciones': c.observations ?? '',
      }));
      csv = toCsv([...CAPTURE_CSV_HEADERS], rows);
    } else {
      const pigeons = await db.pigeon.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }],
      });
      const rows: CsvRow[] = pigeons.map((p) => ({
        'Nombre': p.name,
        'Anilla': p.ringNumber ?? '',
        'Chip/RFID': p.chipCode ?? '',
        'Sexo': p.sex,
        'Rol': p.role,
        'Color': p.color,
        'Raza': p.breed ?? '',
        'Nacimiento': p.birthDate?.toISOString().slice(0, 10) ?? '',
        'Estado': p.status,
        'Linaje': p.lineageName ?? '',
        'Ojo': p.eyeColor ?? '',
        'Plumaje': p.featherPattern ?? '',
        'Observaciones': p.observations ?? '',
      }));
      csv = toCsv([...PIGEON_CSV_HEADERS], rows);
    }

    return new NextResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="palomagest-${type}-${new Date().toISOString().slice(0, 10)}.csv"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error al exportar CSV:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al exportar el CSV' },
      { status: 500 },
    );
  }
}
