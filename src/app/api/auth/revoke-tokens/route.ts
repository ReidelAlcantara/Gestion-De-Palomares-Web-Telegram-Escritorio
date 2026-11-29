// ============================================
// API: /api/auth/revoke-tokens - Revocación de sesiones JWT
// ============================================
// POST - Invalida TODOS los JWT emitidos para el usuario
//        autenticado (web/PWA/email y desktop).
//
// Mecanismo (Fase 2 + plan fase 1 B1, Doble defensa):
//   1. Incrementa users.tokenVersion → invalida todos los JWT legacy
//      (extrae tv del payload y extractUserId lo rechaza si no coincide).
//   2. Revoca TODAS las filas de Session del usuario → invalida todas
//      las sesiones propias opacas (cookie web y Bearer nativo).
//
// Latencia: el cache de autorización (60s por instancia serverless)
// hace que la revocación se aplique en menos de un minuto — las
// sesiones no duran más de 60s tras el bump/revocación.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { revokeAllForUser } from '@/lib/session';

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

    // 1. Incrementar tokenVersion: invalida todos los JWT previos
    const updated = await db.user.update({
      where: { id: userId },
      data: { tokenVersion: { increment: 1 } },
      select: { tokenVersion: true },
    });

    // 2. Revocar todas las sesiones propias del usuario (plan fase 1
    // B1): cookie web + Bearer nativo, fila a fila.
    const revokedSessions = await revokeAllForUser(userId);

    return NextResponse.json({
      success: true,
      tokenVersion: updated.tokenVersion,
      revokedSessions,
      message:
        'Sesiones revocadas (JWT legacy y sesiones propias). Los tokens anteriores dejan de validar en menos de 60 segundos.',
    });
  } catch (error) {
    console.error('Error al revocar tokens:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al revocar las sesiones' },
      { status: 500 }
    );
  }
}
