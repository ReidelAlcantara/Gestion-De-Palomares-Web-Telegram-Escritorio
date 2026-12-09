// ============================================
// API: /api/clubs/[id]/members — Gestión de membresías (P4-1)
// ============================================
// GET    - El ORGANIZADOR lista las membresías del club (auditoría del
//          roster: activos, revocados, con fecha de ingreso).
// PATCH  - El ORGANIZADOR revoca/reactiva la membresía de un miembro
//          (revocación corta el acceso en la siguiente petición — sin
//          ventana de gracia, mismo contrato de la Fase A).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { isClubOrganizer } from '@/lib/clubs';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    if (!(await isClubOrganizer(userId, id))) {
      return NextResponse.json(
        { error: 'Solo el organizador puede ver el roster completo del club' },
        { status: 403 },
      );
    }

    const memberships = await db.clubMembership.findMany({
      where: { clubId: id },
      include: { user: { select: { username: true, loftName: true } } },
      orderBy: [{ status: 'asc' }, { joinedAt: 'asc' }],
    });

    return NextResponse.json(
      memberships.map((m) => ({
        id: m.id,
        username: m.user.username,
        loftName: m.user.loftName,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
        revokedAt: m.revokedAt?.toISOString() ?? null,
      })),
    );
  } catch (error) {
    console.error('Error al listar membresías:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params; // clubId
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    if (!(await isClubOrganizer(userId, id))) {
      return NextResponse.json(
        { error: 'Solo el organizador puede gestionar las membresías' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const memberId = typeof body?.memberId === 'string' ? body.memberId : '';
    const revoke = body?.revoke !== false; // default: revocar

    if (!memberId) {
      return NextResponse.json({ error: 'memberId es requerido' }, { status: 400 });
    }
    if (memberId === userId) {
      return NextResponse.json(
        { error: 'No puedes revocar tu propia membresía de organizador' },
        { status: 409 },
      );
    }

    const membership = await db.clubMembership.findUnique({
      where: { clubId_userId: { clubId: id, userId: memberId } },
    });
    if (!membership) {
      return NextResponse.json({ error: 'Ese usuario no es miembro del club' }, { status: 404 });
    }

    const updated = await db.clubMembership.update({
      where: { id: membership.id },
      data: revoke
        ? { status: 'REVOKED', revokedAt: new Date() }
        : { status: 'ACTIVE', revokedAt: null },
    });

    return NextResponse.json({
      id: updated.id,
      status: updated.status,
      revokedAt: updated.revokedAt?.toISOString() ?? null,
    });
  } catch (error) {
    console.error('Error al actualizar membresía:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
