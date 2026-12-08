// ============================================
// API: /api/genetics/pair — COI de pareja (V5 Fase B, P1)
// ============================================
// GET ?a=<id>&b=<id> — COI esperado de la descendencia de la pareja
// (el dato que decide el planificador de cruces) + explicación:
// parentesco entre los progenitores y ancestros comunes con la
// generación por cada lado. Mantiene la SEMÁNTICA de v4.4.0: informa,
// NO bloquea — la decisión de cruzar parientes es del criador.
//
// Cache: PigeonKinshipCache (clave ordenada + sellos updatedAt).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { computePairCoiForPigeons } from '@/lib/genetics-db';

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const a = searchParams.get('a');
    const b = searchParams.get('b');
    if (!a || !b) {
      return NextResponse.json(
        { error: 'Faltan los ids de ambos ejemplares (?a=…&b=…)' },
        { status: 400 }
      );
    }
    if (a === b) {
      return NextResponse.json(
        { error: 'Un cruce necesita dos ejemplares distintos' },
        { status: 400 }
      );
    }

    const result = await computePairCoiForPigeons(a, b, userId);
    if (!result) {
      return NextResponse.json({ error: 'Ejemplar no encontrado' }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error calculando COI de pareja:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
