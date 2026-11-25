// ============================================
// API: /api/settings/export/challenge (P1-07 step-up)
// ============================================
// POST — crea el código de un solo uso (6 dígitos, 10 min) para el
// export. Lo DEVUELVE en la respuesta (la UI lo muestra y el usuario
// lo re-introduce): la sesión robada no ve la pantalla donde aparece.
// El challenge pisa al anterior — un código vivo por usuario.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { createExportChallenge } from '@/lib/export-stepup';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const { code, expiresInSeconds } = createExportChallenge(userId);
    return NextResponse.json({ code, expiresInSeconds });
  } catch (error) {
    console.error('Error creando challenge de export:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
