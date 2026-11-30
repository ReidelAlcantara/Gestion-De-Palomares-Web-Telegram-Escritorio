// ============================================
// TESTS DE AUTENTICACIÓN QVAPAY (/api/auth/qvapay — F3)
// ============================================
// Verifica (plan §7-F3):
//   1. Modo dormante: sin QVAPAY_APP_SECRET → 503 configured:false
//   2. Sin initData / create no boolean → 400
//   3. init_data con firma manipulada o app_uuid ajeno → 401
//   4. Identidad ya vinculada (sondeo) → sesión OPACA (B6: cookie
//      HttpOnly + token opaco en el body) sin crear nada
//   5. Sondeo sin cuenta → status 'unlinked' SIN crear (la UI decide)
//   6. create:true → crea la cuenta (telegramId null, username del
//      profile, tipsCompleted false) + token opaco verificable
//   7. El sondeo NO quema el nonce: create posterior con el MISMO
//      init_data funciona (registerNonce:false)
//   8. create:true con cuenta ya creada entre llamadas → login, sin
//      duplicar (race safety por unique constraint)
//   9. Rate limit: 11º intento desde la misma IP → 429
//
// La BD se mockea con tablas en memoria (patrón de google-auth.test.ts).
// Cada test usa una IP distinta para no contaminar el rate limit.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createHmac } from 'crypto';
import { __resetSeenNoncesForTests } from '@/lib/qvapay';
import { SESSION_COOKIE_NAME } from '@/lib/session';

const APP_SECRET = 'test-app-secret-qvapay-auth';
const APP_UUID = '11111111-2222-3333-4444-555555555555';

// ---------- BD en memoria ----------
interface MockUser {
  id: string;
  telegramId: string | null;
  qvaPayUuid: string | null;
  qvaPayUsername: string | null;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  isDarkMode: boolean;
  reducedMotion: boolean;
  tipsCompleted: boolean;
  tokenVersion: number | null;
}

const users: MockUser[] = [];
let userSeq = 0;
/** Simula un fallo de unique constraint en el próximo create (race). */
let failNextCreateOnce = false;

vi.mock('@/lib/db', () => ({
  db: {
    // B2 (plan fase 1): los emisores de sesión web crean la fila opaca
    // (createSession de src/lib/session.ts) — el mock solo materializa la fila.
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data })),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, string> }) => {
        if (where.qvaPayUuid) return users.find((u) => u.qvaPayUuid === where.qvaPayUuid) || null;
        if (where.id) return users.find((u) => u.id === where.id) || null;
        return null;
      }),
      update: vi.fn(async ({ where, data }: { where: { id: string }; data: object }) => {
        const user = users.find((u) => u.id === where.id);
        if (!user) throw new Error('not found');
        Object.assign(user, data);
        return user;
      }),
      create: vi.fn(async ({ data }: { data: object }) => {
        if (failNextCreateOnce) {
          failNextCreateOnce = false;
          // Simula P2002 unique violation de qvaPayUuid
          const err = new Error('Unique constraint failed on the fields: (`qvaPayUuid`)');
          (err as { code?: string }).code = 'P2002';
          throw err;
        }
        const u = {
          id: `user-${++userSeq}`,
          telegramId: null,
          qvaPayUuid: null,
          qvaPayUsername: null,
          username: '',
          loftName: null,
          loftPhoto: null,
          location: null,
          isDarkMode: false,
          reducedMotion: false,
          tipsCompleted: false,
          tokenVersion: 0,
          ...(data as object),
        } as MockUser;
        users.push(u);
        return u;
      }),
    },
  },
}));

import { POST as qvapayPOST } from '@/app/api/auth/qvapay/route';

function qvapayRequest(body: unknown, ip: string): NextRequest {
  return new NextRequest('https://palomagest.test/api/auth/qvapay', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': ip,
    },
    body: JSON.stringify(body),
  });
}

// ---------- Vectores firmados (misma rutina canónica de la doc) ----------

function buildSignedInitData(fields: Record<string, string>): string {
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'QvaPayMiniApp').update(APP_SECRET).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return params.toString();
}

const QP_UUID = 'qp-user-uuid-estable-0001';

function validInitData(overrides: Record<string, string> = {}): string {
  return buildSignedInitData({
    auth_date: String(Math.floor(Date.now() / 1000) - 30),
    nonce: `nonce-${Math.random().toString(36).slice(2)}`,
    app_uuid: APP_UUID,
    mini_app: 'palomagest',
    scopes: '["profile"]',
    user: JSON.stringify({
      uuid: QP_UUID,
      username: 'reidel_qp',
      name: 'Reidel',
      lastname: 'Alcantara',
      avatar: 'https://cdn.qvapay.com/a/usr1.png',
    }),
    ...overrides,
  });
}

beforeEach(() => {
  users.length = 0;
  userSeq = 0;
  failNextCreateOnce = false;
  process.env.QVAPAY_APP_SECRET = APP_SECRET;
  process.env.QVAPAY_APP_ID = APP_UUID;
  delete process.env.QVAPAY_APP_UUID;
  __resetSeenNoncesForTests();
});

// ============================================
// 1) MODO DORMANTE Y VALIDACIONES DE ENTRADA
// ============================================
describe('modo dormante y validación de entrada', () => {
  it('sin QVAPAY_APP_SECRET → 503 configured:false (no autentica a nadie)', async () => {
    const prev = process.env.QVAPAY_APP_SECRET;
    delete process.env.QVAPAY_APP_SECRET;
    try {
      const res = await qvapayPOST(qvapayRequest({ initData: 'x' }, '10.0.0.1'));
      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.configured).toBe(false);
    } finally {
      if (prev) process.env.QVAPAY_APP_SECRET = prev;
    }
  });

  it('sin initData → 400', async () => {
    const res = await qvapayPOST(qvapayRequest({}, '10.0.0.2'));
    expect(res.status).toBe(400);
  });

  it('create no boolean → 400', async () => {
    const res = await qvapayPOST(
      qvapayRequest({ initData: validInitData(), create: 'yes' }, '10.0.0.3')
    );
    expect(res.status).toBe(400);
  });
});

// ============================================
// 2) VERIFICACIÓN DEL INIT_DATA
// ============================================
describe('verificación del init_data', () => {
  it('firma manipulada → 401', async () => {
    const initData = validInitData();
    const tampered = initData.replace(
      /hash=([0-9a-f]+)$/,
      (_m, hex: string) => `hash=${hex.slice(0, -1)}${hex[hex.length - 1] === '0' ? '1' : '0'}`
    );
    const res = await qvapayPOST(qvapayRequest({ initData: tampered }, '10.0.1.1'));
    expect(res.status).toBe(401);
  });

  it('app_uuid de OTRA mini-app → 401 (anti-spoofing)', async () => {
    const initData = validInitData({ app_uuid: 'app-de-otro-desarrollador' });
    const res = await qvapayPOST(qvapayRequest({ initData }, '10.0.1.2'));
    expect(res.status).toBe(401);
  });

  it('auth_date caducado → 401', async () => {
    const hace25h = Math.floor(Date.now() / 1000) - 25 * 60 * 60;
    const initData = validInitData({ auth_date: String(hace25h) });
    const res = await qvapayPOST(qvapayRequest({ initData }, '10.0.1.3'));
    expect(res.status).toBe(401);
  });
});

// ============================================
// 3) SONDEO: identidad ya vinculada → sesión directa
// ============================================
describe('login con identidad ya vinculada', () => {
  it('sondeo → 200 con sesión opaca y usuario, sin crear cuentas nuevas', async () => {
    users.push({
      id: 'existing-1',
      telegramId: 'google-999',
      qvaPayUuid: QP_UUID,
      qvaPayUsername: 'handle_viejo',
      username: 'Reidel Alcantara',
      loftName: 'Mi Palomar',
      loftPhoto: null,
      location: 'La Habana',
      isDarkMode: false,
      reducedMotion: false,
      tipsCompleted: true,
      tokenVersion: 0,
    });

    const res = await qvapayPOST(qvapayRequest({ initData: validInitData() }, '10.0.2.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.isNewAccount).toBe(false);
    expect(data.user.id).toBe('existing-1');
    expect(data.user.telegramId).toBe('google-999');
    expect(users.length).toBe(1); // nada creado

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
  });

  it('refresca el @handle de QvaPay si cambió del lado de QvaPay', async () => {
    users.push({
      id: 'existing-2',
      telegramId: null,
      qvaPayUuid: QP_UUID,
      qvaPayUsername: 'handle_viejo',
      username: 'Reidel',
      loftName: null,
      loftPhoto: null,
      location: null,
      isDarkMode: false,
      reducedMotion: false,
      tipsCompleted: false,
      tokenVersion: 0,
    });

    const res = await qvapayPOST(qvapayRequest({ initData: validInitData() }, '10.0.2.2'));
    expect(res.status).toBe(200);
    expect(users[0].qvaPayUsername).toBe('reidel_qp'); // handle nuevo
  });
});

// ============================================
// 4) SONDEO: identidad nueva → 'unlinked' SIN crear
// ============================================
describe('sondeo de identidad nueva', () => {
  it('→ 200 status unlinked, sin crear cuenta y sin quemar el nonce', async () => {
    const initData = validInitData();

    const res = await qvapayPOST(qvapayRequest({ initData }, '10.0.3.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(false);
    expect(data.status).toBe('unlinked');
    expect(data.qvaPayUsername).toBe('reidel_qp');
    expect(users.length).toBe(0); // NADA creado en el sondeo

    // El nonce NO se quemó: la llamada definitiva con el MISMO
    // init_data debe pasar la verificación (registerNonce:false)
    const res2 = await qvapayPOST(
      qvapayRequest({ initData, create: true }, '10.0.3.1')
    );
    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    expect(data2.success).toBe(true);
  });
});

// ============================================
// 5) CREACIÓN (create:true)
// ============================================
describe('creación de cuenta', () => {
  it('crea la cuenta con los datos del profile y telegramId null', async () => {
    const initData = validInitData();
    const res = await qvapayPOST(qvapayRequest({ initData, create: true }, '10.0.4.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.isNewAccount).toBe(true);
    expect(data.user.username).toBe('Reidel Alcantara'); // name + lastname
    expect(data.user.telegramId).toBeNull(); // plan §6
    expect(data.user.qvaPayUsername).toBe('reidel_qp');

    // La cuenta quedó en "BD" con la identidad QvaPay
    expect(users.length).toBe(1);
    expect(users[0].qvaPayUuid).toBe(QP_UUID);
    expect(users[0].tipsCompleted).toBe(false); // como Telegram: verá tips

    // B6: token OPACO verificable (sin puntos — ya no hay JWT en el body)
    expect(typeof data.token).toBe('string');
    expect((data.token as string).includes('.')).toBe(false);
    expect(data.token).toHaveLength(43);
    expect(res.headers.get('set-cookie')).toContain(data.token as string);
  });

  it('create:true cuando la cuenta ya existe (carrera) → login sin duplicar', async () => {
    users.push({
      id: 'race-1',
      telegramId: null,
      qvaPayUuid: QP_UUID,
      qvaPayUsername: null,
      username: 'Reidel',
      loftName: null,
      loftPhoto: null,
      location: null,
      isDarkMode: false,
      reducedMotion: false,
      tipsCompleted: false,
      tokenVersion: 3,
    });

    const res = await qvapayPOST(qvapayRequest({ initData: validInitData(), create: true }, '10.0.4.2'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.isNewAccount).toBe(false);
    expect(data.user.id).toBe('race-1');
    expect(users.length).toBe(1); // sin duplicados
    // B6: sesión opaca (la revocación global vive en revoke-tokens: bump
    // de tokenVersion + revokeAllForUser — ya no viaja en el token)
    expect(typeof data.token).toBe('string');
    expect((data.token as string).includes('.')).toBe(false);
  });

  it('unique violation en create → re-lectura devuelve la cuenta ganadora', async () => {
    // La cuenta "aparece" entre el findUnique y el create (rara carrera
    // real): el catch de resolveQvaPayAccount debe re-leer y loguear.
    failNextCreateOnce = true;
    users.push({
      id: 'winner-1',
      telegramId: null,
      qvaPayUuid: QP_UUID,
      qvaPayUsername: null,
      username: 'Otra Request',
      loftName: null,
      loftPhoto: null,
      location: null,
      isDarkMode: false,
      reducedMotion: false,
      tipsCompleted: false,
      tokenVersion: 0,
    });

    const res = await qvapayPOST(qvapayRequest({ initData: validInitData(), create: true }, '10.0.4.3'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.user.id).toBe('winner-1');
    expect(users.length).toBe(1);
  });
});

// ============================================
// 6) RATE LIMIT
// ============================================
describe('rate limit', () => {
  it('11º intento desde la misma IP → 429', async () => {
    const ip = '10.0.5.1';
    for (let i = 0; i < 10; i++) {
      const res = await qvapayPOST(qvapayRequest({ initData: validInitData() }, ip));
      expect(res.status).toBe(200); // sondeos válidos (nonce distinto cada vez)
    }
    const res11 = await qvapayPOST(qvapayRequest({ initData: validInitData() }, ip));
    expect(res11.status).toBe(429);
    const data = await res11.json();
    expect(data.retryAfter).toBeGreaterThan(0);
  });
});
