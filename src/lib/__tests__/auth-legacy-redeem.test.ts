// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0, N-11 — P1/P2)
// Canje ÚNICO del JWT legacy en /api/auth/refresh: el hash del token
// se registra con UNIQUE en la MISMA transacción que crea la sesión —
// el segundo canje del mismo token responde 401 (antes creaba otra
// sesión cada vez). Se persiste el HASH, nunca el token.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';

// El módulo de auth exige secreto al importarse (firma del legacy)
process.env.LICENSE_SECRET_SEED = process.env.LICENSE_SECRET_SEED || 'test-secret-palomagest-n11-2026';
process.env.AUTH_JWT_SECRET = '';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
const req = (bearer: string) =>
  new NextRequest('https://palomagest.test/api/auth/refresh', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${bearer}` },
    body: JSON.stringify({ kind: 'native', platform: 'android' }),
  });

// Referencia tardía a la clase REAL de error de Prisma (vi.hoisted no
// puede usar imports del módulo: se inyecta tras la carga del archivo).
const refs = vi.hoisted(() => ({
  prisma: null as null | typeof import('@/generated/prisma/client').Prisma,
}));

const dbAll = vi.hoisted(() => {
  const state: { redeems: Map<string, string>; sessions: number } = { redeems: new Map(), sessions: 0 };
  const db: Record<string, unknown> = {};
  db.user = {
    findUnique: vi.fn(async () => ({ id: 'user-legacy', tokenVersion: 0 })),
  };
  db.legacyJwtRedeem = {
    create: vi.fn(async ({ data }: { data: { tokenHash: string; userId: string } }) => {
      // Restricción UNIQUE simulada (tokenHash) — como en producción
      if (state.redeems.has(data.tokenHash)) {
        if (!refs.prisma) throw new Error('refs.prisma no inyectada');
        throw new refs.prisma.PrismaClientKnownRequestError('Unique constraint failed', {
          code: 'P2002',
          clientVersion: 'test',
        });
      }
      state.redeems.set(data.tokenHash, data.userId);
      return data;
    }),
  };
  db.session = {
    create: vi.fn(async ({ data }: { data: { userId: string } }) => {
      state.sessions++;
      return { id: `sess-${state.sessions}`, ...data };
    }),
  };
  db.$transaction = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(db));
  return Object.assign(db, { __state: state });
});

vi.mock('@/lib/db', () => ({ db: dbAll }));
vi.mock('@/lib/rate-limit', () => ({
  dbCheckRateLimit: vi.fn(async () => ({ allowed: true, retryAfter: 0 })),
}));

// session: createSession REAL (usa el cliente tx que le pasa la ruta);
// el resto de funciones de la ruta, stubs (el test va por el camino legacy).
vi.mock('@/lib/session', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/session')>();
  return {
    ...actual,
    rotateSession: vi.fn(async () => null),
    getSessionTokenFromCookie: vi.fn(() => null),
    getSessionTokenFromBearer: vi.fn(() => null),
    isAllowedWebOrigin: vi.fn(() => true),
    buildSessionCookie: vi.fn(() => 'session-cookie'),
  };
});

// auth: verifyJWT REAL (firma/validación del legacy); extractAuthContext
// → null fuerza el camino del canje legacy (no hay sesión opaca).
vi.mock('@/lib/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/auth')>();
  return {
    ...actual,
    extractAuthContext: vi.fn(async () => null),
  };
});

import { POST } from '@/app/api/auth/refresh/route';
import { createJWT } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';

// Inyección de la clase real para el instanceof de la ruta (N-11)
refs.prisma = Prisma;

beforeEach(() => {
  vi.clearAllMocks();
  dbAll.__state.redeems.clear();
  dbAll.__state.sessions = 0;
});

describe('N-11: canje único del JWT legacy', () => {
  it('primer canje → 200 con token opaco + registro del HASH (nunca el token)', async () => {
    const legacy = createJWT({ userId: 'user-legacy', tv: 0 }, 1);
    const res = await POST(req(legacy));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(typeof body.token).toBe('string');

    // Se registró el hash SHA-256 del token, NO el token
    expect(dbAll.__state.redeems.size).toBe(1);
    const storedHash = [...dbAll.__state.redeems.keys()][0];
    expect(storedHash).toBe(createHash('sha256').update(legacy).digest('hex'));
    expect(storedHash).not.toContain(legacy);
    expect(dbAll.__state.sessions).toBe(1);
  });

  it('LA corrección: el MISMO JWT canjeado otra vez → 401, sin sesión nueva', async () => {
    const legacy = createJWT({ userId: 'user-legacy', tv: 0 }, 1);
    const first = await POST(req(legacy));
    expect(first.status).toBe(200);

    const second = await POST(req(legacy));
    expect(second.status).toBe(401);
    const body = await second.json();
    expect(body.error).toContain('ya rotada');
    // Sigue habiendo UNA sola sesión y UN solo registro de canje
    expect(dbAll.__state.sessions).toBe(1);
    expect(dbAll.__state.redeems.size).toBe(1);
  });

  it('JWT legacy inválido (firma alterada) → 401 sin registrar canje', async () => {
    const legacy = createJWT({ userId: 'user-legacy', tv: 0 }, 1);
    const forged = legacy.slice(0, -6) + 'XXXXXX'; // firma rota
    const res = await POST(req(forged));
    expect(res.status).toBe(401);
    expect(dbAll.__state.redeems.size).toBe(0);
    expect(dbAll.__state.sessions).toBe(0);
  });

  it('dos JWT legacy DISTINTOS del mismo usuario → ambos canjean (uno cada uno)', async () => {
    // expiresInDays distinto → exp distinto → tokens distintos (mismo
    // iat por resolución de segundos: sin esto serían el MISMO token)
    const a = await POST(req(createJWT({ userId: 'user-legacy', tv: 0 }, 1)));
    const b = await POST(req(createJWT({ userId: 'user-legacy', tv: 0 }, 2)));
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(dbAll.__state.sessions).toBe(2);
    expect(dbAll.__state.redeems.size).toBe(2);
  });
});
