// ============================================
// TESTS B2 — COOKIE HTTPONLY EN WEB/QVAPAY (plan fase 1)
// ============================================
// Cubre el bloque B2 del plan (docs/plan-fase1-sesiones.md §B2):
//   1. EMISORES: los 4 emisores de sesión web fijan la cookie
//      '__Host-palomagest-session' (HttpOnly; Secure; SameSite=Lax;
//      Path=/). B6 (teardown): el body lleva el TOKEN OPACO de la
//      MISMA sesión (transporte alternativo de webviews sin cookies)
//      — ya NO el JWT legacy (el Bearer legacy no autentica rutas).
//      — /api/auth/google, /api/auth/google/callback (303),
//      /api/auth/qvapay y /api/auth/telegram-link/status (linked).
//      En BD queda SOLO el hash de la sesión opaca, kind 'cookie'.
//   2. CSRF central: extractAuthContext rechaza cookie + método
//      mutante + Origin fuera de la allowlist (defensa en profundidad
//      sobre SameSite=Lax); GET/HEAD/OPTIONS y Bearer no se afectan;
//      sin Origin (clientes no navegador) pasa.
//   3. apiFetch: reintento ÚNICO al 401 con /api/auth/refresh —
//      rotación de cookie (sin Bearer) o migración native (Bearer
//      muerto → token opaco rotatorio persistido) — sin bucles, sin
//      cascada en logins (F2-fix) ni en peticiones anónimas.
//
// NOTA: los tokens/usuarios son DISTINTOS por test para no contaminar
// los caches en memoria (60 s) de session.ts — mismo criterio que
// session-core.test.ts.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// URL absoluta para apiFetch: el fetch nativo de Node (undici) rechaza
// URLs relativas — con NEXT_PUBLIC_APP_URL el wrapper construye
// https://palomagest.test/… en todos los casos.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://palomagest.test';
});

// ============================================
// BD mockeada con estado en memoria (patrón session-core.test.ts)
// ============================================
const h = vi.hoisted(() => {
  const sessions = new Map<string, any>();
  const telegramLinkCodes = new Map<string, any>();
  const users = new Map<string, any>();
  const rateHits: { key: string; createdAt: Date }[] = [];
  function reset() {
    sessions.clear();
    telegramLinkCodes.clear();
    users.clear();
    rateHits.length = 0;
  }
  return { sessions, telegramLinkCodes, users, rateHits, reset };
});

vi.mock('@/lib/db', () => {
  const mockDb: any = {
    $executeRaw: vi.fn(async () => 0),
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          revokedAt: null,
          replacedById: null,
          retiredAt: null,
          createdAt: new Date(),
          ...data,
        };
        h.sessions.set(row.id as string, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        h.sessions.get(where.id) ?? null
      ),
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = h.sessions.get(where.id);
          if (!row) throw new Error('Sesión no encontrada');
          Object.assign(row, data);
          return row;
        }
      ),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    telegramLinkCode: {
      // Tabla del login web por código (v4.6.0) — clave = código en claro
      findUnique: vi.fn(async ({ where }: { where: { code: string } }) =>
        h.telegramLinkCodes.get(where.code) ?? null
      ),
      deleteMany: vi.fn(async ({ where }: { where: { code: string } }) => {
        const existed = h.telegramLinkCodes.delete(where.code);
        return { count: existed ? 1 : 0 };
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) return h.users.get(where.id as string) ?? null;
        return null;
      }),
    },
    rateLimitHit: {
      // count=0 → dbCheckRateLimit siempre permite (no es el sujeto aquí)
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: { data: { key: string } }) => {
        h.rateHits.push({ key: data.key, createdAt: new Date() });
        return {};
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };
  mockDb.$transaction = vi.fn(
    async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb)
  );
  return { db: mockDb };
});

// ============================================
// Servicios de identidad externos mockeados (Google / QvaPay)
// ============================================
const ext = vi.hoisted(() => ({
  verifyGoogleIdToken: vi.fn(),
  resolveGoogleAccount: vi.fn(),
  verifyQvaPayInitData: vi.fn(),
  resolveQvaPayAccount: vi.fn(),
}));
vi.mock('@/lib/google-auth-server', () => ({
  verifyGoogleIdToken: ext.verifyGoogleIdToken,
  resolveGoogleAccount: ext.resolveGoogleAccount,
}));
vi.mock('@/lib/qvapay', () => ({
  verifyQvaPayInitData: ext.verifyQvaPayInitData,
}));
vi.mock('@/lib/qvapay-auth-server', () => ({
  resolveQvaPayAccount: ext.resolveQvaPayAccount,
}));

import { SESSION_COOKIE_NAME, hashToken } from '@/lib/session';
import { createJWT, extractAuthContext } from '@/lib/auth';
import { POST as googlePOST } from '@/app/api/auth/google/route';
import { POST as googleCallbackPOST } from '@/app/api/auth/google/callback/route';
import { POST as qvapayPOST } from '@/app/api/auth/qvapay/route';
import { GET as telegramLinkStatusGET } from '@/app/api/auth/telegram-link/status/route';
import {
  apiFetch,
  clearWebSession,
  markCookieSession,
  WEB_SESSION_FLAG_KEY,
} from '@/lib/api';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

/** Usuario fixture completo (forma de resolveGoogleAccount/resolveQvaPayAccount). */
function seedUser(id: string) {
  const user = {
    id,
    telegramId: null,
    username: `Usuario ${id}`,
    loftName: 'Palomar Test',
    loftPhoto: null,
    location: 'La Habana',
    tipsCompleted: true,
    tokenVersion: 0,
    qvaPayUsername: null,
  };
  h.users.set(id, user);
  return user;
}

// ============================================
// 1. EMISORES — Set-Cookie '__Host-' + token OPACO en el body
// ============================================
describe('B2 · Emisores de sesión fijan la cookie HttpOnly', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'test-google-client';
    process.env.QVAPAY_APP_SECRET = 'test-qvapay-secret';
    process.env.QVAPAY_APP_UUID = 'test-qvapay-uuid';
  });

  it('POST /api/auth/google: 200 con Set-Cookie __Host- + token OPACO en el body', async () => {
    const user = seedUser('u-google-b2');
    ext.verifyGoogleIdToken.mockResolvedValue({ sub: 'g-1', email: 'a@b.c' });
    ext.resolveGoogleAccount.mockResolvedValue({
      userId: user.id,
      email: 'a@b.c',
      tokenVersion: 0,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      tipsCompleted: true,
      telegramId: null,
    });

    const res = await googlePOST(
      req('/api/auth/google', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ credential: 'id-token-de-google' }),
      })
    );

    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');

    const body = await res.json();
    // B6 (teardown): el body lleva el token OPACO (sin puntos —
    // transporte alternativo), NO el JWT legacy
    expect(typeof body.token).toBe('string');
    expect((body.token as string).includes('.')).toBe(false);
    expect(body.user.id).toBe(user.id);
    // Es el MISMO token de la cookie (una sola sesión, dos transportes)
    const cookieToken = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))![1];
    expect(body.token).toBe(cookieToken);

    // En BD quedó la sesión opaca: SOLO el hash como PK, kind cookie
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.kind).toBe('cookie');
    expect(row.platform).toBe('web');
    expect(row.userId).toBe(user.id);
    // La PK es el hash del token de la cookie — NUNCA el token en claro
    expect(row.id).toBe(hashToken(cookieToken));
    expect(row.id).not.toBe(cookieToken);
  });

  it('POST /api/auth/google/callback: 303 con Set-Cookie y SIN token en la URL (B6)', async () => {
    const user = seedUser('u-google-cb-b2');
    ext.verifyGoogleIdToken.mockResolvedValue({ sub: 'g-2', email: 'a@b.c' });
    ext.resolveGoogleAccount.mockResolvedValue({
      userId: user.id,
      email: 'a@b.c',
      tokenVersion: 0,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      tipsCompleted: true,
      telegramId: null,
    });

    const form = new URLSearchParams({
      credential: 'id-token-de-google',
      g_csrf_token: 'csrf-123',
    });
    const res = await googleCallbackPOST(
      req('/api/auth/google/callback', {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'g_csrf_token=csrf-123',
        },
        body: form.toString(),
      })
    );

    expect(res.status).toBe(303);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    const location = res.headers.get('location') ?? '';
    // B6: el JWT (y cualquier token) YA NO viaja por la URL — solo el
    // marcador no sensible del retorno
    expect(location).not.toContain('palomagest-token');
    expect(location).not.toContain('token=');
    expect(location).toContain('#auth-return=google');
    // La sesión opaca quedó en BD (cookie) — única credencial emitida
    expect(h.sessions.size).toBe(1);
    expect([...h.sessions.values()][0].kind).toBe('cookie');
  });

  it('POST /api/auth/qvapay: 200 con Set-Cookie y plataforma qvapay', async () => {
    const user = seedUser('u-qvapay-b2');
    ext.verifyQvaPayInitData.mockReturnValue({ user: { username: 'qp' }, uuid: 'qp-1' });
    ext.resolveQvaPayAccount.mockResolvedValue({
      userId: user.id,
      tokenVersion: 0,
      isNewAccount: false,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      tipsCompleted: true,
      telegramId: null,
      qvaPayUsername: 'qp',
    });

    const res = await qvapayPOST(
      req('/api/auth/qvapay', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: 'init-data-firmado' }),
      })
    );

    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    const body = await res.json();
    // B6: token OPACO en el body (transporte alternativo, no JWT legacy)
    expect((body.token as string).includes('.')).toBe(false);
    expect(body.user.id).toBe(user.id);
    expect([...h.sessions.values()][0].platform).toBe('qvapay');
  });

  it('GET /api/auth/telegram-link/status (linked): 200 con Set-Cookie + token opaco', async () => {
    const user = seedUser('u-tglink-b2');
    h.telegramLinkCodes.set('AB3D7K', {
      code: 'AB3D7K',
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: new Date(),
      userId: user.id,
    });

    const res = await telegramLinkStatusGET(req('/api/auth/telegram-link/status?code=ab3d7k'));

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('linked');
    // B6: token OPACO en el body
    expect((body.token as string).includes('.')).toBe(false);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    // El código se consumió (entrega única) y la sesión opaca existe
    expect(h.telegramLinkCodes.size).toBe(0);
    expect([...h.sessions.values()][0].userId).toBe(user.id);
  });
});

// ============================================
// 2. CSRF CENTRAL — extractAuthContext (cookie + mutante + Origin)
// ============================================
describe('B2 · CSRF central en extractAuthContext', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
  });

  function cookieReq(method: string, token: string, origin?: string): NextRequest {
    return req('/api/anything', {
      method,
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${token}`,
        ...(origin ? { origin } : {}),
      },
    });
  }

  /** Fila de sesión opaca válida para el token dado (cache LRU limpio por token único). */
  function seedCookieSession(token: string, userId: string): void {
    h.sessions.set(hashToken(token), {
      id: hashToken(token),
      userId,
      familyId: `fam-${userId}`,
      kind: 'cookie',
      platform: 'web',
      createdAt: new Date(),
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + 3_600_000),
      absoluteExpiresAt: new Date(Date.now() + 3_600_000),
      revokedAt: null,
      replacedById: null,
      retiredAt: null,
    });
  }

  it('cookie + POST + Origin AJENO → rechazada (null)', async () => {
    seedUser('u-csrf-1');
    seedCookieSession('tok-csrf-reject', 'u-csrf-1');

    const ctx = await extractAuthContext(cookieReq('POST', 'tok-csrf-reject', 'https://evil.example'));
    expect(ctx).toBeNull();
  });

  it('cookie + POST + Origin permitido → autentica por cookie', async () => {
    seedUser('u-csrf-2');
    seedCookieSession('tok-csrf-allow', 'u-csrf-2');

    const ctx = await extractAuthContext(
      cookieReq('POST', 'tok-csrf-allow', 'https://gestiondepalomares.cu')
    );
    expect(ctx).toEqual({ userId: 'u-csrf-2', method: 'cookie' });
  });

  it('cookie + GET + Origin ajeno → pasa (método seguro, sin CSRF)', async () => {
    seedUser('u-csrf-3');
    seedCookieSession('tok-csrf-get', 'u-csrf-3');

    const ctx = await extractAuthContext(cookieReq('GET', 'tok-csrf-get', 'https://evil.example'));
    expect(ctx).toEqual({ userId: 'u-csrf-3', method: 'cookie' });
  });

  it('cookie + POST SIN Origin → pasa (cliente no navegador)', async () => {
    seedUser('u-csrf-4');
    seedCookieSession('tok-csrf-noorigin', 'u-csrf-4');

    const ctx = await extractAuthContext(cookieReq('POST', 'tok-csrf-noorigin'));
    expect(ctx).toEqual({ userId: 'u-csrf-4', method: 'cookie' });
  });

  it('Bearer opaco + POST + Origin ajeno → NO se afecta (no es cookie)', async () => {
    seedUser('u-csrf-5');
    h.sessions.set(hashToken('tok-bearer-csrf'), {
      id: hashToken('tok-bearer-csrf'),
      userId: 'u-csrf-5',
      familyId: 'f5',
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

    const ctx = await extractAuthContext(
      req('/api/anything', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-bearer-csrf', origin: 'https://evil.example' },
      })
    );
    expect(ctx).toEqual({ userId: 'u-csrf-5', method: 'bearer-opaque' });
  });

  it('JWT legacy + POST → null (B6: ya no autentica, con o sin Origin)', async () => {
    seedUser('u-csrf-6');
    const jwt = createJWT({ userId: 'u-csrf-6', tv: 0 });
    const ctx = await extractAuthContext(
      req('/api/anything', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, origin: 'https://evil.example' },
      })
    );
    expect(ctx).toBeNull();
  });
});

// ============================================
// 3. apiFetch — reintento único con /api/auth/refresh al 401
// ============================================
describe('B2 · apiFetch: reintento con refresh al 401', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }

  it('Bearer muerto → refresh {kind:native} → persiste el opaco y reintenta con él', async () => {
    // Token de sesión en localStorage (transporte alternativo):
    // plataforma 'web' para apiFetch
    localStorage.setItem('palomagest-web-token', 'opaco.muerto.de.sesion.prev');
    const calls: Array<{ url: string; init: RequestInit }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        if (String(url).endsWith('/api/auth/refresh')) {
          expect(init.method).toBe('POST');
          expect(String((init as any).body)).toBe(JSON.stringify({ kind: 'native' }));
          return jsonResponse(200, { success: true, sessionMode: 'opaque', token: 'opaco-nuevo-rotado' });
        }
        const auth = new Headers(init.headers).get('authorization') ?? '';
        if (!auth) return jsonResponse(401, { error: 'No autorizado' });
        if (auth === 'Bearer opaco.muerto.de.sesion.prev') return jsonResponse(401, { error: 'revoked' });
        return jsonResponse(200, { ok: true });
      })
    );

    const res = await apiFetch('/api/pigeons');
    expect(res.status).toBe(200);

    // 1 petición original (token muerto) + 1 refresh + 1 reintento (opaco)
    expect(calls.filter((c) => c.url.endsWith('/api/pigeons'))).toHaveLength(2);
    const retry = calls.filter((c) => c.url.endsWith('/api/pigeons'))[1];
    expect(new Headers(retry.init.headers).get('authorization')).toBe('Bearer opaco-nuevo-rotado');
    // El opaco rotatorio quedó persistido en el mismo slot
    expect(localStorage.getItem('palomagest-web-token')).toBe('opaco-nuevo-rotado');
    vi.unstubAllGlobals();
  });

  it('modo cookie (sin Bearer): refresh sin body (rotación por Set-Cookie) y reintento', async () => {
    // Marca de cookie SIN token: apiFetch no adjunta Authorization
    markCookieSession();
    const refreshCalls: RequestInit[] = [];
    let profileCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        if (String(url).endsWith('/api/auth/refresh')) {
          refreshCalls.push(init);
          return jsonResponse(200, { success: true, sessionMode: 'opaque' });
        }
        if (String(url).endsWith('/api/settings/profile')) {
          profileCalls += 1;
          // 1ª: la cookie caducó → 401. Reintento (cookie rotada): 200.
          return profileCalls === 1
            ? jsonResponse(401, { error: 'sesión expirada' })
            : jsonResponse(200, { ok: true });
        }
        return jsonResponse(401, { error: 'inesperado' });
      })
    );

    const res = await apiFetch('/api/settings/profile');
    expect(res.status).toBe(200);
    expect(profileCalls).toBe(2);
    // El refresh fue SIN body: rotación de la cookie (Set-Cookie), no native
    expect(refreshCalls).toHaveLength(1);
    expect((refreshCalls[0] as any).body).toBeUndefined();
    vi.unstubAllGlobals();
  });

  it('refresh fallido → limpia la sesión y dispara palomagest-unauthorized (sin bucle)', async () => {
    localStorage.setItem('palomagest-web-token', 'opaco.muerto.sin.refresco');
    markCookieSession();
    const unauthorized = vi.fn();
    window.addEventListener('palomagest-unauthorized', unauthorized);
    let refreshCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith('/api/auth/refresh')) {
          refreshCalls += 1;
          return jsonResponse(401, { error: 'Sesión inválida' });
        }
        return jsonResponse(401, { error: 'No autorizado' });
      })
    );

    const res = await apiFetch('/api/pigeons');
    expect(res.status).toBe(401);
    expect(refreshCalls).toBe(1); // UN solo intento, sin bucle
    expect(unauthorized).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem(WEB_SESSION_FLAG_KEY)).toBeNull();
    window.removeEventListener('palomagest-unauthorized', unauthorized);
    vi.unstubAllGlobals();
  });

  it('401 de un endpoint de LOGIN: ni refresh ni limpieza (F2-fix)', async () => {
    localStorage.setItem('palomagest-web-token', 'opaco.stale.de.sesion');
    let refreshCalls = 0;
    const unauthorized = vi.fn();
    window.addEventListener('palomagest-unauthorized', unauthorized);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith('/api/auth/refresh')) {
          refreshCalls += 1;
        }
        return jsonResponse(401, { error: 'Credencial inválida' });
      })
    );

    const res = await apiFetch('/api/auth/qvapay', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ initData: 'x' }),
    });
    expect(res.status).toBe(401);
    expect(refreshCalls).toBe(0);
    expect(unauthorized).not.toHaveBeenCalled();
    // La sesión (aunque esté vieja) NO se limpia por un login fallido
    expect(localStorage.getItem('palomagest-web-token')).toBe('opaco.stale.de.sesion');
    window.removeEventListener('palomagest-unauthorized', unauthorized);
    vi.unstubAllGlobals();
  });

  it('401 anónimo (sin sesión conocida): sin refresh, sin eventos (F2-fix)', async () => {
    let refreshCalls = 0;
    const unauthorized = vi.fn();
    window.addEventListener('palomagest-unauthorized', unauthorized);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (String(url).endsWith('/api/auth/refresh')) {
          refreshCalls += 1;
        }
        return jsonResponse(401, { error: 'No autorizado' });
      })
    );

    const res = await apiFetch('/api/license/status');
    expect(res.status).toBe(401);
    expect(refreshCalls).toBe(0);
    expect(unauthorized).not.toHaveBeenCalled();
    window.removeEventListener('palomagest-unauthorized', unauthorized);
    vi.unstubAllGlobals();
  });

  it('clearWebSession también retira la marca de sesión por cookie', () => {
    markCookieSession();
    localStorage.setItem('palomagest-web-token', 'x');
    localStorage.setItem('palomagest-web-user', '{}');
    clearWebSession();
    expect(localStorage.getItem(WEB_SESSION_FLAG_KEY)).toBeNull();
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem('palomagest-web-user')).toBeNull();
  });
});
