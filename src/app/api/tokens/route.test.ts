// ============================================
// TESTS: /api/tokens — tokens de la API v1 (V5 Fase H, P7-1)
// ============================================
// Contrato:
//   GET  → 401 sin sesión; 200 con la lista (sin hash ni token vivo).
//   POST → 401 sin sesión → 402 Free (función Pro 'api', code
//          PRO_PLAN_REQUIRED) → 400 nombre inválido/tope de activos →
//          201 con el token completo UNA vez.
//   La BD se mockea al nivel de apiToken (create/findMany).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    apiToken: {
      findMany: (...a: unknown[]) => findManyMock(...a),
      create: (...a: unknown[]) => createMock(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { GET, POST } from '@/app/api/tokens/route';

function req(method: 'GET' | 'POST', body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/tokens', {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const TOKEN_ROW = {
  id: 'tok-1',
  name: 'Script del club',
  prefix: 'pgk_abc12…',
  usageCount: 3,
  lastUsedAt: new Date('2026-12-19T10:00:00Z'),
  revokedAt: null,
  createdAt: new Date('2026-12-18T10:00:00Z'),
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true); // Pro por defecto (los 402 van aparte)
  findManyMock.mockResolvedValue([]);
});

describe('/api/tokens — GET (listar)', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('GET'));
    expect(res.status).toBe(401);
  });

  it('con sesión → 200 con la lista mapeada (sin hash ni token)', async () => {
    findManyMock.mockResolvedValue([TOKEN_ROW]);
    const res = await GET(req('GET'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.tokens).toHaveLength(1);
    expect(data.tokens[0]).toMatchObject({ id: 'tok-1', name: 'Script del club', usageCount: 3 });
    // El listado JAMÁS viaja con el hash ni el token completo: el
    // prefijo visible sí (no es secreto) pero el cuerpo de 40 hex no
    expect(JSON.stringify(data)).not.toContain('tokenHash');
    expect(JSON.stringify(data)).not.toMatch(/[0-9a-f]{40}/);
  });
});

describe('/api/tokens — POST (crear)', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req('POST', { name: 'X' }));
    expect(res.status).toBe(401);
  });

  it('Free → 402 con code PRO_PLAN_REQUIRED (función Pro de la API)', async () => {
    premiumMock.mockResolvedValue(false);
    const res = await POST(req('POST', { name: 'X' }));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('PRO_PLAN_REQUIRED');
    expect(body.feature).toBe('api');
  });

  it('nombre vacío o mayor a 60 → 400', async () => {
    expect((await POST(req('POST', { name: '' }))).status).toBe(400);
    expect((await POST(req('POST', { name: 'x'.repeat(61) }))).status).toBe(400);
  });

  it('tope de 5 tokens ACTIVOS → 400 (los revocados no cuentan)', async () => {
    findManyMock.mockResolvedValue([
      { ...TOKEN_ROW, revokedAt: new Date() },
      { ...TOKEN_ROW, id: 'tok-2' },
      { ...TOKEN_ROW, id: 'tok-3' },
      { ...TOKEN_ROW, id: 'tok-4' },
      { ...TOKEN_ROW, id: 'tok-5' },
      { ...TOKEN_ROW, id: 'tok-6' },
    ]);
    const res = await POST(req('POST', { name: 'Séptimo' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('5 tokens activos');
  });

  it('creación válida → 201 con el token completo UNA sola vez + hash en BD', async () => {
    createMock.mockImplementation(({ data }: { data: { tokenHash: string; prefix: string; name: string } }) => ({
      id: 'tok-nuevo',
      name: data.name,
      prefix: data.prefix,
      createdAt: new Date(),
    }));
    const res = await POST(req('POST', { name: 'Script del club' }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.token).toMatch(/^pgk_[0-9a-f]{40}$/);
    // La BD recibe el SHA-256 del token, jamás el token
    const createArgs = createMock.mock.calls[0][0];
    expect(createArgs.data.tokenHash).toHaveLength(64);
    expect(createArgs.data.tokenHash).not.toBe(body.token);
  });
});
