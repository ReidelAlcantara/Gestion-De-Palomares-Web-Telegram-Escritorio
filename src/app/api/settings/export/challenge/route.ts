// ============================================
// API: /api/settings/export/challenge (P1-07 step-up)
// ============================================
// POST — crea el código de un solo uso (6 dígitos, 10 min) para el
// export. Lo DEVUELVE en la respuesta (la UI lo muestra y el usuario
// lo re-introduce): la sesión robada no ve la pantalla donde aparece.
// El challenge pisa al anterior — un código vivo por usuario.
//
// v4.3.19 (P1-07, 5ª verificación externa): rate limit (5 challenges
// / 10 min / usuario) — sin límite, un atacante con el token podía
// invalidar en bucle el código del usuario legítimo.
//
// v4.9.0 (PG-09, auditoría 2026-11-28): el challenge ahora se
// PERSISTE en BD (tabla step_up_challenges) — antes vivía en un Map
// por instancia serverless y verificar en otra instancia fallaba de
// forma intermitente.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { createExportChallenge } from '@/lib/export-stepup';
import { checkRateLimit } from '@/lib/rate-limit';
import { requireProFeature } from '@/lib/freemium';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // v4.7.0 (freemium): el respaldo completo es del plan Pro — se
    // bloquea el challenge también (así el Free no recibe un código
    // que luego no puede usar)
    const proDeny = await requireProFeature(userId, 'export');
    if (proDeny) return proDeny;

    // v4.3.19 (P1-07): rate limit por usuario (misma ventana que la
    // vida del challenge: no tiene sentido generar más rápido)
    const limit = checkRateLimit(`export-challenge:${userId}`, 5, 10 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: `Demasiados códigos pedidos. Espera ${limit.retryAfter ?? 60} segundos.` },
        { status: 429 }
      );
    }

    const { code, expiresInSeconds } = await createExportChallenge(userId);
    return NextResponse.json({ code, expiresInSeconds });
  } catch (error) {
    console.error('Error creando challenge de export:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
