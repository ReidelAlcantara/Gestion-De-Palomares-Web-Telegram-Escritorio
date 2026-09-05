// ============================================
// API: /api/captures/by-pigeon - Capturas por Paloma
// ============================================
// GET - Obtener todas las capturas realizadas por una
//       paloma específica, ordenadas por fecha descendente.
//       Incluye estadísticas: total, del mes actual, etc.
//
// Parámetro de query requerido:
//   - pigeonId: ID de la paloma captora
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

// ============================================
// GET /api/captures/by-pigeon?pigeonId=xxx
// Retorna:
//   - captures: lista de capturas de la paloma
//   - stats: objeto con estadísticas
//     - total: total de capturas
//     - thisMonth: capturas del mes actual
//     - thisYear: capturas del año actual
//     - lastCaptureDate: fecha de la última captura
// ============================================
export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const pigeonId = searchParams.get('pigeonId');

    if (!pigeonId) {
      return NextResponse.json(
        { error: 'El parámetro pigeonId es requerido' },
        { status: 400 }
      );
    }

    // Verificar que la paloma existe y pertenece al usuario
    const pigeon = await db.pigeon.findUnique({
      where: { id: pigeonId },
      select: {
        id: true,
        name: true,
        color: true,
        role: true,
        sex: true,
        photo: true,
        status: true,
        userId: true,
      },
    });

    if (!pigeon || (pigeon.userId !== userId)) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso' },
        { status: 404 }
      );
    }

    // Obtener todas las capturas de la paloma (y del usuario)
    const captures = await db.capture.findMany({
      where: { 
        deletedAt: null,
        capturerPigeonId: pigeonId,
        userId, // filtro estricto por usuario (Fase 0)
      },
      orderBy: { captureDate: 'desc' },
    });

    // Calcular estadísticas
    const now = new Date();
    const currentMonth = now.getMonth();
    const currentYear = now.getFullYear();

    const thisMonth = captures.filter((c) => {
      const date = new Date(c.captureDate);
      return date.getMonth() === currentMonth && date.getFullYear() === currentYear;
    }).length;

    const thisYear = captures.filter((c) => {
      const date = new Date(c.captureDate);
      return date.getFullYear() === currentYear;
    }).length;

    // Calcular capturas por mes (últimos 6 meses)
    const monthlyCounts: { month: string; count: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(currentYear, currentMonth - i, 1);
      const m = d.getMonth();
      const y = d.getFullYear();
      const count = captures.filter((c) => {
        const date = new Date(c.captureDate);
        return date.getMonth() === m && date.getFullYear() === y;
      }).length;
      // Nombre del mes en español
      const monthNames = [
        'Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun',
        'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic',
      ];
      monthlyCounts.push({
        month: `${monthNames[m]} ${y}`,
        count,
      });
    }

    return NextResponse.json({
      pigeon,
      captures,
      stats: {
        total: captures.length,
        thisMonth,
        thisYear,
        lastCaptureDate: captures.length > 0
          ? captures[0].captureDate.toISOString()
          : null,
        monthlyCounts,
      },
    });
  } catch (error) {
    console.error('Error al obtener capturas por paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
