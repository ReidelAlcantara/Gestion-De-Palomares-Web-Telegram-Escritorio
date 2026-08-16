// ============================================
// API: /api/rankings - Rankings de Capturas Globales
// ============================================
// GET - Retorna rankings de los criadores con más capturas
// across TODOS los usuarios de la app.
//
// Query params:
//   - period: 'week' | 'month' | 'year' | 'all' (default: 'month')
//
// El ranking se calcula agregando las capturas de todos los
// usuarios en el período seleccionado.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'month';

    // Calcular fecha de inicio según el período
    const now = new Date();
    let startDate: Date;

    switch (period) {
      case 'week': {
        // Lunes de la semana actual
        const day = now.getDay();
        const diff = day === 0 ? 6 : day - 1; // Lunes = 0
        startDate = new Date(now);
        startDate.setDate(now.getDate() - diff);
        startDate.setHours(0, 0, 0, 0);
        break;
      }
      case 'month':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'year':
        startDate = new Date(now.getFullYear(), 0, 1);
        break;
      case 'all':
      default:
        startDate = new Date(0); // Desde el principio de los tiempos
        break;
    }

    // Agregar capturas por usuario en el período
    const rankings = await db.capture.groupBy({
      by: ['userId'],
      where: {
        captureDate: { gte: startDate },
      },
      _count: {
        id: true,
      },
      orderBy: {
        _count: {
          id: 'desc',
        },
      },
      take: 50, // Top 50
    });

    // Obtener datos de los usuarios (username, loftName, loftPhoto)
    const userIds = rankings.map(r => r.userId);
    const users = await db.user.findMany({
      where: { id: { in: userIds } },
      select: {
        id: true,
        username: true,
        loftName: true,
        loftPhoto: true,
        location: true,
      },
    });

    // Combinar rankings con datos de usuario
    const userMap = new Map(users.map(u => [u.id, u]));
    const result = rankings.map((r, index) => {
      const user = userMap.get(r.userId);
      return {
        rank: index + 1,
        userId: r.userId,
        username: user?.username || 'Anónimo',
        loftName: user?.loftName || null,
        loftPhoto: user?.loftPhoto || null,
        location: user?.location || null,
        captures: r._count.id,
        points: index === 0 ? 200 : index === 1 ? 120 : index === 2 ? 80 : 0,
        isCurrentUser: r.userId === userId,
      };
    });

    return NextResponse.json({
      period,
      startDate: startDate.toISOString(),
      endDate: now.toISOString(),
      rankings: result,
    });
  } catch (error) {
    console.error('Error al obtener rankings:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
