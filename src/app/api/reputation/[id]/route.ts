// ============================================
// API: /api/reputation/[id] — Resumen público de reputación (P6-3)
// ============================================
// GET - Reputación del usuario [id] como vendedor y comprador
//        (promedio + número de valoraciones, SOLO de subastas
//        verificadas) + subastas ganadas sin pagar (constancia que
//        «afecta reputación», plan §6.6). Autenticado cualquiera: la
//        reputación es PÚBLICA dentro de la comunidad (misma regla
//        que ver el mercado de otros usuarios).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { getReputation } from '@/lib/auctions-db';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { id } = await params;

    const user = await db.user.findUnique({
      where: { id },
      select: { id: true, username: true, loftName: true },
    });
    if (!user) {
      return NextResponse.json({ error: 'Usuario no encontrado' }, { status: 404 });
    }

    const reputation = await getReputation(id);
    return NextResponse.json({
      userId: user.id,
      username: user.username,
      loftName: user.loftName,
      ...reputation,
    });
  } catch (error) {
    console.error('Error al consultar la reputación:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar la reputación' },
      { status: 500 }
    );
  }
}
