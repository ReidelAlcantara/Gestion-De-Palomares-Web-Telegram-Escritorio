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

    // Buscar el usuario específico o el primero (para compatibilidad)
    let user = userId 
      ? await db.user.findUnique({ where: { id: userId } })
      : await db.user.findFirst();

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    const { searchParams } = new URL(request.url);
    const limit = parseInt(searchParams.get('limit') || '50');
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
// PATCH /api/notifications - Marcar como leídas (mock o real si status SENT -> SEEN)
// Nota: El esquema actual no tiene campo 'seen' o 'read', 
// pero podemos considerar SENT como enviado y tal vez en el futuro agregar 'read'.
// Por ahora, simplemente devolvemos éxito.
// ============================================
export async function PATCH() {
  return NextResponse.json({ success: true });
}
