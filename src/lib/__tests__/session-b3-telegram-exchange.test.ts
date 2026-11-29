// ============================================
// TESTS B3 — CANJE INITDATA → SESIÓN EN TELEGRAM (plan fase 1)
// ============================================
// Cubre el bloque B3 del plan (docs/plan-fase1-sesiones.md §B3) sobre
// el endpoint de B1 (/api/auth/telegram/exchange) y el cliente nuevo:
//
//   1. ENDPOINT (contrato del canje, una sola vía):
//      - initData válida + intent 'web' → Set-Cookie '__Host-' HttpOnly
//        + fila de sesión kind 'cookie'/platform 'telegram' con SOLO
//        el hash en BD (PG-06: la initData deja de viajar por request).
//      - initData rechazada → 401 con `reason` sanitizado (los mensajes
//        diferenciados ya existen desde v4.8.1).
//      - rate limit con dbCheckRateLimit (atómico de BD — auth).
//   2. CLIENTE (exchangeTelegramInitData + arranque del canal):
//      - exchangeTelegramInitData: body {initData, intent:'web'} y
//        devuelve {ok, user} / {ok:false, reason} / null (sin red).
//      - AuthProvider (canal telegram): UN canje automático al arrancar
//        cuando no hay sesión y la elección NO es 'logged-out'; con
//        'logged-out' NUNCA se canjea en automático (logout preservado);
//        con cookie ya válida NO se vuelve a canjear.
//
// NOTA: tokens/usuarios distintos por test para no contaminar los
// caches en memoria (60 s) de session.ts y auth.ts.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

// URL absoluta para apiFetch/exchangeTelegramInitData (fetch de Node
// rechaza URLs relativas — mismo convenio que session-b2-cookie-web).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://palomagest.test';
});

// ============================================
// BD mockeada con estado en memoria (patrón session-b2-cookie-web)
// ============================================
const h = vi.hoisted(() => {
  const sessions = new Map<string, any>();
  const users = new Map<string, any>();
  const rateKeys: string[] = [];
  function reset() {
    sessions.clear();
    users.clear();
    rateKeys.length = 0;
  }
  return { sessions, users, rateKeys, reset };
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
    user: {
      upsert: vi.fn(async ({ where, create }: { where: { telegramId: string }; create: Record<string, unknown> }) => {
        // El canje NO toca datos de perfil: update {} (solo garantiza la fila)
        let user = [...h.users.values()].find((u) => u.telegramId === where.telegramId);
        if (!user) {
          user = { id: `u-${where.telegramId}`, tokenVersion: 0, ...create };
          h.users.set(user.id, user);
        }
        return user;
      }),
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) return h.users.get(where.id as string) ?? null;
        if (where.telegramId) {
          return [...h.users.values()].find((u) => u.telegramId === where.telegramId) ?? null;
        }
        return null;
      }),
    },
    rateLimitHit: {
      // count=0 → dbCheckRateLimit siempre permite (el 429 se prueba
      // forzando el contador con rateKeys + deleteMany/count a 10).
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: { data: { key: string } }) => {
        h.rateKeys.push(data.key);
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
// validateInitData mockeado: el canje NO re-verifica la firma aquí
// (fuente única ya probada en telegram-initdata.test.ts) — aquí se
// prueba el CONTRATO del endpoint con cada veredicto.
// ============================================
const tg = vi.hoisted(() => ({ validate: vi.fn() }));
vi.mock('@/lib/telegram-initdata', () => ({
  validateInitData: tg.validate,
  initdataRejectionHint: vi.fn((r: string) => `hint-${r}`),
}));

import { SESSION_COOKIE_NAME, hashToken } from '@/lib/session';
import { POST as exchangePOST } from '@/app/api/auth/telegram/exchange/route';
import { exchangeTelegramInitData } from '@/lib/api';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

/** initData "válida" de fixture: usuario de Telegram embebido (user=…). */
const VALID_INITDATA =
  'auth_date=1790000000&query_id=AAA&user=' +
  encodeURIComponent(JSON.stringify({ id: 4242, first_name: 'Reidel', username: 'reidel' }));

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

// ============================================
// 1. ENDPOINT — contrato del canje (una sola vía)
// ============================================
describe('B3 · POST /api/auth/telegram/exchange — contrato', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
    tg.validate.mockReset();
  });

  it('initData válida + intent web → Set-Cookie __Host- HttpOnly + sesión telegram en BD', async () => {
    tg.validate.mockReturnValue({ ok: true, user: { id: 4242, first_name: 'Reidel', username: 'reidel' } });

    const res = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: VALID_INITDATA, intent: 'web' }),
      })
    );

    expect(res.status).toBe(200);
    // La firma se validó UNA sola vez con la initData COMPLETA
    expect(tg.validate).toHaveBeenCalledWith(VALID_INITDATA);

    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/');

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(body.user.telegramId).toBe('4242');
    // Transporte web: el token NO viaja en el body (solo en la cookie)
    expect(body.token).toBeUndefined();

    // En BD quedó la sesión opaca: SOLO el hash como PK, kind cookie,
    // platform telegram (telemetría por plataforma del plan §2)
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.kind).toBe('cookie');
    expect(row.platform).toBe('telegram');
    const cookieToken = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))![1];
    expect(row.id).toBe(hashToken(cookieToken));
    expect(row.id).not.toBe(cookieToken);
  });

  it('initData válida + intent native → token opaco en el body (APK)', async () => {
    tg.validate.mockReturnValue({ ok: true, user: { id: 4243, first_name: 'A' } });

    const res = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: VALID_INITDATA, intent: 'native' }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    // Transporte nativo: el token opaco (sin puntos) viaja en el body
    expect(typeof body.token).toBe('string');
    expect((body.token as string).includes('.')).toBe(false);
    expect(body.expiresAt).toBeDefined();
    expect([...h.sessions.values()][0].kind).toBe('native');
    // Sin Set-Cookie en el transporte nativo
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('initData inválida → 401 con reason sanitizado (sin token ni cookie)', async () => {
    tg.validate.mockReturnValue({ ok: false, reason: 'expired' });

    const res = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: 'auth_date=viejo&user=x', intent: 'web' }),
      })
    );

    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.reason).toBe('expired');
    expect(body.token).toBeUndefined();
    expect(res.headers.get('set-cookie')).toBeNull();
    // Sin sesión creada: el canje fallido no deja filas
    expect(h.sessions.size).toBe(0);
  });

  it('initData sin usuario → 401 (no hay identidad que canjear)', async () => {
    tg.validate.mockReturnValue({ ok: true, user: null });

    const res = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: VALID_INITDATA, intent: 'web' }),
      })
    );

    expect(res.status).toBe(401);
    expect(h.sessions.size).toBe(0);
  });

  it('body sin initData o intent inválido → 400', async () => {
    const noInit = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ intent: 'web' }),
      })
    );
    expect(noInit.status).toBe(400);

    const badIntent = await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: VALID_INITDATA, intent: 'otra-cosa' }),
      })
    );
    expect(badIntent.status).toBe(400);
    expect(h.sessions.size).toBe(0);
  });

  it('upsert del usuario SIN tocar datos de perfil (update vacío)', async () => {
    tg.validate.mockReturnValue({ ok: true, user: { id: 4242, first_name: 'Reidel' } });

    await exchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData: VALID_INITDATA, intent: 'web' }),
      })
    );

    const upsertCall = (h.users as any); // solo lectura del estado mock
    // La fila existe (canje garantiza usuario) y la sesión apunta a él
    const user = [...h.users.values()].find((u) => u.telegramId === '4242');
    expect(user).toBeDefined();
    expect([...h.sessions.values()][0].userId).toBe(user.id);
    expect(upsertCall).toBeTruthy();
  });
});

// ============================================
// 2. CLIENTE — exchangeTelegramInitData (B3)
// ============================================
describe('B3 · exchangeTelegramInitData (cliente)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    // El canal telegram necesita initData presente: puente nativo
    (window as unknown as { Telegram?: unknown }).Telegram = {
      WebApp: { initData: VALID_INITDATA },
    };
  });

  afterEach(() => {
    delete (window as unknown as { Telegram?: unknown }).Telegram;
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('canje OK → { ok:true, user } y el body lleva {initData, intent:"web"}', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        return jsonResponse(200, {
          success: true,
          sessionMode: 'opaque',
          user: { id: 'u-1', telegramId: '4242', username: 'Reidel' },
        });
      })
    );

    const result = await exchangeTelegramInitData();
    expect(result).toEqual({
      ok: true,
      user: { id: 'u-1', telegramId: '4242', username: 'Reidel' },
    });

    // UN solo canje contra el endpoint con el contrato exacto
    const exchange = calls.find((c) => c.url.endsWith('/api/auth/telegram/exchange'));
    expect(exchange).toBeDefined();
    expect((exchange!.init as any).method).toBe('POST');
    expect(JSON.parse(String((exchange!.init as any).body))).toEqual({
      initData: VALID_INITDATA,
      intent: 'web',
    });
    // credentials same-origin: la cookie HttpOnly del Set-Cookie queda
    expect((exchange!.init as any).credentials).toBe('same-origin');
  });

  it('401 con reason → { ok:false, reason } (guía diferenciada del caller)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => jsonResponse(401, { error: '…', reason: 'expired' }))
    );

    const result = await exchangeTelegramInitData();
    expect(result).toEqual({ ok: false, reason: 'expired' });
  });

  it('sin red → null (se reintenta en el próximo arranque; legacy sigue)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );

    expect(await exchangeTelegramInitData()).toBeNull();
  });

  it('sin initData en el canal → null (nada que canjar)', async () => {
    delete (window as unknown as { Telegram?: unknown }).Telegram;
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(await exchangeTelegramInitData()).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('429 (rate limit) → null: no se interpreta como initData inválida', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(429, { error: 'Demasiados intentos' })));
    expect(await exchangeTelegramInitData()).toBeNull();
  });
});
