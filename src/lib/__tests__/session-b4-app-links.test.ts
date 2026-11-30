// ============================================
// TESTS B4 — APP LINKS VERIFICADOS + CÓDIGO TEMPORAL (plan fase 1)
// ============================================
// Cubre el bloque B4 (docs/plan-fase1-sesiones.md §B4) — PG-10:
//
//   1. ASSETLINKS: public/.well-known/assetlinks.json — JSON válido
//      con la huella pública del keystore v2 (la misma que verifica
//      release-apk.yml en cada build) y el package_name del manifest.
//      (B6: el esquema custom palomagest:// se RETIRÓ del manifest —
//      el App Link verificado es el único retorno del login.)
//   2. ENDPOINTS (llegaron en B1 — aquí se fija su contrato dentro
//      del flujo B4):
//      - POST /api/auth/link-code: requiere sesión (401 sin ella),
//        valida el nonce del shell (400) y emite code de un solo uso.
//      - POST /api/auth/exchange: canje code+nonce → sesión NATIVA
//        (token opaco sin puntos en el body, sin Set-Cookie);
//        código quemado al consumir (replay → 401 'consumed'); nonce
//        incorrecto → 401 'nonce-mismatch' y el código también queda
//        quemado (fail-closed).
//   3. HELPERS DE api.ts (B4):
//      - getOrCreateShellNonce: crea base64url de 16 bytes y es
//        idempotente (persiste en localStorage del shell).
//      - readShellNonceFromUrl: lee ?shell-nonce=… (8-256 chars).
//      - requestLinkCode: body {nonce} + Bearer si existe; null sin
//        nonce o con 401/429/5xx/sin red.
//      - buildAuthCompleteUrl: /auth/complete?code=…&nonce=… sobre
//        el origen público — SIN token en la URL.
//      - exchangeLinkCode: body {code, nonce} → {token, expiresAt}.
//
// NOTA: tokens/usuarios distintos por test para no contaminar los
// caches en memoria (60 s) de session.ts y auth.ts.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { readFileSync } from 'fs';
import { join } from 'path';

// URL absoluta para fetch de Node (mismo convenio que session-b2/b3).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_APP_URL = 'https://palomagest.test';
});

// ============================================
// BD mockeada con estado en memoria (patrón session-b2/b3)
// ============================================
const h = vi.hoisted(() => {
  const sessions = new Map<string, any>();
  const linkCodes = new Map<string, any>();
  const users = new Map<string, any>();
  function reset() {
    sessions.clear();
    linkCodes.clear();
    users.clear();
  }
  return { sessions, linkCodes, users, reset };
});

vi.mock('@/lib/db', () => {
  const mockDb: any = {
    $executeRaw: vi.fn(async () => 0),
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { revokedAt: null, replacedById: null, retiredAt: null, createdAt: new Date(), ...data };
        h.sessions.set(row.id as string, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) => h.sessions.get(where.id) ?? null),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        const row = h.sessions.get(where.id);
        if (!row) throw new Error('Sesión no encontrada');
        Object.assign(row, data);
        return row;
      }),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    sessionLinkCode: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = { consumedAt: null, createdAt: new Date(), ...data };
        h.linkCodes.set(row.codeHash as string, row);
        return row;
      }),
      findUnique: vi.fn(async ({ where }: { where: { codeHash: string } }) => h.linkCodes.get(where.codeHash) ?? null),
      update: vi.fn(async ({ where, data }: { where: { codeHash: string }; data: Record<string, unknown> }) => {
        const row = h.linkCodes.get(where.codeHash);
        if (!row) throw new Error('Código no encontrado');
        Object.assign(row, data);
        return row;
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, unknown> }) =>
        where.id ? h.users.get(where.id as string) ?? null : null
      ),
    },
    rateLimitHit: {
      count: vi.fn(async () => 0),
      create: vi.fn(async () => ({})),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  };
  mockDb.$transaction = vi.fn(async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb));
  return { db: mockDb };
});

import { SESSION_COOKIE_NAME, hashToken, LINK_CODE_TTL_S } from '@/lib/session';
import { POST as linkCodePOST } from '@/app/api/auth/link-code/route';
import { POST as exchangePOST } from '@/app/api/auth/exchange/route';
import {
  getOrCreateShellNonce,
  readShellNonceFromUrl,
  requestLinkCode,
  buildAuthCompleteUrl,
  exchangeLinkCode,
  SHELL_NONCE_KEY,
} from '@/lib/api';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

function jsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...(headers ?? {}) },
  });
}

/** Sesión opaca por cookie (la del webview del origen público tras B2). */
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

const NONCE = 'nonce-del_shell_22chars_ok';

// ============================================
// 1. ASSETLINKS.JSON — huella pública servida por el origen
// ============================================
describe('B4 · /.well-known/assetlinks.json', () => {
  it('existe, es JSON válido y declara la huella del keystore v2', () => {
    const raw = readFileSync(
      join(process.cwd(), 'public', '.well-known', 'assetlinks.json'),
      'utf-8'
    );
    const doc = JSON.parse(raw);
    expect(Array.isArray(doc)).toBe(true);
    const entry = doc[0];
    expect(entry.relation).toContain('delegate_permission/common.handle_all_urls');
    expect(entry.target.namespace).toBe('android_app');
    expect(entry.target.package_name).toBe('com.ada.palomagest.com');
    // Huella PÚBLICA del keystore v2 — la misma que verifica
    // release-apk.yml del repo PalomaGest-APK en cada build.
    expect(entry.target.sha256_cert_fingerprints).toEqual([
      '2F:16:CA:7B:56:53:0A:75:AF:6B:2C:5F:01:1F:04:FA:96:C5:D7:14:EB:F4:13:84:AE:E5:A0:04:92:EE:7F:2A',
    ]);
  });

  it('AndroidManifest: App Link autoVerify y SIN esquema custom (retirado en B6)', () => {
    const manifest = readFileSync(
      join(process.cwd(), 'android', 'app', 'src', 'main', 'AndroidManifest.xml'),
      'utf-8'
    );
    expect(manifest).toContain('android:autoVerify="true"');
    expect(manifest).toContain('android:host="gestiondepalomares.cu"');
    expect(manifest).toContain('android:pathPrefix="/auth"');
    // B6 (teardown): el esquema custom palomagest:// se RETIRÓ — solo el
    // App Link verificado puede devolver la sesión al shell (PG-10)
    expect(manifest).not.toContain('android:scheme="palomagest"');
  });
});

// ============================================
// 2. ENDPOINTS dentro del flujo B4
// ============================================
describe('B4 · POST /api/auth/link-code (emisión)', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
  });

  it('sin sesión → 401 (el código se emite SOLO con sesión web válida)', async () => {
    const res = await linkCodePOST(
      req('/api/auth/link-code', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nonce: NONCE }),
      })
    );
    expect(res.status).toBe(401);
    expect(h.linkCodes.size).toBe(0);
  });

  it('con cookie de sesión + nonce válido → code de un solo uso (hash en BD)', async () => {
    h.users.set('u-b4-emit', { id: 'u-b4-emit' });
    seedCookieSession('tok-cookie-b4-emit', 'u-b4-emit');

    const res = await linkCodePOST(
      req('/api/auth/link-code', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=tok-cookie-b4-emit`,
          // Origin del propio origen público (el webview de la APK corre aquí)
          origin: 'https://gestiondepalomares.cu',
        },
        body: JSON.stringify({ nonce: NONCE }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(typeof body.code).toBe('string');
    expect(body.expiresIn).toBe(LINK_CODE_TTL_S);
    // En BD queda SOLO el hash del código (nunca el código en claro)
    expect(h.linkCodes.size).toBe(1);
    const row = [...h.linkCodes.values()][0];
    expect(row.codeHash).toBe(hashToken(body.code));
    expect(row.codeHash).not.toBe(body.code);
    expect(row.nonceHash).toBe(hashToken(NONCE));
    expect(row.userId).toBe('u-b4-emit');
  });

  it('nonce ausente/malformado → 400 sin emitir', async () => {
    h.users.set('u-b4-bad', { id: 'u-b4-bad' });
    seedCookieSession('tok-cookie-b4-bad', 'u-b4-bad');

    const res = await linkCodePOST(
      req('/api/auth/link-code', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=tok-cookie-b4-bad`,
        },
        body: JSON.stringify({ nonce: 'abc' }), // <8 chars
      })
    );
    expect(res.status).toBe(400);
    expect(h.linkCodes.size).toBe(0);
  });
});

describe('B4 · POST /api/auth/exchange (canje)', () => {
  beforeEach(() => {
    h.reset();
    vi.clearAllMocks();
  });

  /** Emite un código real contra la BD mock y devuelve el code en claro. */
  async function issueCode(userId: string, nonce: string): Promise<string> {
    h.users.set(userId, { id: userId });
    const code = 'codigo-opaco-de-32-bytes-base64url!!'; // estable para el test
    h.linkCodes.set(hashToken(code), {
      codeHash: hashToken(code),
      nonceHash: hashToken(nonce),
      userId,
      creatingSessionId: null,
      expiresAt: new Date(Date.now() + 60_000),
      consumedAt: null,
      createdAt: new Date(),
    });
    return code;
  }

  it('code+nonce correctos → sesión NATIVA (token opaco sin puntos, sin Set-Cookie)', async () => {
    const code = await issueCode('u-b4-x', NONCE);

    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: NONCE }),
      })
    );

    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    // Transporte NATIVO: el token opaco (sin puntos) viaja en el body
    expect(typeof body.token).toBe('string');
    expect((body.token as string).includes('.')).toBe(false);
    expect(body.expiresAt).toBeDefined();
    // Sin Set-Cookie: el shell no usa cookies (origen https://localhost)
    expect(res.headers.get('set-cookie')).toBeNull();
    // En BD: sesión kind native, platform android, hash-only
    const row = [...h.sessions.values()][0];
    expect(row.kind).toBe('native');
    expect(row.platform).toBe('android');
    expect(row.userId).toBe('u-b4-x');
    expect(row.id).toBe(hashToken(body.token));
    // El código quedó consumido
    expect(h.linkCodes.get(hashToken(code))!.consumedAt).not.toBeNull();
  });

  it('replay del código consumido → 401 reason "consumed"', async () => {
    const code = await issueCode('u-b4-replay', NONCE);
    // Primer canje correcto
    await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: NONCE }),
      })
    );
    // Replay del MISMO código
    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: NONCE }),
      })
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.reason).toBe('consumed');
  });

  it('nonce incorrecto → 401 "nonce-mismatch" Y el código queda quemado (fail-closed)', async () => {
    const code = await issueCode('u-b4-nonce', NONCE);

    const bad = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: 'nonce-incorrecto-22-chars' }),
      })
    );
    expect(bad.status).toBe(401);
    expect((await bad.json()).reason).toBe('nonce-mismatch');

    // Fail-closed: el código se consumió en el intento fallido — ni un
    // segundo intento con el nonce CORRECTO puede usarlo.
    const retry = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: NONCE }),
      })
    );
    expect(retry.status).toBe(401);
    expect((await retry.json()).reason).toBe('consumed');
    // Sin sesión emitida en ningún momento
    expect(h.sessions.size).toBe(0);
  });

  it('código expirado (60 s) → 401 "expired"', async () => {
    const code = 'codigo-expirado-de-32-bytes-b64url!!';
    h.linkCodes.set(hashToken(code), {
      codeHash: hashToken(code),
      nonceHash: hashToken(NONCE),
      userId: 'u-b4-exp',
      creatingSessionId: null,
      expiresAt: new Date(Date.now() - 1_000), // ya vencido
      consumedAt: null,
      createdAt: new Date(),
    });

    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce: NONCE }),
      })
    );
    expect(res.status).toBe(401);
    expect((await res.json()).reason).toBe('expired');
  });

  it('código inexistente → 401 "invalid-code"', async () => {
    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'codigo-fantasma-de-32-bytes!!', nonce: NONCE }),
      })
    );
    expect(res.status).toBe(401);
    expect((await res.json()).reason).toBe('invalid-code');
  });

  it('body sin code/nonce → 400', async () => {
    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      })
    );
    expect(res.status).toBe(400);
  });
});

// ============================================
// 3. HELPERS DE api.ts (lado cliente del flujo B4)
// ============================================
describe('B4 · helpers del cliente (api.ts)', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // URL limpia: el shell-nonce NO está en la barra por defecto
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  it('getOrCreateShellNonce: crea base64url de 16 B y es idempotente', () => {
    const first = getOrCreateShellNonce();
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/);
    // Persistido en localStorage del shell
    expect(localStorage.getItem(SHELL_NONCE_KEY)).toBe(first);
    // Idempotente: la segunda lectura devuelve el mismo nonce
    expect(getOrCreateShellNonce()).toBe(first);
  });

  it('readShellNonceFromUrl: lee ?shell-nonce=… y rechaza fuera de rango', () => {
    window.history.replaceState(null, '', `/?shell-nonce=${NONCE}`);
    expect(readShellNonceFromUrl()).toBe(NONCE);
    // Fuera del rango 8-256 de la ruta → '' (como si no viniera)
    window.history.replaceState(null, '', '/?shell-nonce=abc');
    expect(readShellNonceFromUrl()).toBe('');
    window.history.replaceState(null, '', '/');
    expect(readShellNonceFromUrl()).toBe('');
  });

  it('requestLinkCode: body {nonce} (+Bearer si existe) y parsea la respuesta', async () => {
    localStorage.setItem('palomagest-web-token', 'token-de-sesion-en-bearer');
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        return jsonResponse(200, { success: true, code: 'codigo-opaco-emitido-32-bytes!!', expiresIn: 60 });
      })
    );

    const result = await requestLinkCode(NONCE);
    expect(result).toEqual({ code: 'codigo-opaco-emitido-32-bytes!!', expiresIn: 60 });

    const linkCall = calls.find((c) => c.url.endsWith('/api/auth/link-code'));
    expect(linkCall).toBeDefined();
    expect((linkCall!.init as any).method).toBe('POST');
    expect(JSON.parse(String((linkCall!.init as any).body))).toEqual({ nonce: NONCE });
    // Bearer adjunto si existe (la cookie viaja sola por credentials)
    expect(new Headers((linkCall!.init as any).headers).get('authorization')).toBe('Bearer token-de-sesion-en-bearer');
    expect((linkCall!.init as any).credentials).toBe('same-origin');
  });

  it('requestLinkCode: 401/429/sin red → null (la sesión queda como web)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { error: 'No autorizado' })));
    expect(await requestLinkCode(NONCE)).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(429, { error: 'Rate limit' })));
    expect(await requestLinkCode(NONCE)).toBeNull();

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    expect(await requestLinkCode(NONCE)).toBeNull();

    // Sin nonce: ni siquiera llama
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    expect(await requestLinkCode('')).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('buildAuthCompleteUrl: /auth/complete?code=…&nonce=… SIN token en la URL', () => {
    const url = buildAuthCompleteUrl('codigo-emitido-32-bytes-b64url!!', NONCE);
    expect(url).toBe(
      `https://palomagest.test/auth/complete?code=codigo-emitido-32-bytes-b64url%21%21&nonce=${encodeURIComponent(NONCE)}`
    );
    // Ni el JWT ni el token opaco viajan en la URL (PG-10)
    expect(url).not.toContain('token');
    expect(new URL(url).pathname).toBe('/auth/complete');
  });

  it('exchangeLinkCode: body {code, nonce} → {token, expiresAt}', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        return jsonResponse(200, {
          success: true,
          sessionMode: 'opaque',
          token: 'token-opaco-nativo-sin-puntos',
          expiresAt: '2026-12-06T00:00:00.000Z',
        });
      })
    );

    const result = await exchangeLinkCode('codigo-32-bytes!!', NONCE);
    expect(result).toEqual({
      token: 'token-opaco-nativo-sin-puntos',
      expiresAt: '2026-12-06T00:00:00.000Z',
    });
    const ex = calls.find((c) => c.url.endsWith('/api/auth/exchange'));
    expect(JSON.parse(String((ex!.init as any).body))).toEqual({
      code: 'codigo-32-bytes!!',
      nonce: NONCE,
    });
  });

  it('exchangeLinkCode: 401 (código quemado) → null', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(401, { error: '…', reason: 'consumed' })));
    expect(await exchangeLinkCode('codigo-32-bytes!!', NONCE)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    expect(await exchangeLinkCode('codigo-32-bytes!!', NONCE)).toBeNull();
  });
});
