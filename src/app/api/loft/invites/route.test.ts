// ============================================
// TESTS: POST /api/loft/invites — invitación de cuidador (V5 Fase A, P8-1)
// ============================================
// Contrato:
//   401 sin sesión → 402 sin Pro → 409 tope de invitaciones activas →
//   201 con código de 8 caracteres (una sola vez en claro) + expiración.
//   La persistencia guarda SOLO el hash SHA-256 (patrón SessionLinkCode).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const inviteCount = vi.hoisted(() => vi.fn());
const inviteCreate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    loftInviteCode: {
      count: (...a: unknown[]) => inviteCount(...a),
      create: (...a: unknown[]) => inviteCreate(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

const rateMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: (...a: unknown[]) => rateMock(...a) }));

import { POST } from '@/app/api/loft/invites/route';

function req(): NextRequest {
  return new NextRequest('https://palomagest.test/api/loft/invites', { method: 'POST' });
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('owner-1');
  premiumMock.mockResolvedValue(true);
  rateMock.mockReturnValue({ allowed: true, remaining: 4 });
  inviteCount.mockResolvedValue(0);
  inviteCreate.mockResolvedValue({});
});

describe('POST /api/loft/invites', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req());
    expect(res.status).toBe(401);
  });

  it('dueño sin plan Pro → 402 (la función es Pro por el dueño)', async () => {
    premiumMock.mockResolvedValue(false);
    const res = await POST(req());
    expect(res.status).toBe(402);
  });

  it('rate limited → 429 con Retry-After', async () => {
    rateMock.mockReturnValue({ allowed: false, retryAfter: 120 });
    const res = await POST(req());
    expect(res.status).toBe(429);
    expect(Number(res.headers.get('Retry-After'))).toBeGreaterThan(0);
  });

  it('tope de invitaciones activas → 409', async () => {
    inviteCount.mockResolvedValue(5);
    const res = await POST(req());
    expect(res.status).toBe(409);
  });

  it('dueño Pro → 201 con código de 8 chars, expiración a 7 días y SOLO hash en BD', async () => {
    const res = await POST(req());
    expect(res.status).toBe(201);
    const data = await res.json();
    // Código legible de 8 caracteres del alfabeto sin ambiguos
    expect(data.code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
    expect(data.ttlDays).toBe(7);
    // Expiración ~7 días (±1 min de margen de ejecución del test)
    const days = (new Date(data.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.99);
    expect(days).toBeLessThan(7.01);
    // En BD se persiste el hash, NUNCA el código en claro
    const created = inviteCreate.mock.calls[0][0].data;
    expect(created.loftId).toBe('owner-1');
    expect(created.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(created.codeHash).not.toContain(data.code);
    // La membresía del count se cuenta por loft NO consumido ni vencido
    expect(inviteCount).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ loftId: 'owner-1' }) })
    );
  });
});
