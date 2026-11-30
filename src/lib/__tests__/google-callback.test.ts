// TESTS — /api/auth/google/callback (GIS modo redirect) — contrato B6
// ============================================
// El login_uri del flujo redirect de Google Identity Services:
//   1. CSRF doble-submit: cookie g_csrf_token === campo del form
//   2. Token inválido/ausente → redirect con #palomagest-auth-error=…
//   3. Flujo válido (B6, teardown del plan fase 1): 303 a / con la
//      sesión SOLO como cookie HttpOnly (Set-Cookie) — SIN token en la
//      URL (ni fragment ni query), con el marcador no sensible
//      #auth-return=google y el eco validado del ?shell-nonce=…
//   4. GET → 303 a / sin marcador
// Sigue el patrón de google-auth.test.ts (db en memoria + fetch stub).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';

// ---- BD en memoria ----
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

vi.mock('@/lib/db', () => ({
  db: {
    // B2 (plan fase 1): el callback crea la fila opaca de sesión
    // (createSession de src/lib/session.ts) — el mock la materializa.
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data })),
    },
    emailAccount: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, string> }) => {
        let account: MockEmailAccount | null = null;
        if (where.googleId) account = accounts.find((a) => a.googleId === where.googleId) || null;
        else if (where.email) account = accounts.find((a) => a.email === where.email) || null;
        if (!account) return null;
        const user = users.find((u) => u.id === account!.userId) || null;
        return user ? { ...account, user } : { ...account, user: null };
      }),
      updateMany: vi.fn(async () => ({ count: 1 })),
      update: vi.fn(async ({ where }: { where: { id: string } }) => {
        return accounts.find((a) => a.id === where.id) || null;
      }),
    },
    $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        user: {
          create: vi.fn(async ({ data }: { data: object }) => ({
            id: 'new-user-id', loftName: null, location: null,
            tipsCompleted: true, tokenVersion: 0, ...data,
          })),
        },
        emailAccount: {
          create: vi.fn(async ({ data }: { data: object }) => ({
            id: 'new-account-id', ...data,
          })),
        },
      })
    ),
  },
}));

import { POST as callbackPOST, GET as callbackGET } from '@/app/api/auth/google/callback/route';
import { SESSION_COOKIE_NAME } from '@/lib/session';

const CSRF = 'csrf-token-123';

function callbackRequest(
  form: Record<string, string>,
  opts: { cookie?: string; query?: string } = {}
): NextRequest {
  return new NextRequest(
    `https://gestiondepalomares.cu/api/auth/google/callback${opts.query ?? ''}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        'X-Forwarded-For': `93.1.1.${Math.floor(Math.random() * 250)}`,
        ...(opts.cookie !== undefined ? { Cookie: opts.cookie } : {}),
      },
      body: new URLSearchParams(form).toString(),
    }
  );
}

function stubTokeninfo(payload: object | null, ok = true) {
  const fetchMock = vi.fn(async () => ({ ok, json: async () => payload }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const VALID_INFO = {
  aud: CLIENT_ID,
  iss: 'accounts.google.com',
  sub: '999',
  email: 'nuevo@test.com',
  email_verified: 'true',
  name: 'Nuevo Usuario',
};

beforeEach(() => {
  vi.stubEnv('GOOGLE_CLIENT_ID', CLIENT_ID);
  users.length = 0;
  accounts.length = 0;
});

describe('CSRF doble-submit (g_csrf_token)', () => {
  it('cookie ausente → redirect de error (sin tocar la BD)', async () => {
    stubTokeninfo(VALID_INFO);
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: '' }
    ));
    expect(res.status).toBe(303);
    const loc = res.headers.get('location') || '';
    expect(loc).toContain('#palomagest-auth-error=');
  });

  it('cookie ≠ body → redirect de error', async () => {
    stubTokeninfo(VALID_INFO);
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: 'otro' },
      { cookie: `g_csrf_token=${CSRF}` }
    ));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain('palomagest-auth-error=');
  });
});

describe('token inválido', () => {
  it('tokeninfo rechaza → redirect de error legible', async () => {
    stubTokeninfo(null, false);
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: `g_csrf_token=${CSRF}` }
    ));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain('palomagest-auth-error=');
  });

  it('aud de otra app → redirect de error', async () => {
    stubTokeninfo({ ...VALID_INFO, aud: 'otra-app' });
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: `g_csrf_token=${CSRF}` }
    ));
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toContain('palomagest-auth-error=');
  });
});

describe('flujo válido (B6): sesión por cookie, SIN token en la URL', () => {
  it('redirige 303 con Set-Cookie HttpOnly y sin token en NINGUNA parte de la URL', async () => {
    stubTokeninfo(VALID_INFO);
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: `g_csrf_token=${CSRF}` }
    ));

    expect(res.status).toBe(303);
    const loc = res.headers.get('location') || '';
    // Aterriza en la raíz de la app con el marcador del retorno
    expect(loc.startsWith('https://gestiondepalomares.cu/#auth-return=google')).toBe(true);
    // B6 (PG-05/PG-10): el token NUNCA viaja por URL (ni fragment ni query)
    expect(loc).not.toContain('palomagest-token');
    expect(loc).not.toContain('?');
    expect(decodeURIComponent(loc)).not.toContain('?token=');

    // La sesión llega SOLO como cookie HttpOnly de sesión opaca
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    // El token de la cookie es OPACO (sin puntos — no un JWT)
    const cookieToken = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))![1];
    expect(cookieToken.includes('.')).toBe(false);
  });

  it('con ?shell-nonce válido → eco en la redirección (flujo del webview de la APK)', async () => {
    stubTokeninfo(VALID_INFO);
    const nonce = 'nonce-del-shell-22-chars-ok';
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: `g_csrf_token=${CSRF}`, query: `?shell-nonce=${encodeURIComponent(nonce)}` }
    ));

    expect(res.status).toBe(303);
    const loc = res.headers.get('location') || '';
    expect(loc).toContain(`shell-nonce=${encodeURIComponent(nonce)}`);
    expect(loc).toContain('#auth-return=google');
    // El eco no mete token alguno
    expect(loc).not.toContain('palomagest-token');
  });

  it('con ?shell-nonce malformado → SIN eco (no se refleja basura)', async () => {
    stubTokeninfo(VALID_INFO);
    const res = await callbackPOST(callbackRequest(
      { credential: 'tok', g_csrf_token: CSRF },
      { cookie: `g_csrf_token=${CSRF}`, query: '?shell-nonce=abc' }
    ));

    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://gestiondepalomares.cu/#auth-return=google');
  });
});

describe('GET (fallback)', () => {
  it('redirige a / sin marcador', async () => {
    const req = new NextRequest('https://gestiondepalomares.cu/api/auth/google/callback');
    const res = await callbackGET(req);
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe('https://gestiondepalomares.cu/');
  });
});
