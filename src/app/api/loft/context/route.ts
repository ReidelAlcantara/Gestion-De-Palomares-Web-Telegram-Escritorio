// ============================================
// API: /api/loft/context - Colaboraciones del usuario (V5 Fase A, P8-1)
// ============================================
// GET - Lista los palomares donde el usuario autenticado es cuidador
//       (membresías ACTIVAS), con el nombre del dueño y de su palomar.
//
// Propósito: el cliente de "modo cuidador" (Configuración → Equipo)
// usa esta ruta para (1) mostrar los palomares donde colabora,
// (2) conmutar el contexto activo y (3) volver al propio. Es la MISMA
// información que valida resolveLoftAccess en cada petición — el
// cliente solo la refleja, el servidor sigue siendo la autoridad.
//
// Privacidad: devuelve EXCLUSIVAMENTE los palomares del propio
// usuario (where memberId = autenticado) — jamás los de terceros.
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

    // Membresías activas del usuario como cuidador
    const memberships = await db.loftMember.findMany({
      where: { memberId: userId, status: 'ACTIVE' },
      orderBy: { joinedAt: 'asc' },
      select: {
        joinedAt: true,
        loft: {
          select: {
            id: true,
            username: true,
            loftName: true,
          },
        },
      },
    });

    return NextResponse.json({
      memberships: memberships.map((m) => ({
        loftId: m.loft.id,
        ownerUsername: m.loft.username,
        loftName: m.loft.loftName,
        joinedAt: m.joinedAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Error al listar colaboraciones del cuidador:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar tus colaboraciones' },
      { status: 500 }
    );
  }
}
