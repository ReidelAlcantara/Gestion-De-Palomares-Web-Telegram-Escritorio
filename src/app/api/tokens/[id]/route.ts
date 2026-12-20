// ============================================
// API: /api/tokens/[id] — Revocar token de la API v1 (P7-1)
// ============================================
// DELETE - Revocación inmediata (fail-closed por fila: la
//          autenticación de la API v1 exige revokedAt NULL en CADA
//          petición — el corte es al instante, sin ventana de gracia).
//          Solo el dueño del token (userId verificado en el updateMany).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { revokeApiToken } from '@/lib/api-tokens';

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const revoked = await revokeApiToken(userId, id);
    if (!revoked) {
      // Token ajeno, ya revocado o inexistente: la misma respuesta
      // neutra (no filtrar cuál de las tres fue).
      return NextResponse.json({ error: 'Token no encontrado' }, { status: 404 });
    }
    return NextResponse.json({ revoked: true });
  } catch (error) {
    console.error('Error al revocar el token de API:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al revocar el token' },
      { status: 500 },
    );
  }
}
