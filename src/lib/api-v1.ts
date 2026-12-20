// ============================================
// API v1 — AUTENTICACIÓN COMPARTIDA (P7-1, V5 Fase H)
// ============================================
// Compuerta común de las rutas /api/v1/*: Bearer token válido +
// plan Pro + cuota de ritmo por token. Devuelve el userId autenticado
// o la respuesta de error lista para devolver (el llamador no repite
// lógica de seguridad — una sola puerta, tres controles):
//   401 INVALID_TOKEN   — ausente/malformado/desconocido/revocado
//   402 PRO_PLAN_REQUIRED — el dueño del token no tiene Pro
//   429 RATE_LIMITED    — más de 120 peticiones por 10 min por token
// Contrato completo documentado en docs/API-V1.md.
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { authenticateApiToken } from '@/lib/api-tokens';
import { requireProFeature } from '@/lib/freemium';
import { dbCheckRateLimit } from '@/lib/rate-limit';

/** Presupuesto por token: 120 peticiones / 10 min (mismo orden que
 * los reportes de la app — un script sano ni se acerca). */
export const API_V1_RATE_MAX = 120;
export const API_V1_RATE_WINDOW_MS = 10 * 60 * 1000;

export type V1Auth =
  | { ok: true; userId: string; tokenId: string }
  | { ok: false; response: NextResponse };

/** Compuerta única de la API v1 (token → plan → ritmo). */
export async function authenticateV1(request: NextRequest): Promise<V1Auth> {
  const auth = await authenticateApiToken(request);
  if (!auth) {
    // El mismo mensaje para «no viene», «viene mal» y «no existe»:
    // el atacante no aprende cuál de los tres fue.
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Token de API inválido o revocado. Envíalo en la cabecera Authorization: Bearer <token>',
          code: 'INVALID_TOKEN',
        },
        { status: 401 },
      ),
    };
  }

  // El PLAN se verifica sobre el dueño del token (el token no dice
  // nada si la licencia venció — fail-closed al día).
  const proDeny = await requireProFeature(auth.userId, 'api');
  if (proDeny) return { ok: false, response: proDeny };

  // Cuota de ritmo POR TOKEN (persistida — exacta entre instancias
  // de Vercel; degrada a memoria si la BD no responde, ver rate-limit).
  const rl = await dbCheckRateLimit(`api-v1:${auth.tokenId}`, API_V1_RATE_MAX, API_V1_RATE_WINDOW_MS);
  if (!rl.allowed) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Demasiadas peticiones — espera un momento y reintenta',
          code: 'RATE_LIMITED',
          retryAfter: rl.retryAfter,
        },
        { status: 429, headers: rl.retryAfter ? { 'Retry-After': String(Math.max(1, rl.retryAfter)) } : undefined },
      ),
    };
  }

  return { ok: true, userId: auth.userId, tokenId: auth.tokenId };
}
