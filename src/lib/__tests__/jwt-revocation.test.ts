// ============================================
// TESTS DE REVOCACIÓN JWT - Fase 2
// ============================================
// Verifica el ciclo completo de tokenVersion:
//   1. JWT con tv vigente → autenticación aceptada
//   2. JWT con tv antigua (tras bump) → rechazado (null)
//   3. JWT sin tv (emitidos antes de Fase 2) → tratado como 0
//      (migración suave: sesiones existentes siguen válidas)
//   4. Firma inválida / token expirado → rechazado
//   5. Endpoint /api/auth/revoke-tokens: 401 sin token, bump
//      con autenticación, y el token revocado deja de validar
//      al expirar el TTL del cache (60s)
//
// NOTA: cada test usa un userId DISTINTO para no contaminar el
// cache en memoria de extractUserId (TTL 60s) entre casos.
// ============================================
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

// BD mockeada con estado de tokenVersion por usuario
const users: Record<string, { tokenVersion: number }> = {
  'user-a': { tokenVersion: 0 },
  'user-b': { tokenVersion: 1 }, // bumped: sesión con tv=0 debe ser rechazada
  'user-c': { tokenVersion: 1 },
  'user-d': { tokenVersion: 0 },
  'user-e': { tokenVersion: 1 },
  'user-f': { tokenVersion: 0 },
};

vi.mock('@/lib/db', () => ({
  db: {
    // v4.10 (plan fase 1 B1): revoke-tokens además revoca las filas de
    // Session (doble defensa) — el mock necesita el delegate.
    session: {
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
  },
}));

import { createJWT, verifyJWT, extractUserId } from '@/lib/auth';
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

describe('extractUserId: validación de tokenVersion contra BD', () => {
  it('JWT con tv vigente → userId (autenticación OK)', async () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    const result = await extractUserId(reqWithToken(token));
    expect(result).toBe('user-a');
  });

  it('JWT emitido con tv antiguo tras bump → null (REVOCADO)', async () => {
    // Sesión creada cuando user-b estaba en versión 0...
    const token = createJWT({ userId: 'user-b', tv: 0 }, 1);
    // ...pero la versión vigente ya es 1 (bump de revocación)
    const result = await extractUserId(reqWithToken(token));
    expect(result).toBeNull();
  });

  it('JWT recién emitido tras el bump → userId (sesión nueva OK)', async () => {
    const freshToken = createJWT({ userId: 'user-c', tv: 1 }, 1);
    const result = await extractUserId(reqWithToken(freshToken));
    expect(result).toBe('user-c');
  });

  it('JWT antiguo sin tv (pre-Fase 2) con usuario en versión 0 → aceptado (migración suave)', async () => {
    const legacyToken = createJWT({ userId: 'user-d' }, 1);
    const result = await extractUserId(reqWithToken(legacyToken));
    expect(result).toBe('user-d');
  });

  it('JWT antiguo sin tv tras bump → null (los legacy también revocan)', async () => {
    const legacyToken = createJWT({ userId: 'user-e' }, 1);
    const result = await extractUserId(reqWithToken(legacyToken));
    expect(result).toBeNull();
  });

  it('request sin Authorization header → null', async () => {
    const result = await extractUserId(req('/api/test'));
    expect(result).toBeNull();
  });
});

describe('POST /api/auth/revoke-tokens', () => {
  it('sin token → 401', async () => {
    const res = await revokePOST(req('/api/auth/revoke-tokens', { method: 'POST' }));
    expect(res.status).toBe(401);
  });

  it('con token válido → 200 e incrementa tokenVersion', async () => {
    const token = createJWT({ userId: 'user-f', tv: 0 }, 1);
    const res = await revokePOST(
      req('/api/auth/revoke-tokens', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.tokenVersion).toBe(1);
    expect(users['user-f'].tokenVersion).toBe(1);
  });

  it('tras revocar, el mismo JWT deja de autenticar al expirar el cache (≤60s)', async () => {
    vi.useFakeTimers();
    try {
      const token = createJWT({ userId: 'user-f', tv: 0 }, 1);

      // El cache ya quedó poblado con la versión PRE-bump durante el
      // test anterior (extractUserId dentro del POST). Avanzamos el
      // reloj más allá del TTL para simular la propagación completa.
      vi.setSystemTime(new Date(Date.now() + 61 * 1000));

      const result = await extractUserId(reqWithToken(token));
      expect(result).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
