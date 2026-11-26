// ============================================
// API: /api/pigeons/[id]/pedigree — árbol de 3 generaciones (v4.4.0)
// ============================================
// GET — árbol genealógico del ejemplar: padres y cuatro abuelos, con
// id/nombre/color/raza/sexo/rol/anilla por nodo. La UI del perfil lo
// dibuja como árbol visual y el PDF lo imprime como tabla.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { getPedigree } from '@/lib/pedigree';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const tree = await getPedigree(id, userId);
    if (!tree) {
      return NextResponse.json({ error: 'Paloma no encontrada' }, { status: 404 });
    }
    return NextResponse.json(tree);
  } catch (error) {
    console.error('Error obteniendo pedigree:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
