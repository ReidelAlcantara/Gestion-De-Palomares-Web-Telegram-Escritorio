// ============================================
// API: /api/tracks/[id] — Detalle y borrado de pista (P7-2)
// ============================================
// GET    - Resumen de la pista (misma forma del listado).
// DELETE - Borra la pista (dureza del diseño: no es entidad
//          sincronizada, sin tumba — borra la fila y libera el cupo
//          Free al instante). Solo el dueño (verificación por fila).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { deleteTrack, getTrack } from '@/lib/tracks';

export async function GET(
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
    const track = await getTrack(userId, id);
    if (!track) {
      return NextResponse.json({ error: 'Pista no encontrada' }, { status: 404 });
    }
    return NextResponse.json(track);
  } catch (error) {
    console.error('Error al consultar la pista GPS:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar la pista' },
      { status: 500 },
    );
  }
}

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
    const deleted = await deleteTrack(userId, id);
    if (!deleted) {
      return NextResponse.json({ error: 'Pista no encontrada' }, { status: 404 });
    }
    return NextResponse.json({ deleted: true });
  } catch (error) {
    console.error('Error al borrar la pista GPS:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al borrar la pista' },
      { status: 500 },
    );
  }
}
