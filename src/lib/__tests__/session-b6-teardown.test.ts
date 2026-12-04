// ============================================
// TESTS B6 — TEARDOWN Y ENDURECIMIENTO FINAL (plan fase 1)
// ============================================
// Cubre el bloque B6 (docs/plan-fase1-sesiones.md §B6) — cierre de la
// fase 1 de sesiones (PG-05/PG-06/PG-10):
//
//   1. FIN DEL DUAL-MODE (extractAuthContext):
//      - Bearer JWT legacy → YA NO autentica (retirado de la cadena)
//      - X-Telegram-Init-Data → YA NO autentica (solo se canjea en
//        /api/auth/telegram/exchange, PG-06)
//      - cookie inválida + JWT legacy → null (no cae al retirado)
//      - cookie/Bearer opacos siguen autenticando (control positivo)
//   2. REFRESH (canje, no transporte):
//      - sin sesión → 401 (smoke diario del plan B6)
//      - Bearer opaco → ROTACIÓN (familia, fila retirada)
//      - JWT legacy válido → canje UNA vez por sesión opaca (PG-07:
//        verifyJWT estricto + tokenVersion)
//      - JWT legacy revocado (tv antiguo) / expirado → 401 sin sesión
//   3. INITDATA A 24 H: la ventana y sus bordes (23 h pasa, 25 h expira)
//   4. MANIFEST: esquema custom palomagest:// RETIRADO; autoVerify intacto
//   5. CALLBACK DE GOOGLE: 303 SIN token en la URL (ni fragment ni
//      query) — cookie + marcador no sensible + eco validado del
//      ?shell-nonce=… (lo que el webview de la APK necesita para el
//      link-code del App Link de retorno, PG-10)
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { sign, signData } from '@telegram-apps/init-data-node';
import { readFileSync } from 'fs';
import { join } from 'path';

// URL absoluta para fetch de Node (mismo convenio que session-b2/b3/b4).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://palomagest.test';
});

// ============================================
// BD mockeada con estado en memoria (patrón session-b2/b3/b4)
// ============================================
const h = vi.hoisted(() => {
  const sessions = new Map<string, any>();
  const users = new Map<string, any>();
  const rateHits: string[] = [];
  function reset() {
    sessions.clear();
    users.clear();
    rateHits.length = 0;
  }
  return { sessions, users, rateHits, reset };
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
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) => {
        if (where.id) return h.users.get(where.id as string) ?? null;
        return null;
      }),
    },
    rateLimitHit: {
      count: vi.fn(async () => 0),
      create: vi.fn(async ({ data }: { data: { key: string } }) => {
        h.rateHits.push(data.key);
        return {};
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };
    // v4.25.0 (N-11): anti-replay del canje legacy ( UNIQUE tokenHash en BD)
  mockDb.legacyJwtRedeem = {
    create: vi.fn(async ({ data }: { data: { tokenHash: string } }) => ({ ...data })),
  };
mockDb.$transaction = vi.fn(
    async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb)
  );
  return { db: mockDb };
});

// Servicios de identidad de Google mockeados (para el callback).
const g = vi.hoisted(() => ({ verify: vi.fn(), resolve: vi.fn() }));
vi.mock('@/lib/google-auth-server', () => ({
  verifyGoogleIdToken: g.verify,
  resolveGoogleAccount: g.resolve,
}));

import { SESSION_COOKIE_NAME, hashToken } from '@/lib/session';
import { createJWT, extractAuthContext } from '@/lib/auth';
import { POST as refreshPOST } from '@/app/api/auth/refresh/route';
import { POST as callbackPOST } from '@/app/api/auth/google/callback/route';
import { TELEGRAM_INITDATA_MAX_AGE_S, validateInitData } from '@/lib/telegram-initdata';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

/** Fila de sesión opaca válida para el token dado (cache LRU limpio por token único). */
function seedSession(token: string, userId: string, kind: 'cookie' | 'native' = 'native'): void {
  h.sessions.set(hashToken(token), {
    id: hashToken(token),
    userId,
    familyId: `fam-${userId}`,
    kind,
    platform: kind === 'native' ? 'android' : 'web',
    createdAt: new Date(),
    lastUsedAt: new Date(),
    expiresAt: new Date(Date.now() + 3_600_000),
    absoluteExpiresAt: new Date(Date.now() + 3_600_000),
    revokedAt: null,
    replacedById: null,
    retiredAt: null,
  });
}

const BOT_TOKEN = 'token-del-bot-para-b6';

/** initData firmada como lo hace Telegram (misma técnica que telegram-initdata.test.ts). */
function signedInitData(token: string, authDate: Date): string {
  return sign(
    { user: { id: 646464, firstName: 'Criador' } } as Parameters<typeof sign>[0],
    token,
    authDate,
    signData as Parameters<typeof sign>[3]
  );
}

// ============================================
// 1. FIN DEL DUAL-MODE — extractAuthContext
// ============================================
describe('B6 · extractAuthContext: fin del dual-mode', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
    vi.unstubAllEnvs();
  });

  it('Bearer JWT legacy YA NO autentica (retirado de la cadena — B6)', async () => {
    h.users.set('u-b6-jwt', { id: 'u-b6-jwt', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-b6-jwt', tv: 0 });
    const ctx = await extractAuthContext(
      req('/api/test', { headers: { Authorization: `Bearer ${jwt}` } })
    );
    expect(ctx).toBeNull();
  });

  it('X-Telegram-Init-Data YA NO autentica (solo se canjea — PG-06)', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', BOT_TOKEN);
    const initData = signedInitData(BOT_TOKEN, new Date());
    // La initData ES válida (firma + frescura): el canje la aceptaría…
    expect(validateInitData(initData).ok).toBe(true);
    // …pero la cadena de autenticación YA NO la acepta por header
    const ctx = await extractAuthContext(
      req('/api/test', { headers: { 'X-Telegram-Init-Data': initData } })
    );
    expect(ctx).toBeNull();
  });

  it('cookie inválida + Bearer JWT legacy → null (no cae al método retirado)', async () => {
    h.users.set('u-b6-fallback', { id: 'u-b6-fallback', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-b6-fallback', tv: 0 });
    const ctx = await extractAuthContext(
      req('/api/test', {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=token-opaco-falso`,
          Authorization: `Bearer ${jwt}`,
        },
      })
    );
    expect(ctx).toBeNull();
  });

  it('control positivo: cookie y Bearer OPACOS siguen autenticando', async () => {
    h.users.set('u-b6-ok', { id: 'u-b6-ok' });
    seedSession('tok-opaco-cookie-b6', 'u-b6-ok', 'cookie');
    seedSession('tok-opaco-bearer-b6', 'u-b6-ok', 'native');

    const byCookie = await extractAuthContext(
      req('/api/test', { headers: { cookie: `${SESSION_COOKIE_NAME}=tok-opaco-cookie-b6` } })
    );
    expect(byCookie).toEqual({ userId: 'u-b6-ok', method: 'cookie' });

    const byBearer = await extractAuthContext(
      req('/api/test', { headers: { Authorization: 'Bearer tok-opaco-bearer-b6' } })
    );
    expect(byBearer).toEqual({ userId: 'u-b6-ok', method: 'bearer-opaque' });
  });
});

// ============================================
// 2. REFRESH — rotación, canje legacy y smoke 401
// ============================================
describe('B6 · POST /api/auth/refresh (canje, no transporte)', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
  });

  it('sin sesión → 401 (smoke diario del plan B6)', async () => {
    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', body: '{}' })
    );
    expect(res.status).toBe(401);
    expect(h.sessions.size).toBe(0);
  });

  it('Bearer opaco → ROTACIÓN: token nuevo, fila antigua retirada, misma familia', async () => {
    h.users.set('u-b6-rot', { id: 'u-b6-rot' });
    seedSession('tok-opaco-rotar-b6', 'u-b6-rot', 'native');

    const res = await refreshPOST(
      req('/api/auth/refresh', {
        method: 'POST',
        headers: { Authorization: 'Bearer tok-opaco-rotar-b6' },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(typeof body.token).toBe('string');
    expect(body.token).not.toBe('tok-opaco-rotar-b6');
    // La fila ANTIGUA quedó retirada y la nueva nace limpia (misma familia)
    const oldRow = h.sessions.get(hashToken('tok-opaco-rotar-b6'));
    expect(oldRow.replacedById).toBe(hashToken(body.token));
    const newRow = h.sessions.get(hashToken(body.token));
    expect(newRow.kind).toBe('native');
    expect(newRow.familyId).toBe(oldRow.familyId);
  });

  it('JWT legacy VÁLIDO → canje UNA vez por sesión opaca (ventana de migración)', async () => {
    h.users.set('u-b6-mig', { id: 'u-b6-mig', tokenVersion: 3 });
    const jwt = createJWT({ userId: 'u-b6-mig', tv: 3 });

    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } })
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(SESSION_COOKIE_NAME);
    expect(setCookie).toContain('HttpOnly');
    // La sesión creada es opaca (kind cookie por defecto), SOLO el hash en BD
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.userId).toBe('u-b6-mig');
    expect(row.kind).toBe('cookie');
    const cookieToken = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))![1];
    expect(row.id).toBe(hashToken(cookieToken));
    expect(row.id).not.toBe(cookieToken);
  });

  it('JWT legacy con kind native → token opaco en el body (migración APK de B5)', async () => {
    h.users.set('u-b6-apk', { id: 'u-b6-apk', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-b6-apk', tv: 0 });

    const res = await refreshPOST(
      req('/api/auth/refresh', {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}`, 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'native', platform: 'android' }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.token).toBeTruthy();
    expect((body.token as string).includes('.')).toBe(false); // opaco, no JWT
    expect(res.headers.get('set-cookie')).toBeNull();
    const row = h.sessions.get(hashToken(body.token));
    expect(row.kind).toBe('native');
    expect(row.platform).toBe('android');
  });

  it('JWT legacy REVOCADO (tv antiguo tras bump) → 401 sin crear sesión', async () => {
    h.users.set('u-b6-rev', { id: 'u-b6-rev', tokenVersion: 2 });
    const jwt = createJWT({ userId: 'u-b6-rev', tv: 0 }); // versión pre-bump

    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } })
    );
    expect(res.status).toBe(401);
    expect(h.sessions.size).toBe(0);
  });

  it('JWT legacy EXPIRADO → 401 (contrato estricto de verifyJWT, PG-07)', async () => {
    vi.useFakeTimers();
    try {
      h.users.set('u-b6-exp', { id: 'u-b6-exp', tokenVersion: 0 });
      const jwt = createJWT({ userId: 'u-b6-exp', tv: 0 }, 0);
      vi.setSystemTime(new Date(Date.now() + 2000));
      const res = await refreshPOST(
        req('/api/auth/refresh', {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}` },
        })
      );
      expect(res.status).toBe(401);
    } finally {
      vi.useRealTimers();
    }
    expect(h.sessions.size).toBe(0);
  });
});

// ============================================
// 3. INITDATA — ventana de 24 h (B6)
// ============================================
describe('B6 · ventana de initData: 24 h (solo canje/login)', () => {
  beforeEach(() => {
    vi.unstubAllEnvs();
    vi.stubEnv('TELEGRAM_BOT_TOKEN', BOT_TOKEN);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('TELEGRAM_INITDATA_MAX_AGE_S = 24 h (antes 7 días)', () => {
    expect(TELEGRAM_INITDATA_MAX_AGE_S).toBe(24 * 60 * 60);
  });

  it('initData de 23 h sigue válida para el CANJE (webview vivo del día)', () => {
    const initData = signedInitData(BOT_TOKEN, new Date(Date.now() - 23 * 60 * 60 * 1000));
    expect(validateInitData(initData).ok).toBe(true);
  });

  it('initData de 25 h → expired (re-canje al reabrir desde el bot)', () => {
    const initData = signedInitData(BOT_TOKEN, new Date(Date.now() - 25 * 60 * 60 * 1000));
    expect(validateInitData(initData)).toEqual({ ok: false, reason: 'expired' });
  });
});

// ============================================
// 4. MANIFEST — esquema custom retirado
// ============================================
describe('B6 · AndroidManifest: sin esquema custom palomagest://', () => {
  it('NO declara el intent-filter del esquema custom (retirado en B6)', () => {
    const manifest = readFileSync(
      join(process.cwd(), 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf-8'
    );
    // El contrato real: NINGUN intent-filter declara el esquema custom
    // (la cadena solo aparece en el comentario que documenta la retirada)
    expect(manifest).not.toContain('android:scheme="palomagest"');
    expect(manifest).not.toContain('<data android:scheme="palomagest"');
    // Y solo quedan dos intent-filters: MAIN/LAUNCHER y el App Link https
    expect(manifest.match(/<intent-filter/g)?.length).toBe(2);
  });

  it('conserva el App Link verificado (autoVerify + host del origen público)', () => {
    const manifest = readFileSync(
      join(process.cwd(), 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf-8'
    );
    expect(manifest).toContain('android:autoVerify="true"');
    expect(manifest).toContain('android:scheme="https"');
    expect(manifest).toContain('android:host="gestiondepalomares.cu"');
    expect(manifest).toContain('android:pathPrefix="/auth"');
  });
});

// ============================================
// 5. CALLBACK DE GOOGLE — sin JWT en la URL (B6)
// ============================================
describe('B6 · POST /api/auth/google/callback: sin token en la URL', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
    process.env.GOOGLE_CLIENT_ID = 'test-client-id-b6';
    g.verify.mockResolvedValue({ sub: 'b6-1', email: 'a@b.c' });
    g.resolve.mockResolvedValue({
      userId: 'u-b6-google',
      email: 'a@b.c',
      tokenVersion: 0,
      username: 'CriadorB6',
      loftName: null,
      location: null,
      tipsCompleted: true,
      telegramId: null,
    });
  });

  /** POST del callback de GIS con el CSRF doble-submit correcto. */
  function callbackPost(url: string): Promise<Response> {
    const form = new URLSearchParams({ credential: 'id-token', g_csrf_token: 'csrf-1' });
    return callbackPOST(
      req(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          cookie: 'g_csrf_token=csrf-1',
        },
        body: form.toString(),
      })
    );
  }

  it('303 con Set-Cookie HttpOnly y SIN token en la URL (marcador no sensible)', async () => {
    const res = await callbackPost('/api/auth/google/callback');

    expect(res.status).toBe(303);
    const location = res.headers.get('location') ?? '';
    // Sin token en NINGÚN sitio de la URL (ni fragment ni query)
    expect(location).not.toContain('palomagest-token');
    expect(location).not.toContain('token=');
    // Marcador del retorno (fuerza 'web' en el arranque del primer login)
    expect(location).toContain('#auth-return=google');
    // La sesión viaja SOLO como cookie HttpOnly de sesión opaca
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    // En BD quedó la fila opaca (hash-only)
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.kind).toBe('cookie');
    expect(row.userId).toBe('u-b6-google');
    const cookieToken = setCookie.match(new RegExp(`${SESSION_COOKIE_NAME}=([^;]+)`))![1];
    expect(row.id).toBe(hashToken(cookieToken));
  });

  it('con ?shell-nonce válido → ECO en la redirección (link-code del webview de la APK)', async () => {
    const nonce = 'nonce-del-shell-22-chars-ok';
    const res = await callbackPost(`/api/auth/google/callback?shell-nonce=${encodeURIComponent(nonce)}`);

    expect(res.status).toBe(303);
    const location = res.headers.get('location') ?? '';
    expect(location).toContain(`shell-nonce=${encodeURIComponent(nonce)}`);
    // El eco no introduce token alguno en la URL
    expect(location).not.toContain('palomagest-token');
  });

  it('shell-nonce malformado (corto) → SIN eco en la redirección', async () => {
    const res = await callbackPost('/api/auth/google/callback?shell-nonce=abc');

    expect(res.status).toBe(303);
    const location = res.headers.get('location') ?? '';
    expect(location).not.toContain('shell-nonce');
    expect(location).toBe('https://palomagest.test/#auth-return=google');
  });
});
