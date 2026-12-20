// ============================================
// API: /api/tracks/[id]/gpx — Re-export del original (P7-2)
// ============================================
// GET - Devuelve el archivo ORIGINAL byte a byte (descompresión de
//       la columna comprimida): lo que baja es EXACTAMENTE lo que el
//       usuario subió — sin re-serializar. Criterio de la fase
//       «GPX verificado»: importar → exportar preserva el viaje
//       (el roundtrip parse→serialize se prueba en el motor puro).
//       Content-Disposition para que el navegador lo descargue con
//       el nombre de la pista y extensión correcta.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { getTrackOriginalContent } from '@/lib/tracks';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }
    const track = await getTrackOriginalContent(userId, id);
    if (!track) {
      return NextResponse.json({ error: 'Pista no encontrada' }, { status: 404 });
    }

    // Nombre de archivo legible: espacios → guiones, extensión del
    // formato de origen (KML baja como kml — el original es el original).
    const safeName =
      track.name.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') ||
      'pista';
    const ext = track.sourceFormat === 'kml' ? 'kml' : 'gpx';

    return new NextResponse(track.content, {
      status: 200,
      headers: {
        'Content-Type': track.sourceFormat === 'kml' ? 'application/vnd.google-earth.kml+xml' : 'application/gpx+xml',
        'Content-Disposition': `attachment; filename="${safeName}.${ext}"`,
        // Sin caché: la pista puede borrarse y la respuesta es barata.
        'Cache-Control': 'no-store',
      },
    });
  } catch (error) {
    console.error('Error al exportar la pista GPS:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al exportar la pista' },
      { status: 500 },
    );
  }
}
