// ============================================
// API: /api/loft/members - Equipo del palomar del dueño (V5 Fase A, P8-1)
// ============================================
// GET - El DUEÑO autenticado lista los cuidadores de su palomar con
//       su estado (ACTIVO/REVOKED), fecha de ingreso y datos públicos
//       mínimos (username y nombre de palomar del cuidador — el mismo
//       nivel de exposición que ya tiene el mercado común del repo).
//
// Privacidad (plan V5 §7.4): solo el dueño ve su equipo; un cuidador
// consultando esta ruta recibe 403 (su lista vive en /api/loft/context).
// No se exponen emails ni IDs de Telegram de los cuidadores.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // Listar el equipo del propio palomar (el dueño es el autenticado:
    // no hay body ni query — imposible listar el equipo de otro).
    const members = await db.loftMember.findMany({
      where: { loftId: userId },
      orderBy: [{ status: 'asc' }, { joinedAt: 'desc' }],
      select: {
        id: true,
        status: true,
        role: true,
        joinedAt: true,
        revokedAt: true,
        member: {
          select: {
            username: true,
            loftName: true,
          },
        },
      },
    });

    return NextResponse.json({
      members: members.map((m) => ({
        id: m.id,
        username: m.member.username,
        loftName: m.member.loftName,
        role: m.role,
        status: m.status,
        joinedAt: m.joinedAt.toISOString(),
        revokedAt: m.revokedAt?.toISOString() ?? null,
      })),
    });
  } catch (error) {
    console.error('Error al listar el equipo del palomar:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar el equipo' },
      { status: 500 }
    );
  }
}
