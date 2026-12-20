// ============================================
// API: /api/tracks — Pistas GPS de telemetría (P7-2, V5 Fase H)
// ============================================
// GET  - Lista las pistas del usuario (resumen relacional: puntos,
//        distancia, duración — el contenido comprimido NO viaja).
// POST - Importa una pista: { name, format: 'gpx'|'kml', content }
//        (content = texto del archivo tal cual). Cuenta contra la
//        cuota Free (2) / Pro ilimitado. Función ONLINE declarada:
//        la importación necesita red y NO entra al espejo offline.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';
import { createTrack, listTracks } from '@/lib/tracks';
import { TrackParseError } from '@/lib/gpx-core';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    const tracks = await listTracks(userId);
    return NextResponse.json({ tracks });
  } catch (error) {
    console.error('Error al listar las pistas GPS:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar las pistas' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    // V5 Fase H (P7-2): cuota «Free básico / Pro completo» — Free
    // importa 2 pistas (prueba el ciclo con su reloj), Pro ilimitado.
    const quotaDeny = await requireFreeTierQuota(userId, 'gpsTrack');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const { name, format, content } = body ?? {};
    if (typeof name !== 'string' || !name.trim()) {
      return NextResponse.json(
        { error: 'Ponle un nombre a la pista (para reconocerla)' },
        { status: 400 },
      );
    }
    if (format !== 'gpx' && format !== 'kml') {
      return NextResponse.json(
        { error: 'El formato debe ser gpx o kml' },
        { status: 400 },
      );
    }
    if (typeof content !== 'string' || !content.trim()) {
      return NextResponse.json(
        { error: 'El contenido del archivo viene vacío — selecciona el GPX/KML de tu reloj' },
        { status: 400 },
      );
    }

    const track = await createTrack(userId, name, content, format);
    return NextResponse.json(track, { status: 201 });
  } catch (error) {
    // Errores de validación del motor (topes de puntos/bytes, archivo
    // sin puntos): 400 con el mensaje listo para la UI — el resto 500.
    if (error instanceof TrackParseError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    if ((error as { name?: string })?.name === 'TrackValidationError') {
      return NextResponse.json({ error: (error as Error).message }, { status: 400 });
    }
    console.error('Error al importar la pista GPS:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al importar la pista' },
      { status: 500 },
    );
  }
}
