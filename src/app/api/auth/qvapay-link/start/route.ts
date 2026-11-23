// ============================================
// API: /api/auth/qvapay-link/start - Vinculación web/APK (F5)
// ============================================
// POST (sin body; sin auth — el dispositivo aún no tiene sesión)
//
// Genera un código de 6 caracteres (10 min de vida) que el usuario
// canjea desde la mini-app de QvaPay (Configuración → Vincular
// sesión web). Patrón WhatsApp Web: quien confirma es una sesión con
// identidad QvaPay ya verificada, así el navegador JAMÁS recibe ni
// pide credenciales de QvaPay (prohibido fuera del contenedor).
//
// Respuestas:
//   200 { success:true, code:'AB3D7K', expiresAt, ttlSeconds:600 }
//   429 rate limit (5 códigos / 10 min por IP)
//   500 error interno
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { checkQvaPayLinkStartRateLimit, getClientIP } from '@/lib/rate-limit';
import { createLinkCode, LINK_CODE_TTL_MS } from '@/lib/qvapay-link-server';

export async function POST(request: NextRequest) {
  try {
    // Rate limit por IP: frenar flood a la tabla (crear códigos no
    // expone nada — el canje exige sesión válida — pero no tiene
    // sentido permitir ráfagas).
    const clientIP = getClientIP(request);
    const rateLimit = await checkQvaPayLinkStartRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados códigos solicitados. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    // Crear el código (con limpieza oportunista de caducados)
    const { code, expiresAt } = await createLinkCode();

    return NextResponse.json({
      success: true,
      code,
      expiresAt: expiresAt.toISOString(),
      ttlSeconds: Math.floor(LINK_CODE_TTL_MS / 1000),
    });
  } catch (error) {
    console.error('[QVAPAY-LINK] Error generando código:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
