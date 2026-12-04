// ============================================
// TESTS DE REVOCACIÓN JWT - Fase 2 (+ teardown B6)
// ============================================
// Verifica el ciclo completo de tokenVersion tras el teardown (B6):
//   1. createJWT/verifyJWT: contrato del token legacy (tv en el payload,
//      expiración, firma, compatibilidad sin tv) — el contrato estricto
//      de PG-07 sigue siendo el que valida los JWT
//   2. extractUserId: un JWT YA NO autentica (fin del dual-mode) —
//      solo se CANJEA en /api/auth/refresh
//   3. /api/auth/refresh (canje legacy → opaco):
//      - JWT con tv vigente → 200 + sesión opaca nueva
//      - JWT emitido con tv antiguo (tras bump) → 401 (revocado)
//      - JWT sin tv (pre-Fase 2) → tratado como tv 0
//      - JWT recién emitido tras el bump → 200
//   4. /api/auth/revoke-tokens: 401 sin token; bump con sesión propia
//      (Bearer opaco); tras el bump, el JWT del usuario ya no canjea
//
// NOTA: cada test usa un userId DISTINTO para no contaminar los caches
// en memoria (TTL 60 s) entre casos.
// ============================================
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

// BD mockeada con estado de tokenVersion por usuario + sesiones
const users: Record<string, { tokenVersion: number }> = {
  'user-a': { tokenVersion: 0 },
  'user-b': { tokenVersion: 1 }, // bumped: canje con tv=0 debe ser rechazado
  'user-c': { tokenVersion: 1 },
  'user-d': { tokenVersion: 0 },
  'user-e': { tokenVersion: 1 },
  'user-f': { tokenVersion: 0 },
};

// Filas de sesión opaca (para autenticar el revoke-tokens con sesión propia)
const sessionRows = new Map<string, Record<string, unknown>>();

vi.mock('@/lib/db', () => ({
  db: {
    // v4.10 (plan fase 1 B1): revoke-tokens además revoca las filas de
    // Session (doble defensa) — el mock necesita el delegate.
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `sess-${Math.random().toString(36).slice(2)}`,
        ...data,
      })),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        sessionRows.get(where.id) ?? null
      ),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
        const u = users[where.id];
        return u ? { tokenVersion: u.tokenVersion, id: where.id } : null;
      }),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
          data: { tokenVersion: { increment: number } };
        }) => {
          const u = users[where.id];
          if (!u) throw new Error('Usuario no encontrado');
          u.tokenVersion += data.tokenVersion.increment;
          return { tokenVersion: u.tokenVersion };
        }
      ),
    },
    rateLimitHit: {
      // count=0 → dbCheckRateLimit siempre permite (no es el sujeto aquí)
      count: vi.fn(async () => 0),
      create: vi.fn(async () => ({})),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    // v4.25.0 (N-11): el canje legacy registra el anti-replay y crea la
    // sesión en UNA transacción — el mock ejecuta el callback con la
    // misma db (tx === db) y legacyJwtRedeem acepta cualquier hash
    // (estos tests no cubren el replay; los de N-11 sí).
    legacyJwtRedeem: {
      create: vi.fn(async ({ data }: { data: { tokenHash: string } }) => ({ ...data })),
    },
    $transaction: vi.fn(
      async (fn: (tx: Record<string, unknown>) => Promise<unknown>) =>
        fn({
          legacyJwtRedeem: {
            create: vi.fn(async ({ data }: { data: { tokenHash: string } }) => ({ ...data })),
          },
          session: {
            create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
              id: `sess-${Math.random().toString(36).slice(2)}`,
              ...data,
            })),
          },
        })
    ),
  },
}));

import { createJWT, verifyJWT, extractUserId } from '@/lib/auth';
import { hashToken } from '@/lib/session';
import { POST as refreshPOST } from '@/app/api/auth/refresh/route';
import { POST as revokePOST } from '@/app/api/auth/revoke-tokens/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

function reqWithToken(token: string): NextRequest {
  return new NextRequest('https://palomagest.test/api/test', {
    headers: { Authorization: `Bearer ${token}` },
  });
}

function refreshWith(token: string): Promise<Response> {
  return refreshPOST(
    req('/api/auth/refresh', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    })
  );
}

describe('createJWT / verifyJWT con tokenVersion', () => {
  it('el JWT incluye tv y verifyJWT lo devuelve en el payload', () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    const payload = verifyJWT(token);
    expect(payload).not.toBeNull();
    expect(payload?.userId).toBe('user-a');
    expect(payload?.tv).toBe(0);
  });

  it('JWT expirado → verifyJWT devuelve null', () => {
    vi.useFakeTimers();
    try {
      // expiresInDays = 0 → exp = ahora mismo: sigue válido este
      // segundo exacto; avanzando el reloj ya está expirado
      const token = createJWT({ userId: 'user-a', tv: 0 }, 0);
      vi.setSystemTime(new Date(Date.now() + 2000));
      expect(verifyJWT(token)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('firma manipulada → verifyJWT devuelve null', () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    expect(verifyJWT(`${token}x`)).toBeNull();
  });

  it('payload sin tv sigue verificando (compatibilidad)', () => {
    const token = createJWT({ userId: 'user-a' }, 1);
    const payload = verifyJWT(token);
    expect(payload?.userId).toBe('user-a');
    expect(payload?.tv).toBeUndefined();
  });
});

describe('extractUserId tras el teardown (B6: fin del dual-mode)', () => {
  it('JWT con tv vigente → null (ya NO autentica — solo se canjea)', async () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    const result = await extractUserId(reqWithToken(token));
    expect(result).toBeNull();
  });

  it('request sin Authorization header → null', async () => {
    const result = await extractUserId(req('/api/test'));
    expect(result).toBeNull();
  });
});

describe('POST /api/auth/refresh — canje legacy con tokenVersion', () => {
  it('JWT con tv VIGENTE → 200 + sesión opaca nueva (migración)', async () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    const res = await refreshWith(token);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
  });

  it('JWT emitido con tv ANTIGUO tras bump → 401 (revocado)', async () => {
    // Sesión creada cuando user-b estaba en versión 0…
    const token = createJWT({ userId: 'user-b', tv: 0 }, 1);
    // …pero la versión vigente ya es 1 (bump de revocación): ni canjea
    const res = await refreshWith(token);
    expect(res.status).toBe(401);
  });

  it('JWT recién emitido tras el bump → 200 (sesión nueva OK)', async () => {
    const freshToken = createJWT({ userId: 'user-c', tv: 1 }, 1);
    const res = await refreshWith(freshToken);
    expect(res.status).toBe(200);
  });

  it('JWT antiguo SIN tv con usuario en versión 0 → 200 (migración suave: tv = 0)', async () => {
    const legacyToken = createJWT({ userId: 'user-d' }, 1);
    const res = await refreshWith(legacyToken);
    expect(res.status).toBe(200);
  });

  it('JWT antiguo SIN tv tras bump → 401 (los legacy también revocan)', async () => {
    const legacyToken = createJWT({ userId: 'user-e' }, 1);
    const res = await refreshWith(legacyToken);
    expect(res.status).toBe(401);
  });

  it('request sin sesión → 401 (smoke diario del plan B6)', async () => {
    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', body: '{}' })
    );
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/revoke-tokens (con sesión propia — B6)', () => {
  it('sin token → 401', async () => {
    const res = await revokePOST(req('/api/auth/revoke-tokens', { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('con Bearer OPACO válido → 200 e incrementa tokenVersion', async () => {
    // B6: la revocación global autentica con la sesión propia (el JWT
    // legacy ya no autentica rutas — el canje único es /api/auth/refresh)
    const opaque = 'token-opaco-de-sesion-para-revoke-b6';
    sessionRows.set(hashToken(opaque), {
      id: hashToken(opaque),
      userId: 'user-f',
      familyId: 'fam-revoke-b6',
      kind: 'native',
      platform: 'android',
      createdAt: new Date(),
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      absoluteExpiresAt: new Date(Date.now() + 3_600_000),
      revokedAt: null,
      replacedById: null,
      retiredAt: null,
    });
    const res = await revokePOST(
      req('/api/auth/revoke-tokens', {
        method: 'POST',
        headers: { Authorization: `Bearer ${opaque}` },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.tokenVersion).toBe(1);
    expect(users['user-f'].tokenVersion).toBe(1);
  });

  it('tras revocar, el JWT del usuario (tv=0) ya no autentica NI canjea', async () => {
    const token = createJWT({ userId: 'user-f', tv: 0 }, 1);

    // La cadena de autenticación lo rechaza de raíz (fin del dual-mode)
    const result = await extractUserId(reqWithToken(token));
    expect(result).toBeNull();

    // Y el canje de migración también: la tv vigente ya no coincide
    const res = await refreshWith(token);
    expect(res.status).toBe(401);
  });
});
