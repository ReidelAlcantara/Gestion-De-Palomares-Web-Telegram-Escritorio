// ============================================
// API: /api/auth/qvapay-link/confirm - Canje del código (F5)
// ============================================
// POST { code }  — Authorization: Bearer <JWT> REQUERIDO
//
// La llama la mini-app (Configuración → Vincular sesión web) con la
// sesión del usuario cuya identidad QvaPay ya fue verificada por
// init_data firmado (F3). El canje es ATÓMICO: un solo UPDATE
// condicionado decide la carrera entre confirmaciones concurrentes.
// Tras el canje, el polling del navegador recibe el JWT de 30 días.
//
// Respuestas:
//   200 { success:true, message }   → canjeado; la web lo verá ya
//   400 código malformado o inválido/expirado/consumido (MISMO
//       mensaje genérico — anti-enumeración)
//   401 sin JWT válido
//   429 rate limit (10 intentos / 10 min por usuario)
//   500 error interno
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { extractUserId } from '@/lib/auth';
import { checkQvaPayLinkConfirmRateLimit } from '@/lib/rate-limit';
import { consumeLinkCode, normalizeLinkCode } from '@/lib/qvapay-link-server';

export async function POST(request: NextRequest) {
  try {
    // Sesión requerida: solo una cuenta legítima (normalmente la de
    // la mini-app, identidad QvaPay verificada en F3) puede canjear.
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'Debes iniciar sesión en la mini-app para vincular un dispositivo' },
        { status: 401 }
      );
    }

    // Rate limit por usuario: la fuerza bruta del código de 31^6 es
    // inaccesible con este tope.
    const rateLimit = await checkQvaPayLinkConfirmRateLimit(userId);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos. Prueba nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    const body = await request.json().catch(() => ({}));
    const code = normalizeLinkCode(body?.code);
    if (!code) {
      return NextResponse.json(
        { error: 'Código inválido: son 6 letras y números' },
        { status: 400 }
      );
    }

    // Canje atómico. false = no existe / expiró / ya se consumió: la
    // respuesta es idéntica en los tres casos (no revelar cuál).
    const consumed = await consumeLinkCode(code, userId);
    if (!consumed) {
      return NextResponse.json(
        { error: 'Código inválido o expirado. Pide uno nuevo en la web.' },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: true,
      message: '¡Dispositivo vinculado! Vuelve al navegador: tu sesión empezará sola.',
    });
  } catch (error) {
    console.error('[QVAPAY-LINK] Error confirmando código:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
