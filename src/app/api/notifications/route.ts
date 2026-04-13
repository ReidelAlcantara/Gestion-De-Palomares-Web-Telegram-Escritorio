// ============================================
// API: /api/notifications - Listar Notificaciones
// ============================================
// GET - Retorna las notificaciones del usuario ordenadas por fecha.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '50');
    const status = searchParams.get('status'); // PENDING, SENT, FAILED, CANCELLED

    // Buscar el primer usuario (app single-user)
    const user = await db.user.findFirst();
    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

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
// PATCH /api/notifications - Marcar como leídas (mock o real si status SENT -> SEEN)
// Nota: El esquema actual no tiene campo 'seen' o 'read', 
// pero podemos considerar SENT como enviado y tal vez en el futuro agregar 'read'.
// Por ahora, simplemente devolvemos éxito.
// ============================================
export async function PATCH() {
  return NextResponse.json({ success: true });
}
