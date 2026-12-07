// ============================================
// API: /api/loft/members/[id] - Revocar un cuidador (V5 Fase A, P8-1)
// ============================================
// DELETE - El DUEÑO autenticado revoca el acceso de un cuidador de su
//          palomar. La fila NO se borra: pasa a status REVOKED con su
//          marca temporal (auditoría del equipo histórico, igual que
//          las bajas de palomas conservan el registro).
//
// Efecto inmediato: resolveLoftAccess valida status ACTIVE en CADA
// petición del cuidador — sin caché de membresía — de modo que en el
// siguiente request el acceso ya está cortado (criterio de salida del
// plan V5 Fase A: «cuidador registra y el dueño ve» funciona en ambos
// sentidos: el dueño también corta cuando quiere).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const { id } = await params;

    // Buscar la membresía ACOTADA al palomar del autenticado (where
    // compuesto: un dueño solo puede revocar de SU equipo; tocar la
    // membresía de otro palomar por ID es imposible).
    const membership = await db.loftMember.findFirst({
      where: { id, loftId: userId },
    });
    if (!membership) {
      // 404 genérico: no revela si la membresía existe en otro palomar.
      return NextResponse.json(
        { error: 'Ese cuidador no pertenece a tu equipo' },
        { status: 404 }
      );
    }

    if (membership.status === 'REVOKED') {
      // Idempotente: revocar dos veces no es un error (el estado final
      // ya se alcanzó) — mismo criterio de los soft deletes del repo.
      return NextResponse.json({ ok: true, status: 'REVOKED' });
    }

    await db.loftMember.update({
      where: { id: membership.id },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
      },
    });

    return NextResponse.json({ ok: true, status: 'REVOKED' });
  } catch (error) {
    console.error('Error al revocar un cuidador:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al revocar al cuidador' },
      { status: 500 }
    );
  }
}
