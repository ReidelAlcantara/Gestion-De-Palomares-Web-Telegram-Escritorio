// ============================================
// TESTS NÚCLEO DE SESIONES PROPIAS (plan fase 1, bloque B1)
// ============================================
// Cubre el ciclo completo de la credencial opaca:
//   1. Token opaco: formato (43 chars, sin puntos) y hash SHA-256
//   2. createSession: persiste SOLO el hash, TTL deslizante/absoluto,
//      familia nueva por login
//   3. validateSession: válida → userId; renovación deslizante con
//      tope absoluto; expirada (deslizante y absoluta) → null;
//      revocada → null
//   4. rotateSession: token nuevo + fila antigua retirada
//      (replacedById/retiredAt); REPLAY del token viejo → familia
//      revocada COMPLETA (detección de roto)
//   5. revokeSession / revokeAllForUser
//   6. Cookie '__Host-': flags completos; expiración (logout)
//   7. isAllowedWebOrigin: allowlist + previews Vercel + sin Origin
//   8. link-code + exchange: emisión, canje OK, un solo uso, nonce
//      (eco + fail-closed), expiración, código inválido
//   9. extractAuthContext (B6: SOLO cookie opaca → Bearer opaco; el
//      JWT legacy y la initData por header ya no autentican)
//  10. Endpoints: session (401/200+sessionMode), refresh (rotación y
//      canje legacy→opaco), logout (revocación+cookie expirada),
//      telegram/exchange (initData inválida → 401 con reason; válida
//      web → Set-Cookie; válida native → token), CSRF Origin → 403,
//      revoke-tokens (doble defensa: bump + filas revocadas)
//
// NOTA: los tokens/usuarios son DISTINTOS por test para no contaminar
// los caches en memoria (60 s) de session.ts — mismo criterio que
// jwt-revocation.test.ts.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { sign, signData } from '@telegram-apps/init-data-node';

// ============================================
// BD mockeada con estado en memoria (sesiones, códigos, usuarios,
// hits de rate-limit) — misma técnica que jwt-revocation.test.ts
// ============================================
const h = vi.hoisted(() => {
   
  const sessions = new Map<string, any>();
   
  const linkCodes = new Map<string, any>();
   
  const users = new Map<string, any>();
   
  const rateHits: { key: string; createdAt: Date }[] = [];
  function reset() {
    sessions.clear();
    linkCodes.clear();
    users.clear();
    rateHits.length = 0;
  }
  return { sessions, linkCodes, users, rateHits, reset };
});

vi.mock('@/lib/db', () => {
  /** ¿Cumple la fila el where plano de Prisma (v===null exige null)? */
  function matches(row: Record<string, unknown>, where: Record<string, unknown>): boolean {
    for (const [k, v] of Object.entries(where)) {
      // undefined del spread cuenta como NULL de columna
      const actual = row[k] ?? null;
      if (v === null ? actual !== null : actual !== v) return false;
    }
    return true;
  }

   
  const mockDb: any = {
    $executeRaw: vi.fn(async () => 0),
    session: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        h.sessions.get(where.id) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        // Defaults de columna como los materializa Prisma al crear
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
      update: vi.fn(
        async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const row = h.sessions.get(where.id);
          if (!row) throw new Error('Sesión no encontrada');
          Object.assign(row, data);
          return row;
        }
      ),
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: Record<string, unknown>;
          data: Record<string, unknown>;
        }) => {
          let count = 0;
          for (const row of h.sessions.values()) {
            if (matches(row, where)) {
              Object.assign(row, data);
              count++;
            }
          }
          return { count };
        }
      ),
    },
    sessionLinkCode: {
      findUnique: vi.fn(async ({ where }: { where: { codeHash: string } }) =>
        h.linkCodes.get(where.codeHash) ?? null
      ),
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
        const row: Record<string, unknown> = {
          id: `lc_${h.linkCodes.size + 1}`,
          createdAt: new Date(),
          ...data,
        };
        h.linkCodes.set(row.codeHash as string, row);
        return row;
      }),
      update: vi.fn(
        async ({ where, data }: { where: { codeHash: string }; data: Record<string, unknown> }) => {
          const row = h.linkCodes.get(where.codeHash);
          if (!row) throw new Error('Código no encontrado');
          Object.assign(row, data);
          return row;
        }
      ),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
    user: {
      findUnique: vi.fn(
        async ({
          where,
          select,
        }: {
           
          where: Record<string, unknown>;
          select?: Record<string, boolean>;
        }) => {
          let u: Record<string, unknown> | undefined = undefined;
          if (where.id) u = h.users.get(where.id as string);
          else if (where.telegramId)
            u = [...h.users.values()].find((x) => x.telegramId === where.telegramId);
          if (!u) return null;
          if (select) {
            const out: Record<string, unknown> = {};
            for (const k of Object.keys(select)) out[k] = u[k];
            return out;
          }
          return { ...u };
        }
      ),
      update: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { id: string };
           
          data: any;
        }) => {
          const u = h.users.get(where.id);
          if (!u) throw new Error('Usuario no encontrado');
          if (data.tokenVersion?.increment !== undefined) {
            u.tokenVersion += data.tokenVersion.increment;
          } else {
            Object.assign(u, data);
          }
          return { ...u };
        }
      ),
      upsert: vi.fn(
        async ({
          where,
          create,
        }: {
           
          where: Record<string, unknown>;
           
          create: Record<string, unknown>;
        }) => {
           
          let u: any = [...h.users.values()].find((x) => x.telegramId === where.telegramId);
          if (!u) {
            u = {
              id: `u_${h.users.size + 1}`,
              tokenVersion: 0,
              ...create,
            };
            h.users.set(u.id, u);
          }
          return { ...u };
        }
      ),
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
  // $transaction interactiva: ejecuta el callback con el mismo mock
  // (los advisory locks son no-ops — $executeRaw)
    // v4.25.0 (N-11): anti-replay del canje legacy ( UNIQUE tokenHash en BD)
  mockDb.legacyJwtRedeem = {
    create: vi.fn(async ({ data }: { data: { tokenHash: string } }) => ({ ...data })),
  };
mockDb.$transaction = vi.fn(
    async (fn: (tx: typeof mockDb) => Promise<unknown>) => fn(mockDb)
  );
  return { db: mockDb };
});

import {
  SESSION_COOKIE_NAME,
  SESSION_TTL_SLIDING_MS,
  buildExpiredSessionCookie,
  buildSessionCookie,
  consumeLinkCode,
  createLinkCode,
  createSession,
  generateSessionToken,
  hashToken,
  isAllowedWebOrigin,
  revokeAllForUser,
  revokeSession,
  rotateSession,
  validateSession,
} from '@/lib/session';
import { createJWT, extractAuthContext } from '@/lib/auth';
import { GET as sessionGET } from '@/app/api/auth/session/route';
import { POST as refreshPOST } from '@/app/api/auth/refresh/route';
import { POST as logoutPOST } from '@/app/api/auth/logout/route';
import { POST as telegramExchangePOST } from '@/app/api/auth/telegram/exchange/route';
import { POST as linkCodePOST } from '@/app/api/auth/link-code/route';
import { POST as exchangePOST } from '@/app/api/auth/exchange/route';
import { POST as revokeTokensPOST } from '@/app/api/auth/revoke-tokens/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

function reqWithCookie(token: string, url = '/api/test'): NextRequest {
  return req(url, { headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` } });
}

function reqWithBearer(token: string, url = '/api/test'): NextRequest {
  return req(url, { headers: { Authorization: `Bearer ${token}` } });
}

// ============================================
// 1-2. Token opaco y creación de sesión
// ============================================
describe('token opaco y createSession', () => {
  beforeEach(h.reset);

  it('generateSessionToken: 43 chars base64url SIN puntos (distinguible del JWT)', () => {
    const token = generateSessionToken();
    expect(token).toHaveLength(43);
    expect(token).not.toContain('.');
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(generateSessionToken()).not.toBe(token); // aleatorio
  });

  it('hashToken: SHA-256 hex de 64 chars, determinista', () => {
    expect(hashToken('abc')).toBe(hashToken('abc'));
    expect(hashToken('abc')).toHaveLength(64);
    expect(hashToken('abc')).toMatch(/^[0-9a-f]+$/);
    expect(hashToken('abd')).not.toBe(hashToken('abc'));
  });

  it('createSession persiste SOLO el hash (nunca el token) con TTL deslizante + absoluto', async () => {
    const before = Date.now();
    const created = await createSession({
      userId: 'u-create',
      kind: 'cookie',
      platform: 'web',
    });

    // El token viaja UNA vez al cliente; en BD solo su hash
    expect(h.sessions.has(created.token)).toBe(false);
    expect(h.sessions.get(created.id)).toBeDefined();
    expect(created.id).toBe(hashToken(created.token));

    const row = h.sessions.get(created.id);
    expect(row.userId).toBe('u-create');
    expect(row.kind).toBe('cookie');
    expect(row.platform).toBe('web');
    expect(row.revokedAt).toBeNull();
    expect(row.replacedById).toBeNull();
    // TTL deslizante ~7d y absoluto ~30d
    expect(row.expiresAt.getTime()).toBeGreaterThan(before + SESSION_TTL_SLIDING_MS - 5000);
    expect(row.absoluteExpiresAt.getTime()).toBeGreaterThan(before + 29 * 24 * 3600 * 1000);
    // Cada login abre familia NUEVA
    const other = await createSession({ userId: 'u-create', kind: 'native', platform: 'android' });
    expect(other.familyId).not.toBe(created.familyId);
  });
});

// ============================================
// 3. Validación (deslizante, absoluto, revocada)
// ============================================
describe('validateSession', () => {
  beforeEach(h.reset);

  it('token válido → userId', async () => {
    const { token } = await createSession({ userId: 'u-val', kind: 'cookie', platform: 'web' });
    expect(await validateSession(token)).toBe('u-val');
  });

  it('renueva el TTL deslizante (acotado por el absoluto)', async () => {
    const { token } = await createSession({ userId: 'u-slide', kind: 'cookie', platform: 'web' });
    const row = h.sessions.get(hashToken(token));
    // Envejecer el último uso más allá del umbral de renovación (60 s)
    row.lastUsedAt = new Date(Date.now() - 120_000);
    row.expiresAt = new Date(Date.now() + 60_000);

    expect(await validateSession(token)).toBe('u-slide');
    // Renovada a ~7 días (no renovaba en los 60 s previos)
    expect(row.expiresAt.getTime()).toBeGreaterThan(Date.now() + 6 * 24 * 3600 * 1000);
    expect(row.expiresAt.getTime()).toBeLessThanOrEqual(row.absoluteExpiresAt.getTime());
  });

  it('la renovación NUNCA supera el vencimiento absoluto', async () => {
    const { token } = await createSession({ userId: 'u-cap', kind: 'cookie', platform: 'web' });
    const row = h.sessions.get(hashToken(token));
    // Tope absoluto a 2 días: renovar no puede pasarse de ahí
    row.absoluteExpiresAt = new Date(Date.now() + 2 * 24 * 3600 * 1000);
    row.lastUsedAt = new Date(Date.now() - 120_000);
    row.expiresAt = new Date(Date.now() + 60_000);

    expect(await validateSession(token)).toBe('u-cap');
    expect(row.expiresAt.getTime()).toBe(row.absoluteExpiresAt.getTime());
  });

  it('expirada (deslizante) → null', async () => {
    const { token } = await createSession({ userId: 'u-exp', kind: 'cookie', platform: 'web' });
    h.sessions.get(hashToken(token)).expiresAt = new Date(Date.now() - 1000);
    expect(await validateSession(token)).toBeNull();
  });

  it('expirada (tope absoluto) → null', async () => {
    const { token } = await createSession({ userId: 'u-abs', kind: 'cookie', platform: 'web' });
    h.sessions.get(hashToken(token)).absoluteExpiresAt = new Date(Date.now() - 1000);
    expect(await validateSession(token)).toBeNull();
  });

  it('revocada → null', async () => {
    const { token } = await createSession({ userId: 'u-rev', kind: 'cookie', platform: 'web' });
    await revokeSession(token);
    expect(await validateSession(token)).toBeNull();
  });

  it('token JWT (con puntos) y basura → null sin tocar la BD de sesiones', async () => {
    expect(await validateSession('a.b.c')).toBeNull();
    expect(await validateSession('basura-sin-formato')).toBeNull();
    expect(h.sessions.size).toBe(0);
  });
});

// ============================================
// 4. Rotación y detección de replay (robo)
// ============================================
describe('rotateSession + replay', () => {
  beforeEach(h.reset);

  it('rota: token nuevo, fila antigua retirada, nueva valida', async () => {
    const { token: t1, familyId } = await createSession({
      userId: 'u-rot',
      kind: 'cookie',
      platform: 'web',
    });

    const rotated = await rotateSession(t1);
    expect(rotated).not.toBeNull();
    expect(rotated!.token).not.toBe(t1);
    expect(rotated!.familyId).toBe(familyId); // misma familia
    expect(rotated!.kind).toBe('cookie');

    // Fila ANTIGUA retirada; la nueva nace limpia
    const oldRow = h.sessions.get(hashToken(t1));
    expect(oldRow.replacedById).toBe(hashToken(rotated!.token));
    expect(oldRow.retiredAt).not.toBeNull();
    const newRow = h.sessions.get(hashToken(rotated!.token));
    expect(newRow.replacedById).toBeNull();
    expect(newRow.retiredAt).toBeNull();

    // El token nuevo valida (antes de cualquier replay)
    expect(await validateSession(rotated!.token)).toBe('u-rot');
  });

  it('REPLAY del token retirado → familia revocada COMPLETA', async () => {
    const { token: t1 } = await createSession({ userId: 'u-thief', kind: 'cookie', platform: 'web' });
    const rotated = await rotateSession(t1);
    expect(rotated).not.toBeNull();

    // El atacante re-presenta el token VIEJO (el legítimo ya rotó):
    // replay → revocación de la familia completa
    expect(await validateSession(t1)).toBeNull();

    // Ambas filas quedaron revocadas (cache aparte: el token nuevo
    // aún no se validó, así que la revocación es inmediata en BD)
    expect(h.sessions.get(hashToken(t1)).revokedAt).not.toBeNull();
    expect(h.sessions.get(hashToken(rotated!.token)).revokedAt).not.toBeNull();
    expect(await validateSession(rotated!.token)).toBeNull();
  });

  it('rotar un token ya rotado → null (segundo concurrente pierde)', async () => {
    const { token: t1 } = await createSession({ userId: 'u-dbl', kind: 'native', platform: 'android' });
    const first = await rotateSession(t1);
    expect(first).not.toBeNull();
    // El segundo intento con el MISMO token viejo ya no rota
    const second = await rotateSession(t1);
    expect(second).toBeNull();
  });
});

// ============================================
// 5. Revocación por fila / por usuario
// ============================================
describe('revokeSession / revokeAllForUser', () => {
  beforeEach(h.reset);

  it('revokeSession revoca solo la fila del token', async () => {
    const a = await createSession({ userId: 'u-multi', kind: 'cookie', platform: 'web' });
    const b = await createSession({ userId: 'u-multi', kind: 'native', platform: 'android' });
    expect(await revokeSession(a.token)).toBe(true);
    expect(await validateSession(a.token)).toBeNull();
    // La otra sesión del usuario SIGUE viva
    expect(await validateSession(b.token)).toBe('u-multi');
    // Revocar dos veces → false (ya estaba muerta)
    expect(await revokeSession(a.token)).toBe(false);
  });

  it('revokeAllForUser mata todas las sesiones del usuario', async () => {
    await createSession({ userId: 'u-all', kind: 'cookie', platform: 'web' });
    await createSession({ userId: 'u-all', kind: 'native', platform: 'android' });
    await createSession({ userId: 'u-otro', kind: 'cookie', platform: 'web' });
    const count = await revokeAllForUser('u-all');
    expect(count).toBe(2);
    let vivas = 0;
    for (const row of h.sessions.values()) {
      if (row.revokedAt === null) vivas++;
    }
    expect(vivas).toBe(1); // solo la de u-otro
  });
});

// ============================================
// 6-7. Cookie '__Host-' y verificación de Origin (CSRF)
// ============================================
describe('cookie de sesión y Origin', () => {
  it('buildSessionCookie: flags completos del prefijo __Host-', () => {
    const cookie = buildSessionCookie('tok123', new Date(Date.now() + 7 * 24 * 3600 * 1000));
    expect(cookie).toContain(`${SESSION_COOKIE_NAME}=tok123`);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Path=/');
    expect(cookie).not.toContain('Domain='); // __Host- lo prohíbe
    expect(cookie).toMatch(/Max-Age=[1-9]\d*/);
  });

  it('buildExpiredSessionCookie: Max-Age=0 para el logout', () => {
    const cookie = buildExpiredSessionCookie();
    expect(cookie).toContain('Max-Age=0');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
  });

  it('isAllowedWebOrigin: allowlist de producción + previews + sin Origin', () => {
    const withOrigin = (origin?: string) =>
      req('/api/x', { method: 'POST', headers: origin ? { origin } : {} });

    expect(isAllowedWebOrigin(withOrigin('https://gestiondepalomares.cu'))).toBe(true);
    expect(isAllowedWebOrigin(withOrigin('https://www.gestiondepalomares.cu'))).toBe(true);
    expect(isAllowedWebOrigin(withOrigin('https://deploy-preview-42.vercel.app'))).toBe(true);
    expect(isAllowedWebOrigin(withOrigin('http://localhost:3000'))).toBe(true);
    // Sin Origin (APK con Bearer, curl): fuera del modelo CSRF
    expect(isAllowedWebOrigin(withOrigin())).toBe(true);
    // Ajenos y lookalikes
    expect(isAllowedWebOrigin(withOrigin('https://evil.example.com'))).toBe(false);
    expect(isAllowedWebOrigin(withOrigin('https://gestiondepalomares.cu.evil.com'))).toBe(false);
    expect(isAllowedWebOrigin(withOrigin('https://evil.com'))).toBe(false);
  });
});

// ============================================
// 8. Códigos de enlace web → APK
// ============================================
describe('link-code + exchange (consumeLinkCode)', () => {
  beforeEach(h.reset);

  it('emisión: en BD solo hashes; canje OK → userId; un solo uso', async () => {
    const { code } = await createLinkCode({
      userId: 'u-link',
      sessionToken: null,
      nonce: 'nonce-del-shell-1234',
    });
    expect(code).not.toContain('nonce'); // código independiente del nonce
    // En BD: hashes, nunca en claro
    const row = h.linkCodes.get(hashToken(code));
    expect(row).toBeDefined();
    expect(row.codeHash).toBe(hashToken(code));
    expect(row.nonceHash).toBe(hashToken('nonce-del-shell-1234'));
    expect(row.consumedAt).toBeUndefined(); // aún no consumido

    // Canje correcto
    const ok = await consumeLinkCode(code, 'nonce-del-shell-1234');
    expect(ok.status).toBe('ok');
    if (ok.status !== 'ok') throw new Error('el canje debía ser ok');
    expect(ok.userId).toBe('u-link');

    // Segundo uso del MISMO código → 'consumed' (un solo uso)
    const again = await consumeLinkCode(code, 'nonce-del-shell-1234');
    expect(again.status).toBe('consumed');
  });

  it('nonce erróneo → el código se QUEMA (fail-closed) y no entrega userId', async () => {
    const { code } = await createLinkCode({
      userId: 'u-burn',
      sessionToken: null,
      nonce: 'nonce-bueno-5678',
    });
    const bad = await consumeLinkCode(code, 'nonce-malo-0000');
    expect(bad.status).toBe('nonce-mismatch');
    // (el tipo union garantiza que el 'ok' con userId es la única rama
    // que lo lleva — no hay fuga de userId en el rechazo)

    // Quemado: ni siquiera el nonce correcto lo revive
    const late = await consumeLinkCode(code, 'nonce-bueno-5678');
    expect(late.status).toBe('consumed');
  });

  it('código expirado (60 s) → expired; código desconocido → invalid-code', async () => {
    const { code } = await createLinkCode({
      userId: 'u-ttl',
      sessionToken: null,
      nonce: 'nonce-ttl-9999',
    });
    // Envejecer artificialmente la fila
    h.linkCodes.get(hashToken(code)).expiresAt = new Date(Date.now() - 1000);
    expect((await consumeLinkCode(code, 'nonce-ttl-9999')).status).toBe('expired');

    expect((await consumeLinkCode('codigo-que-no-existe', 'nonce-x-1111')).status).toBe(
      'invalid-code'
    );
  });
});

// ============================================
// 9. extractAuthContext (B6: SOLO sesión propia opaca)
// ============================================
describe('extractAuthContext (cookie → Bearer opaco — teardown B6)', () => {
  beforeEach(h.reset);

  it('cookie opaca → method cookie', async () => {
    const { token } = await createSession({ userId: 'u-ck', kind: 'cookie', platform: 'web' });
    const ctx = await extractAuthContext(reqWithCookie(token));
    expect(ctx).toEqual({ userId: 'u-ck', method: 'cookie' });
  });

  it('Bearer opaco → method bearer-opaque', async () => {
    const { token } = await createSession({ userId: 'u-bo', kind: 'native', platform: 'android' });
    const ctx = await extractAuthContext(reqWithBearer(token));
    expect(ctx).toEqual({ userId: 'u-bo', method: 'bearer-opaque' });
  });

  it('JWT legacy YA NO autentica (B6: solo se canjea en /api/auth/refresh)', async () => {
    h.users.set('u-jwt-legacy', { id: 'u-jwt-legacy', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-jwt-legacy', tv: 0 });
    const ctx = await extractAuthContext(reqWithBearer(jwt));
    expect(ctx).toBeNull();
  });

  it('prioridad: cookie presente y válida GANA sobre el Bearer', async () => {
    const { token } = await createSession({ userId: 'u-prio', kind: 'cookie', platform: 'web' });
    const ctx = await extractAuthContext(
      req('/api/test', {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          Authorization: 'Bearer otro-opaco-de-otra-sesion',
        },
      })
    );
    expect(ctx).toEqual({ userId: 'u-prio', method: 'cookie' });
  });

  it('cookie opaca INVÁLIDA + Bearer JWT legacy → null (dual-mode terminado)', async () => {
    h.users.set('u-fallback', { id: 'u-fallback', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-fallback', tv: 0 });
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
});

// ============================================
// 10. Endpoints
// ============================================
describe('GET /api/auth/session', () => {
  beforeEach(h.reset);

  it('sin autenticación → 401', async () => {
    const res = await sessionGET(req('/api/auth/session'));
    expect(res.status).toBe(401);
  });

  it('cookie opaca válida → 200 + sessionMode opaque + usuario', async () => {
    const { token } = await createSession({ userId: 'u-ep', kind: 'cookie', platform: 'web' });
    h.users.set('u-ep', {
      id: 'u-ep',
      telegramId: '111',
      username: 'Criador',
      loftName: null,
      location: null,
      loftPhoto: null,
      tipsCompleted: true,
    });
    const res = await sessionGET(reqWithCookie(token, '/api/auth/session'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(body.user.id).toBe('u-ep');
    expect(body.user.username).toBe('Criador');
  });
});

describe('POST /api/auth/refresh', () => {
  beforeEach(h.reset);

  it('sin autenticación → 401', async () => {
    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', body: '{}' })
    );
    expect(res.status).toBe(401);
  });

  it('JWT legacy → migración a sesión opaca (Set-Cookie, kind cookie)', async () => {
    h.users.set('u-mig', { id: 'u-mig', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-mig', tv: 0 });
    const res = await refreshPOST(
      req('/api/auth/refresh', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(res.headers.get('set-cookie')).toContain(SESSION_COOKIE_NAME);
    expect(res.headers.get('set-cookie')).toContain('HttpOnly');
    // La fila de sesión quedó creada (SOLO el hash en BD)
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.userId).toBe('u-mig');
    expect(row.kind).toBe('cookie');
    // El token de la cookie NO está en la BD en claro
    const cookieToken = res.headers.get('set-cookie')!.split('=')[1].split(';')[0];
    expect(h.sessions.has(cookieToken)).toBe(false);
    expect(row.id).toBe(hashToken(cookieToken));
  });

  it('JWT legacy con kind native → token opaco en el body (migración APK, B5)', async () => {
    h.users.set('u-apk', { id: 'u-apk', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-apk', tv: 0 });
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
    expect(body.token).not.toContain('.'); // opaco, no JWT
    expect(res.headers.get('set-cookie')).toBeNull();
    const row = h.sessions.get(hashToken(body.token));
    expect(row.kind).toBe('native');
    expect(row.platform).toBe('android');
  });

  it('cookie opaca → ROTACIÓN: Set-Cookie nueva y fila antigua retirada', async () => {
    const { token } = await createSession({ userId: 'u-rot-ep', kind: 'cookie', platform: 'web' });
    const res = await refreshPOST(
      req('/api/auth/refresh', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}`, origin: 'https://gestiondepalomares.cu' },
      })
    );
    expect(res.status).toBe(200);
    const setCookie = res.headers.get('set-cookie');
    expect(setCookie).toContain(SESSION_COOKIE_NAME);
    const newToken = setCookie!.split(`${SESSION_COOKIE_NAME}=`)[1].split(';')[0];
    expect(newToken).not.toBe(token);
    // La fila vieja quedó retirada; la nueva valida
    const oldRow = h.sessions.get(hashToken(token));
    expect(oldRow.replacedById).toBe(hashToken(newToken));
    expect(await validateSession(newToken)).toBe('u-rot-ep');
  });

  it('cookie con Origin AJENO → 401 (CSRF central de B2: extractAuthContext la rechaza)', async () => {
    const { token } = await createSession({ userId: 'u-csrf', kind: 'cookie', platform: 'web' });
    const res = await refreshPOST(
      req('/api/auth/refresh', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}`, origin: 'https://evil.example.com' },
      })
    );
    // B2: la verificación de Origin para cookie+mutante vive AHORA en
    // extractAuthContext (src/lib/auth.ts) — cubre TODAS las rutas de una
    // vez. La petición no llega a autenticar: 401 "no autorizada" (antes
    // el propio /refresh respondía 403 con su chequeo local).
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/logout', () => {
  beforeEach(h.reset);

  it('cookie opaca → revoca la fila + expira la cookie', async () => {
    const { token } = await createSession({ userId: 'u-out', kind: 'cookie', platform: 'web' });
    const res = await logoutPOST(
      req('/api/auth/logout', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}`, origin: 'https://gestiondepalomares.cu' },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.revoked).toBe(true);
    expect(res.headers.get('set-cookie')).toContain('Max-Age=0');
    // La fila quedó revocada
    expect(h.sessions.get(hashToken(token)).revokedAt).not.toBeNull();
  });

  it('JWT legacy → 401 (B6: ya no autentica — sin sesión propia que revocar)', async () => {
    h.users.set('u-out-legacy', { id: 'u-out-legacy', tokenVersion: 0 });
    const jwt = createJWT({ userId: 'u-out-legacy', tv: 0 });
    const res = await logoutPOST(
      req('/api/auth/logout', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` } })
    );
    expect(res.status).toBe(401);
    // Sin filas creadas ni tocadas
    expect(h.sessions.size).toBe(0);
  });
});

describe('POST /api/auth/telegram/exchange', () => {
  const BOT_TOKEN = 'token-del-bot-para-exchange';

  /** initData firmada como lo hace Telegram (misma técnica que telegram-initdata.test.ts). */
  function signedInitData(
    token: string,
    authDate: Date,
    user: { id: number; firstName?: string } | null = { id: 555001, firstName: 'Criador' }
  ): string {
    return sign(
      (user ? { user } : {}) as Parameters<typeof sign>[0],
      token,
      authDate,
      signData as Parameters<typeof sign>[3]
    );
  }

  beforeEach(() => {
    h.reset();
    vi.stubEnv('TELEGRAM_BOT_TOKEN', BOT_TOKEN);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('initData con firma inválida → 401 con reason (mensajes diferenciados)', async () => {
    const initData = signedInitData('token-de-otro-bot', new Date());
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData, intent: 'web' }),
      })
    );
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.reason).toBe('invalid-signature');
    // Sin sesión creada
    expect(h.sessions.size).toBe(0);
  });

  it('initData expirada (2 días, ventana de 24 h desde B6) → 401 con reason expired', async () => {
    const initData = signedInitData(BOT_TOKEN, new Date(Date.now() - 2 * 24 * 3600 * 1000));
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData, intent: 'web' }),
      })
    );
    expect(res.status).toBe(401);
    expect((await res.json()).reason).toBe('expired');
  });

  it('sin initData → 400', async () => {
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ intent: 'web' }),
      })
    );
    expect(res.status).toBe(400);
  });

  it('initData válida + intent web → Set-Cookie + usuario + sesión platform telegram', async () => {
    const initData = signedInitData(BOT_TOKEN, new Date());
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData, intent: 'web' }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(body.user.telegramId).toBe('555001');
    expect(body.user.username).toBe('Criador');
    expect(res.headers.get('set-cookie')).toContain(SESSION_COOKIE_NAME);

    // La sesión quedó creada con platform telegram, kind cookie
    expect(h.sessions.size).toBe(1);
    const row = [...h.sessions.values()][0];
    expect(row.platform).toBe('telegram');
    expect(row.kind).toBe('cookie');

    // El token de la cookie valida como sesión propia
    const cookieToken = res.headers.get('set-cookie')!.split(`${SESSION_COOKIE_NAME}=`)[1].split(';')[0];
    expect(await validateSession(cookieToken)).toBe(body.user.id);
  });

  it('initData válida + intent native → token opaco en el body (APK)', async () => {
    const initData = signedInitData(BOT_TOKEN, new Date(), { id: 555002, firstName: 'Otro' });
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData, intent: 'native' }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.token).toBeTruthy();
    expect(body.token).not.toContain('.');
    expect(res.headers.get('set-cookie')).toBeNull();
    const row = h.sessions.get(hashToken(body.token));
    expect(row.kind).toBe('native');
    expect(row.platform).toBe('telegram');
  });

  it('initData válida + intent inválido → 400', async () => {
    const initData = signedInitData(BOT_TOKEN, new Date());
    const res = await telegramExchangePOST(
      req('/api/auth/telegram/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ initData, intent: 'otra-cosa' }),
      })
    );
    expect(res.status).toBe(400);
  });
});

describe('POST /api/auth/link-code + POST /api/auth/exchange (integración)', () => {
  beforeEach(h.reset);

  it('flujo completo: sesión web → código → canje APK → token nativo', async () => {
    // 1. Sesión web del usuario (cookie)
    const { token } = await createSession({ userId: 'u-flow', kind: 'cookie', platform: 'web' });

    // 2. La web pide el código con el nonce del shell
    const nonce = 'nonce-generado-por-el-shell';
    const resCode = await linkCodePOST(
      req('/api/auth/link-code', {
        method: 'POST',
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          origin: 'https://gestiondepalomares.cu',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ nonce }),
      })
    );
    expect(resCode.status).toBe(200);
    const { code, expiresIn } = await resCode.json();
    expect(code).toBeTruthy();
    expect(expiresIn).toBe(60);

    // 3. El shell de la APK canjea code+nonce → token nativo
    const resEx = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce }),
      })
    );
    expect(resEx.status).toBe(200);
    const body = await resEx.json();
    expect(body.success).toBe(true);
    expect(body.sessionMode).toBe('opaque');
    expect(body.token).not.toContain('.');
    const nativeRow = h.sessions.get(hashToken(body.token));
    expect(nativeRow.kind).toBe('native');
    expect(nativeRow.platform).toBe('android');
    expect(nativeRow.userId).toBe('u-flow');

    // 4. Reuso del código → 401 reason consumed
    const resRe = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, nonce }),
      })
    );
    expect(resRe.status).toBe(401);
    expect((await resRe.json()).reason).toBe('consumed');
  });

  it('sin autenticación → 401; nonce inválido → 400', async () => {
    const noAuth = await linkCodePOST(
      req('/api/auth/link-code', { method: 'POST', body: JSON.stringify({ nonce: 'x'.repeat(16) }) })
    );
    expect(noAuth.status).toBe(401);

    const { token } = await createSession({ userId: 'u-nn', kind: 'cookie', platform: 'web' });
    const badNonce = await linkCodePOST(
      req('/api/auth/link-code', {
        method: 'POST',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ nonce: 'corto' }),
      })
    );
    expect(badNonce.status).toBe(400);
  });

  it('exchange con código desconocido → 401 reason invalid-code', async () => {
    const res = await exchangePOST(
      req('/api/auth/exchange', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: 'no-existe', nonce: 'nonce-cualquiera-99' }),
      })
    );
    expect(res.status).toBe(401);
    expect((await res.json()).reason).toBe('invalid-code');
  });
});

describe('POST /api/auth/revoke-tokens (doble defensa)', () => {
  beforeEach(h.reset);

  it('bump de tokenVersion + revoca TODAS las filas de Session del usuario', async () => {
    h.users.set('u-revoke', { id: 'u-revoke', tokenVersion: 0 });
    const { token } = await createSession({
      userId: 'u-revoke',
      kind: 'native',
      platform: 'android',
    });
    await createSession({ userId: 'u-revoke', kind: 'cookie', platform: 'web' });
    await createSession({ userId: 'u-inocente', kind: 'cookie', platform: 'web' });

    // B6: la revocación global autentica con la sesión propia (Bearer opaco)
    const res = await revokeTokensPOST(
      req('/api/auth/revoke-tokens', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.tokenVersion).toBe(1);
    expect(body.revokedSessions).toBe(2); // solo las de u-revoke

    // TODAS las filas de u-revoke quedaron revocadas
    const revoked = [...h.sessions.values()].filter((r) => r.revokedAt !== null);
    expect(revoked.length).toBe(2);
    expect(revoked.every((r) => r.userId === 'u-revoke')).toBe(true);

    // Y un JWT legacy del usuario (tv=0, pre-bump) YA NO autentica en
    // ninguna parte (B6: la cadena lo rechaza de raíz; ni siquiera puede
    // canjearse en refresh — su tv ya no coincide con la vigente).
    const jwt = createJWT({ userId: 'u-revoke', tv: 0 });
    expect(await extractAuthContext(reqWithBearer(jwt))).toBeNull();
  });
});
