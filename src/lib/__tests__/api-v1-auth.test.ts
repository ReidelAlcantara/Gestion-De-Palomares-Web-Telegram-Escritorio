// ============================================
// TESTS: src/lib/api-v1.ts — compuerta de la API v1 (V5 Fase H, P7-1)
// ============================================
// Contrato de la puerta única (token → plan → ritmo):
//   401 INVALID_TOKEN  — sin token, malformado, desconocido o revocado
//   402 PRO_PLAN_REQUIRED — el dueño del token sin licencia Pro
//   429 RATE_LIMITED   — sobre el presupuesto por token (con Retry-After)
//   ok                 — { userId, tokenId } y NADA más de metadata
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mocks de las tres piezas que componen la puerta ──
const authenticateApiTokenMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api-tokens', () => ({
  authenticateApiToken: (...a: unknown[]) => authenticateApiTokenMock(...a),
}));

const requireProFeatureMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/freemium', () => ({
  requireProFeature: (...a: unknown[]) => requireProFeatureMock(...a),
}));

const dbCheckRateLimitMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit', () => ({
  dbCheckRateLimit: (...a: unknown[]) => dbCheckRateLimitMock(...a),
}));

import { authenticateV1, API_V1_RATE_MAX, API_V1_RATE_WINDOW_MS } from '@/lib/api-v1';

function req(): NextRequest {
  return new NextRequest('https://palomagest.test/api/v1/pigeons', {
    method: 'GET',
    headers: { authorization: 'Bearer pgk_token_de_prueba' },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('api-v1 — compuerta única', () => {
  it('sin token válido → 401 INVALID_TOKEN (sin distinguir la causa)', async () => {
    for (const escenario of [null, undefined]) {
      authenticateApiTokenMock.mockResolvedValue(escenario);
      const verdict = await authenticateV1(req());
      expect(verdict.ok).toBe(false);
      if (!verdict.ok) {
        expect(verdict.response.status).toBe(401);
        const body = await verdict.response.json();
        expect(body.code).toBe('INVALID_TOKEN');
        expect(body.error).toContain('Authorization: Bearer');
      }
    }
  });

  it('dueño sin Pro → 402 PRO_PLAN_REQUIRED (la respuesta del guard se devuelve tal cual)', async () => {
    authenticateApiTokenMock.mockResolvedValue({ userId: 'user-free', tokenId: 'tok-1' });
    const deny = new Response(JSON.stringify({ code: 'PRO_PLAN_REQUIRED' }), {
      status: 402,
      headers: { 'content-type': 'application/json' },
    });
    requireProFeatureMock.mockResolvedValue(deny);
    const verdict = await authenticateV1(req());
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.response.status).toBe(402);
      expect(await verdict.response.json()).toEqual({ code: 'PRO_PLAN_REQUIRED' });
    }
    // El plan se verifica sobre el DUEÑO del token (user-free)
    expect(requireProFeatureMock).toHaveBeenCalledWith('user-free', 'api');
  });

  it('presupuesto de ritmo: 120 peticiones / 10 min POR TOKEN', async () => {
    expect(API_V1_RATE_MAX).toBe(120);
    expect(API_V1_RATE_WINDOW_MS).toBe(10 * 60 * 1000);
  });

  it('sobre el presupuesto → 429 RATE_LIMITED con Retry-After', async () => {
    authenticateApiTokenMock.mockResolvedValue({ userId: 'user-1', tokenId: 'tok-1' });
    requireProFeatureMock.mockResolvedValue(null);
    dbCheckRateLimitMock.mockResolvedValue({ allowed: false, retryAfter: 37, remaining: 0 });
    const verdict = await authenticateV1(req());
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) {
      expect(verdict.response.status).toBe(429);
      expect(verdict.response.headers.get('Retry-After')).toBe('37');
      const body = await verdict.response.json();
      expect(body.code).toBe('RATE_LIMITED');
      expect(body.retryAfter).toBe(37);
    }
    // La clave de ritmo es POR TOKEN (no por usuario: dos tokens del
    // mismo usuario no comparten el martilleo)
    expect(dbCheckRateLimitMock).toHaveBeenCalledWith('api-v1:tok-1', 120, 600_000);
  });

  it('todo en orden → { userId, tokenId } sin tocar la BD más allá de la medición', async () => {
    authenticateApiTokenMock.mockResolvedValue({ userId: 'user-1', tokenId: 'tok-1' });
    requireProFeatureMock.mockResolvedValue(null);
    dbCheckRateLimitMock.mockResolvedValue({ allowed: true, remaining: 119 });
    const verdict = await authenticateV1(req());
    expect(verdict).toEqual({ ok: true, userId: 'user-1', tokenId: 'tok-1' });
  });
});
