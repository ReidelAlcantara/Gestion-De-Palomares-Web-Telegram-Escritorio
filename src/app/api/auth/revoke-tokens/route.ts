// ============================================
// API: /api/auth/revoke-tokens - Revocación de sesiones JWT
// ============================================
// POST - Invalida TODOS los JWT emitidos para el usuario
//        autenticado (web/PWA/email y desktop).
//
// Mecanismo (Fase 2): incrementa users.tokenVersion; los JWT
// llevan tv en el payload y extractUserId los rechaza si no
// coincide con el valor vigente en BD.
//
// Latencia: el cache de autorización (60s por instancia
// serverless) hace que la revocación se aplique en menos de
// un minuto — las sesiones no duran más de 60s tras el bump.
//
// NOTA: no afecta sesiones de Telegram initData (se validan
// contra la BD en cada request, no emiten JWT).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    // Autenticación obligatoria
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // Rate limit: 5 revocaciones por hora (evita bumps en bucle)
    const rl = checkRateLimit(`revoke:${userId}`, 5, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Demasiadas revocaciones. Intenta en ${rl.retryAfter} segundos.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
      );
    }

    // Incrementar tokenVersion: invalida todos los JWT previos
    const updated = await db.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });

    return NextResponse.json({
      success: true,
      tokenVersion: updated.tokenVersion,
      message:
        'Sesiones revocadas. Los tokens anteriores dejan de validar en menos de 60 segundos.',
    });
  } catch (error) {
    console.error('Error al revocar tokens:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al revocar las sesiones' },
      { status: 500 }
    );
  }
}
