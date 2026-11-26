// ============================================
// API: /api/pigeons/kinship — detector de consanguinidad (v4.4.0)
// ============================================
// GET ?a=<id>&b=<id> — parentesco entre dos ejemplares del propio
// palomar (hasta 3 generaciones). Lo consulta el formulario de cría
// al elegir la pareja y muestra el aviso ANTES de registrar el cruce.
//
// No bloquea el cruce (decisión del criador): informa con nombres,
// vía de cada ancestro común y clasificación (hermanos / medios
// hermanos / parientes / ascendiente directo).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { getKinship } from '@/lib/pedigree';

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

    const result = await getKinship(a, b, userId);
    if (result.unknown) {
      return NextResponse.json({ error: 'Ejemplar no encontrado' }, { status: 404 });
    }
    return NextResponse.json(result);
  } catch (error) {
    console.error('Error calculando parentesco:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
