// ============================================
// API: /api/genetics/coi/[id] — COI de un ejemplar (V5 Fase B, P1)
// ============================================
// GET — coeficiente de consanguinidad del ejemplar sobre su pedigrí
// de 5 generaciones + los ancestros comunes que lo causan (nombre y
// generación por cada vía). Lo muestra el perfil («Genética») y lo
// consume el PDF exportado.
//
// Respuesta:
//   { coi: number|null, generations: 5, knownPositions, commonAncestors: [...] }
//   coi null = sin ancestros conocidos (no hay nada que calcular).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { computeCoiForPigeon } from '@/lib/genetics-db';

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

    const result = await computeCoiForPigeon(id, userId);
    if (!result) {
      return NextResponse.json({ error: 'Ejemplar no encontrado' }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error calculando COI:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
