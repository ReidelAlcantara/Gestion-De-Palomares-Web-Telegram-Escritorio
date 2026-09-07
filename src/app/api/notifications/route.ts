// ============================================
// API: /api/notifications - Listar Notificaciones
// ============================================
// GET - Retorna las notificaciones del usuario ordenadas por fecha.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(request.url);
    // v4.2.0 (auditoría B6): sanitizar limit — antes limit=abc → NaN →
    // error Prisma 500; limit negativo idem
    const rawLimit = parseInt(searchParams.get('limit') || '50', 10);
    const limit = Number.isInteger(rawLimit) ? Math.min(Math.max(rawLimit, 1), 200) : 50;
    const status = searchParams.get('status'); // PENDING, SENT, FAILED, CANCELLED

    const where: any = { userId: user.id };
    if (status) {
      where.status = status;
    }

    const notifications = await db.notification.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    return NextResponse.json(notifications);
  } catch (error) {
    console.error('Error al obtener notificaciones:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ============================================
// PATCH /api/notifications - Limpiar Feed
// Elimina las notificaciones ya ENVIADAS o FALLIDAS
// del usuario (las PENDING se conservan porque el cron
// aún debe enviarlas).
//
// Body: { action: 'clear-sent' }
// (antes este endpoint era un mock no-op que no hacía nada)
// ============================================
export async function PATCH(request: NextRequest) {
  try {
    // Exigir autenticación
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401 }
      );
    }

    const body = await request.json().catch(() => ({}));
    if (body?.action !== 'clear-sent') {
      return NextResponse.json(
        { error: 'Acción no válida. Usa { action: "clear-sent" }' },
        { status: 400 }
      );
    }

    // Eliminar notificaciones ya procesadas (SENT/FAILED/CANCELLED)
    const result = await db.notification.deleteMany({
      where: {
        userId,
        status: { in: ['SENT', 'FAILED', 'CANCELLED'] },
      },
    });

    return NextResponse.json({
      success: true,
      deleted: result.count,
    });
  } catch (error) {
    console.error('Error al limpiar notificaciones:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
