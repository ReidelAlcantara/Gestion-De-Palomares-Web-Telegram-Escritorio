// ============================================
// TESTS: src/lib/api-tokens.ts — tokens de la API v1 (V5 Fase H, P7-1)
// ============================================
// Contrato:
//   1. Primitivas puras: hash SHA-256 (vector conocido), formato del
//      token (pgk_ + 40 hex), prefijo visible (nunca reconstruible) y
//      extractor Bearer estricto (RFC 6750: esquema, un espacio, sin
//      comillas).
//   2. Autenticación contra BD (mock): hash existente y ACTIVO →
//      userId + medición de uso; hash desconocido → null; REVOCADO →
//      null (fail-closed por fila); la medición fallida NO castiga la
//      petición (best-effort).
//   3. Ciclo de gestión: list (sin el token), revoke (updateMany
//      acotado a userId).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHash } from 'node:crypto';

// ── Mock de BD ──
const findUniqueMock = vi.hoisted(() => vi.fn());
const updateMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
const findManyMock = vi.hoisted(() => vi.fn());
const updateManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    apiToken: {
      findUnique: (...a: unknown[]) => findUniqueMock(...a),
      update: (...a: unknown[]) => updateMock(...a),
      create: (...a: unknown[]) => createMock(...a),
      findMany: (...a: unknown[]) => findManyMock(...a),
      updateMany: (...a: unknown[]) => updateManyMock(...a),
    },
  },
}));

import {
  API_TOKEN_PREFIX,
  apiTokenPrefix,
  authenticateApiToken,
  createApiToken,
  extractBearerToken,
  generateApiToken,
  hashApiToken,
  listApiTokens,
  revokeApiToken,
} from '@/lib/api-tokens';
import { NextRequest } from 'next/server';

function bearerReq(header: string | null): NextRequest {
  return new NextRequest('https://palomagest.test/api/v1/pigeons', {
    method: 'GET',
    headers: header ? { authorization: header } : {},
  });
}

const DAY = 24 * 60 * 60 * 1000;

describe('api-tokens — primitivas puras', () => {
  it('hashApiToken es SHA-256 hex (vector conocido)', () => {
    expect(hashApiToken('abc')).toBe(
      createHash('sha256').update('abc').digest('hex')
    );
  });

  it('generateApiToken: prefijo pgk_ + 40 hex, aleatorio entre llamadas', () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a).toMatch(/^pgk_[0-9a-f]{40}$/);
    expect(b).toMatch(/^pgk_[0-9a-f]{40}$/);
    expect(a).not.toBe(b);
  });

  it('apiTokenPrefix muestra los primeros 10 caracteres + elipsis (jamás el resto)', () => {
    const token = 'pgk_0123456789abcdef0123456789abcdef01234567';
    const prefix = apiTokenPrefix(token);
    expect(prefix.startsWith('pgk_01234')).toBe(true);
    expect(prefix.endsWith('…')).toBe(true);
    // El prefijo NO contiene nada del cuerpo secreto del token
    expect(prefix).not.toContain('abcdef');
  });

  it('extractBearerToken: esquema Bearer exacto (case-insensitive per RFC)', () => {
    expect(extractBearerToken(bearerReq('Bearer pgk_abc'))).toBe('pgk_abc');
    expect(extractBearerToken(bearerReq('bearer pgk_abc'))).toBe('pgk_abc');
    expect(extractBearerToken(bearerReq('BEARER pgk_abc'))).toBe('pgk_abc');
  });

  it('extractBearerToken rechaza: sin cabecera, esquema doble, comillas y vacío', () => {
    expect(extractBearerToken(bearerReq(null))).toBeNull();
    expect(extractBearerToken(bearerReq('Basic pgk_abc'))).toBeNull();
    expect(extractBearerToken(bearerReq('Bearer  pgk_abc'))).toBeNull(); // doble espacio
    expect(extractBearerToken(bearerReq('Bearer "pgk_abc"'))).toBeNull();
    expect(extractBearerToken(bearerReq('Bearer '))).toBeNull();
  });
});

describe('api-tokens — autenticación (BD mock)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('sin Authorization → null (401 del llamador)', async () => {
    const auth = await authenticateApiToken(bearerReq(null));
    expect(auth).toBeNull();
  });

  it('hash existente y ACTIVO → userId + medición de uso', async () => {
    findUniqueMock.mockResolvedValue({
      id: 'tok-1',
      userId: 'user-1',
      revokedAt: null,
    });
    updateMock.mockResolvedValue({});
    const auth = await authenticateApiToken(bearerReq('Bearer pgk_valido'));
    expect(auth).toEqual({ userId: 'user-1', tokenId: 'tok-1' });
    // La medición es un update con increment y lastUsedAt
    expect(updateMock).toHaveBeenCalledTimes(1);
    const arg = updateMock.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'tok-1' });
    expect(arg.data.usageCount).toEqual({ increment: 1 });
    expect(arg.data.lastUsedAt).toBeInstanceOf(Date);
  });

  it('hash desconocido → null (sin filtrar la causa)', async () => {
    findUniqueMock.mockResolvedValue(null);
    expect(await authenticateApiToken(bearerReq('Bearer pgk_inventado'))).toBeNull();
  });

  it('token REVOCADO → null (fail-closed por fila, al instante)', async () => {
    findUniqueMock.mockResolvedValue({
      id: 'tok-1',
      userId: 'user-1',
      revokedAt: new Date(),
    });
    expect(await authenticateApiToken(bearerReq('Bearer pgk_revocado'))).toBeNull();
    // La revocación corta ANTES de medir uso: update no se llama
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('la medición de uso es best-effort: si falla, la petición sigue', async () => {
    findUniqueMock.mockResolvedValue({
      id: 'tok-1',
      userId: 'user-1',
      revokedAt: null,
    });
    updateMock.mockRejectedValue(new Error('bd fría'));
    const auth = await authenticateApiToken(bearerReq('Bearer pgk_valido'));
    expect(auth).toEqual({ userId: 'user-1', tokenId: 'tok-1' });
  });
});

describe('api-tokens — gestión (BD mock)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('createApiToken persiste el SHA-256 y el prefijo, devuelve el token UNA vez', async () => {
    createMock.mockImplementation(({ data }: { data: { tokenHash: string; prefix: string; name: string } }) => ({
      id: 'tok-nuevo',
      name: data.name,
      prefix: data.prefix,
      createdAt: new Date(),
    }));
    const created = await createApiToken('user-1', 'Script del club');
    // El token vivo cumple el formato y NO se persiste: la BD recibe
    // su hash (verificación inversa abajo).
    expect(created.token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    const createArgs = createMock.mock.calls[0][0];
    expect(createArgs.data.tokenHash).toBe(hashApiToken(created.token));
    expect(createArgs.data.tokenHash).not.toBe(created.token);
    expect(createArgs.data.prefix).toBe(apiTokenPrefix(created.token));
  });

  it('listApiTokens mapea fechas ISO y NO devuelve el hash ni el token', async () => {
    findManyMock.mockResolvedValue([
      {
        id: 'tok-1',
        name: 'X',
        prefix: 'pgk_abc12…',
        usageCount: 7,
        lastUsedAt: new Date(Date.now() - DAY),
        revokedAt: null,
        createdAt: new Date(),
      },
    ]);
    const rows = await listApiTokens('user-1');
    expect(rows).toHaveLength(1);
    expect(rows[0].usageCount).toBe(7);
    expect(rows[0].lastUsedAt).toContain('T');
    expect(Object.keys(rows[0])).not.toContain('tokenHash');
  });

  it('revokeApiToken acota el updateMany al dueño y reporta si no tocó nada', async () => {
    updateManyMock.mockResolvedValue({ count: 1 });
    expect(await revokeApiToken('user-1', 'tok-1')).toBe(true);
    expect(updateManyMock.mock.calls[0][0].where).toEqual({
      id: 'tok-1',
      userId: 'user-1',
      revokedAt: null,
    });

    updateManyMock.mockResolvedValue({ count: 0 });
    expect(await revokeApiToken('user-2', 'tok-1')).toBe(false);
  });
});
