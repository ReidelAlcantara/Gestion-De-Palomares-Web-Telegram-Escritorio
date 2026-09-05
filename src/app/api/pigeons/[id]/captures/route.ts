// ============================================
// API: /api/pigeons/[id]/captures - Capturas de una Paloma
// ============================================
// GET - Retorna todas las capturas donde esta paloma
//        participa (como capturadora o capturada), ordenadas
//        por fecha descendente.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id: pigeonId } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Verificar que la paloma exista y pertenezca al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id: pigeonId } });
    if (!pigeon || pigeon.userId !== userId) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso' },
        { status: 404 }
      );
    }

    // Obtener capturas donde esta paloma es la capturadora
    const asCapturer = await db.capture.findMany({
      where: {
        deletedAt: null,
        userId,
        capturerPigeonId: pigeonId,
      },
      include: {
        capturerPigeon: {
          select: { id: true, name: true, color: true, sex: true },
        },
      },
      orderBy: { captureDate: 'desc' },
    });

    // Formatear respuesta
    const formattedCaptures = asCapturer.map((c) => ({
      id: c.id,
      role: 'CAPTURADOR',
      capturedName: c.capturedName,
      capturedColor: c.capturedColor,
      capturedSex: c.capturedSex,
      capturedBreed: c.capturedBreed,
      ringNumber: c.ringNumber,
      weatherConditions: c.weatherConditions,
      captureDate: c.captureDate.toISOString(),
      captureTime: c.captureTime,
      observations: c.observations,
      createdAt: c.createdAt.toISOString(),
    }));

    return NextResponse.json(formattedCaptures);
  } catch (error) {
    console.error('Error al obtener capturas de la paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
