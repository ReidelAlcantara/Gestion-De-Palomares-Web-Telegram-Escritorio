// ============================================
// API: /api/notifications/unread-count - Contador ligero
// ============================================
// GET - { count: <número de notificaciones PENDING> }
//
// v4.3.3 (P2-20 del informe de auditoría 2026-11-23): el Header
// pollaba /api/notifications?limit=50 cada 60 s y contaba en cliente
// — traía 50 filas completas para pintar un punto rojo y el tope
// quedaba en 50. Este endpoint responde UN número (count de PENDING
// en BD, sin límite) con un conteo índice (userId, status).
//
// Semántica: PENDING = creada y aún no entregada por Telegram (el
// job de 15 min la procesa). Es el "hay novedades" honesto del
// badge mientras no exista marcado de leídas.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const count = await db.notification.count({
      where: { userId, status: 'PENDING' },
    });

    return NextResponse.json({ count });
  } catch (error) {
    console.error('Error contando notificaciones pendientes:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
