// ============================================
// TESTS DE AUTENTICACIÓN CON GOOGLE (/api/auth/google)
// ============================================
// Verifica:
//   1. Modo dormante: sin GOOGLE_CLIENT_ID → 503 configured:false
//   2. Sin credential → 400
//   3. Google rechaza el token (tokeninfo !ok) → 401
//   4. aud de OTRA app → 401 (anti replay de tokens ajenos)
//   5. email_verified false → 401 (sin linking: anti secuestro)
//   6. googleId ya vinculado → login directo con sesión opaca
//      (B6: cookie HttpOnly + token OPACO en el body)
//   7. Email existente → LINKING (updateMany con googleId: null,
//      passwordHash conservado)
//   8. Email nuevo → CREACIÓN (User + EmailAccount google sin hash)
//   9. Rate limit: 11º intento desde la misma IP → 429
//
// El fetch a tokeninfo se mockea (vi.stubGlobal) y la BD se mockea
// con tablas en memoria, siguiendo el patrón de jwt-revocation.test.ts.
// Cada test usa una IP distinta para no contaminar el rate limit
// en memoria entre casos.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

// ---------- BD en memoria ----------
interface MockUser {
  id: string;
  telegramId: string;
  username: string;
  loftName: string | null;
  location: string | null;
  tipsCompleted: boolean;
  tokenVersion: number;
}
interface MockEmailAccount {
  id: string;
  userId: string;
  email: string;
  passwordHash: string | null;
  provider: string;
  googleId: string | null;
  verified: boolean;
}

const users: MockUser[] = [];
const accounts: MockEmailAccount[] = [];
let txUserCreate: MockUser | null = null;
let txAccountCreate: MockEmailAccount | null = null;

vi.mock('@/lib/db', () => ({
  db: {
    // B2 (plan fase 1): los emisores de sesión web crean la fila opaca
    // (createSession de src/lib/session.ts) — el mock solo materializa la fila.
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data })),
    },
    emailAccount: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, string> }) => {
        let account: MockEmailAccount | null = null;
        if (where.googleId) account = accounts.find((a) => a.googleId === where.googleId) || null;
        else if (where.email) account = accounts.find((a) => a.email === where.email) || null;
        // Simula include: { user: true } de Prisma
        if (!account) return null;
        const user = users.find((u) => u.id === account!.userId) || null;
        return user ? { ...account, user } : { ...account, user: null };
      }),
      updateMany: vi.fn(
        async ({ where, data }: { where: { id: string; googleId: string | null }; data: object }) => {
          const account = accounts.find((a) => a.id === where.id);
          // Guard de carrera: solo vincula si googleId sigue null
          if (!account || account.googleId !== null) return { count: 0 };
          Object.assign(account, data, { googleId: (data as { googleId: string }).googleId });
          return { count: 1 };
        }
      ),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
        const account = accounts.find((a) => a.id === where.id);
        if (!account) throw new Error('not found');
        Object.assign(account, data);
        return account;
      }),
    },
    user: {
      create: vi.fn(),
    },
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        user: {
          create: vi.fn(async ({ data }: { data: object }) => {
            const u = {
              id: 'new-user-id',
              loftName: null,
              location: null,
              tipsCompleted: true,
              tokenVersion: 0,
              ...(data as object),
            } as MockUser;
            txUserCreate = u;
            return u;
          }),
        },
        emailAccount: {
          create: vi.fn(async ({ data }: { data: object }) => {
            const a = {
              id: 'new-account-id',
              ...(data as object),
            } as MockEmailAccount;
            txAccountCreate = a;
            return a;
          }),
        },
      })
    ),
  },
}));

import { POST as googlePOST } from '@/app/api/auth/google/route';
import { SESSION_COOKIE_NAME } from '@/lib/session';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function googleRequest(body: unknown, ip: string): NextRequest {
  return new NextRequest('https://palomagest.test/api/auth/google', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify(body),
  });
}

// tokeninfo según el payload que queramos simular
function stubTokeninfo(payload: object | null, ok = true) {
  const fetchMock = vi.fn(async () => ({
    ok,
    json: async () => payload,
  }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const VALID_TOKEN = {
  aud: CLIENT_ID,
  iss: 'accounts.google.com',
  sub: '1234567890',
  email: 'Reidel.Test@Gmail.com', // mayúsculas: debe normalizarse a minúsculas
  email_verified: 'true',
  name: 'Reidel Test',
  exp: String(Math.floor(Date.now() / 1000) + 3600),
};

beforeEach(() => {
  users.length = 0;
  accounts.length = 0;
  txUserCreate = null;
  txAccountCreate = null;
  vi.unstubAllGlobals();
});

// ============================================
// 1) MODO DORMANTE Y VALIDACIONES DE ENTRADA
// ============================================
describe('modo dormante y validación de entrada', () => {
  it('sin GOOGLE_CLIENT_ID → 503 configured:false (no autentica a nadie)', async () => {
    const prev = process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    try {
      const res = await googlePOST(googleRequest({ credential: 'x' }, '10.0.0.1'), );
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.configured).toBe(false);
    } finally {
      if (prev) process.env.GOOGLE_CLIENT_ID = prev;
    }
  });

  it('con GOOGLE_CLIENT_ID pero sin credential → 400', async () => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
    stubTokeninfo(VALID_TOKEN);
    const res = await googlePOST(googleRequest({}, '10.0.0.2'), );
    expect(res.status).toBe(400);
  });
});

// ============================================
// 2) VERIFICACIÓN DEL ID TOKEN
// ============================================
describe('verificación del ID token', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  });

  it('Google rechaza el token (firma/expiración) → 401', async () => {
    stubTokeninfo({ error_description: 'Invalid Value' }, false);
    const res = await googlePOST(googleRequest({ credential: 'bad-token' }, '10.0.1.1'), );
    expect(res.status).toBe(401);
  });

  it('aud de OTRA aplicación → 401 (anti replay entre apps)', async () => {
    stubTokeninfo({ ...VALID_TOKEN, aud: 'another-app.apps.googleusercontent.com' });
    const res = await googlePOST(googleRequest({ credential: 'cross-app' }, '10.0.1.2'), );
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain('otra aplicación');
  });

  it('email_verified false → 401 (sin linking: anti secuestro de cuentas)', async () => {
    stubTokeninfo({ ...VALID_TOKEN, email_verified: 'false' });
    const res = await googlePOST(googleRequest({ credential: 'unverified' }, '10.0.1.3'), );
    expect(res.status).toBe(401);
    expect(accounts.length).toBe(0); // nada creado ni vinculado
  });

  it('iss desconocido → 401', async () => {
    stubTokeninfo({ ...VALID_TOKEN, iss: 'https://evil.example.com' });
    const res = await googlePOST(googleRequest({ credential: 'evil-iss' }, '10.0.1.4'), );
    expect(res.status).toBe(401);
  });
});

// ============================================
// 3) LOGIN DIRECTO (googleId ya vinculado)
// ============================================
describe('login con cuenta Google ya vinculada', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  });

  it('devuelve sesión opaca (cookie + token OPACO en el body) + user, sin crear nada', async () => {
    stubTokeninfo(VALID_TOKEN);
    users.push({
      id: 'user-1',
      telegramId: 'google-1234567890',
      username: 'Reidel Test',
      loftName: null,
      location: null,
      tipsCompleted: true,
      tokenVersion: 0,
    });
    accounts.push({
      id: 'acc-1',
      userId: 'user-1',
      email: 'reidel.test@gmail.com',
      passwordHash: null,
      provider: 'google',
      googleId: '1234567890',
      verified: true,
    });

    const res = await googlePOST(googleRequest({ credential: 'valid-token' }, '10.0.2.1'), );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(txUserCreate).toBeNull(); // no creó nada

    // B6 (teardown): el body lleva el TOKEN OPACO de la sesión propia
    // (43 chars base64url, SIN puntos) — ya NO el JWT legacy. La cookie
    // HttpOnly lleva el MISMO token (una sesión, dos transportes).
    expect(typeof data.token).toBe('string');
    expect((data.token as string).includes('.')).toBe(false);
    expect(data.token).toHaveLength(43);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain(data.token as string);
    expect(data.user.id).toBe('user-1');
  });
});

// ============================================
// 4) LINKING (email existente con contraseña)
// ============================================
describe('linking a cuenta email existente', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  });

  it('vincula googleId, marca verified y CONSERVA passwordHash', async () => {
    stubTokeninfo(VALID_TOKEN);
    users.push({
      id: 'user-2',
      telegramId: 'email-reidel.test@gmail.com',
      username: 'Usuario Email',
      loftName: null,
      location: null,
      tipsCompleted: true,
      tokenVersion: 0,
    });
    accounts.push({
      id: 'acc-2',
      userId: 'user-2',
      email: 'reidel.test@gmail.com',
      passwordHash: '$2a$10$existinghash',
      provider: 'email',
      googleId: null,
      verified: false,
    });

    const res = await googlePOST(googleRequest({ credential: 'valid-token' }, '10.0.3.1'), );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.user.id).toBe('user-2');
    expect(txUserCreate).toBeNull(); // no creó usuario nuevo

    const linked = accounts[0];
    expect(linked.googleId).toBe('1234567890');
    expect(linked.provider).toBe('google');
    expect(linked.verified).toBe(true);
    expect(linked.passwordHash).toBe('$2a$10$existinghash'); // no se pierde
  });
});

// ============================================
// 5) CREACIÓN (email nuevo)
// ============================================
describe('creación de cuenta solo-Google', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  });

  it('crea User + EmailAccount(provider google, sin hash, verified) en transacción', async () => {
    stubTokeninfo(VALID_TOKEN);

    const res = await googlePOST(googleRequest({ credential: 'valid-token' }, '10.0.4.1'), );
    expect(res.status).toBe(200);
    const data = await res.json();

    // User creado con el patrón de telegramId de Google
    expect(txUserCreate).not.toBeNull();
    expect(txUserCreate?.telegramId).toBe('google-1234567890');
    expect(txUserCreate?.username).toBe('Reidel Test'); // nombre del perfil

    // EmailAccount sin contraseña, provider google, verificado
    expect(txAccountCreate).not.toBeNull();
    expect(txAccountCreate?.passwordHash).toBeNull();
    expect(txAccountCreate?.provider).toBe('google');
    expect(txAccountCreate?.googleId).toBe('1234567890');
    expect(txAccountCreate?.verified).toBe(true);
    expect(txAccountCreate?.email).toBe('reidel.test@gmail.com'); // normalizado

    // B6: sesión operativa — token OPACO en el body (transporte
    // alternativo) + cookie HttpOnly con el MISMO token
    expect(typeof data.token).toBe('string');
    expect((data.token as string).includes('.')).toBe(false);
    expect(data.token).toHaveLength(43);
    expect(res.headers.get('set-cookie')).toContain(data.token as string);
    expect(data.user.telegramId).toBe('google-1234567890');
  });

  it('sin nombre en el perfil → username = parte local del email', async () => {
    stubTokeninfo({ ...VALID_TOKEN, name: '' });
    const res = await googlePOST(googleRequest({ credential: 'valid-token' }, '10.0.4.2'), );
    expect(res.status).toBe(200);
    expect(txUserCreate?.username).toBe('reidel.test');
  });
});

// ============================================
// 6) RATE LIMIT
// ============================================
describe('rate limiting', () => {
  beforeEach(() => {
    process.env.GOOGLE_CLIENT_ID = CLIENT_ID;
  });

  it('el 11º intento desde la misma IP → 429', async () => {
    stubTokeninfo({ ...VALID_TOKEN, aud: 'wrong' }); // 401s rápidos

    let lastStatus = 0;
    for (let i = 0; i < 11; i++) {
      const res = await googlePOST(googleRequest({ credential: 'x' }, '10.0.5.1'), );
      lastStatus = res.status;
    }
    expect(lastStatus).toBe(429);
  });
});
