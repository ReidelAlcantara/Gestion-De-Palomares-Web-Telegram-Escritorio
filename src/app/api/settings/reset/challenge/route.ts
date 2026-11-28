// ============================================
// API: /api/settings/reset/challenge (PG-25 step-up)
// ============================================
// POST — crea el código de un solo uso (6 dígitos, 10 min) para el
// BORRADO TOTAL del palomar. Mismo mecanismo persistido del export
// (v4.9.0, auditoría 2026-11-28, PG-09+PG-25): la operación
// destructiva exige, además del confirm textual "RESET", un código
// que la UI muestra y el usuario re-introduce.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { createStepUpChallenge } from '@/lib/export-stepup';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Rate limit por usuario: 5 códigos / 10 min (misma política del
    // export — sin límite, un atacante con el token podía pisar en
    // bucle el código del usuario legítimo)
    const limit = checkRateLimit(`reset-challenge:${userId}`, 5, 10 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Demasiados códigos pedidos. Espera ${limit.retryAfter ?? 60} segundos.` },
        { status: 429 }
      );
    }

    const { code, expiresInSeconds } = await createStepUpChallenge(userId, 'RESET');
    return NextResponse.json({ code, expiresInSeconds });
  } catch (error) {
    console.error('Error creando challenge de reset:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
