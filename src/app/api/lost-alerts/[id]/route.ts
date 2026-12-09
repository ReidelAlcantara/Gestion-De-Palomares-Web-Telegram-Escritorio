// ============================================
// API: /api/lost-alerts/[id] — Ciclo del autor (P6-5, V5 Fase F)
// ============================================
// PATCH - Solo el AUTOR de la alerta:
//          · found: la paloma apareció (FOUND + resolvedAt — el final
//            feliz que la tira comunitaria enseña y libera el cupo).
//          · cancel: retirar la alerta activa (CANCELLED).
//         Append de estado — nunca se borra el historial.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;

    const body = await request.json().catch(() => null);
    const action = typeof body?.action === 'string' ? body.action : '';

    const alert = await db.lostAlert.findUnique({
      where: { id },
      select: { id: true, userId: true, status: true },
    });
    if (!alert) {
      return NextResponse.json({ error: 'Alerta no encontrada' }, { status: 404 });
    }
    if (alert.userId !== userId) {
      return NextResponse.json(
        { error: 'Solo el autor puede gestionar su alerta' },
        { status: 403 }
      );
    }
    if (alert.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'La alerta ya está resuelta (histórico append)' },
        { status: 409 }
      );
    }

    if (action === 'found') {
      const updated = await db.lostAlert.update({
        where: { id },
        data: { status: 'FOUND', resolvedAt: new Date() },
      });
      return NextResponse.json({
        id,
        status: updated.status,
        resolvedAt: updated.resolvedAt?.toISOString(),
      });
    }
    if (action === 'cancel') {
      const updated = await db.lostAlert.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      return NextResponse.json({ id, status: updated.status });
    }

    return NextResponse.json(
      { error: 'Acción desconocida (found | cancel)' },
      { status: 400 }
    );
  } catch (error) {
    console.error('Error al gestionar la alerta «se busca»:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al gestionar la alerta' },
      { status: 500 }
    );
  }
}
