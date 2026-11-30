// ============================================
// TESTS /api/auth/telegram-link/status (v4.6.0)
// ============================================
// Verifica:
//   1. Sin code / code malformado → 400 status invalid.
//   2. Código vivo sin confirmar → pending + expiresAt.
//   3. Código caducado → expired.
//   4. Código confirmado → linked con sesión OPACA (B6: cookie
//      HttpOnly + token opaco en el body — ya no JWT) y el usuario
//      correcto (el que confirmó en el bot, no otro).
//   5. La entrega es UNA sola vez: tras responder linked la fila se
//      borra → segunda consulta → invalid.
//   6. Código desconocido → invalid (sin distinguir de un ya
//      entregado: el polling no enumera).
//   7. Rate limit del polling: 241ª consulta desde la misma IP
//      en 10 min → 429.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/session';

interface MockLinkRow {
  id: string;
  code: string;
  userId: string | null;
  telegramId: string | null;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

interface MockUser {
  id: string;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  tipsCompleted: boolean;
  telegramId: string | null;
  qvaPayUsername: string | null;
  tokenVersion: number | null;
}

const linkRows: MockLinkRow[] = [];
const users: MockUser[] = [];
let rowSeq = 0;

vi.mock('@/lib/db', () => ({
  db: {
    // B2 (plan fase 1): los emisores de sesión web crean la fila opaca
    // (createSession de src/lib/session.ts) — el mock solo materializa la fila.
    session: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({ ...data })),
    },
    telegramLinkCode: {
      findUnique: vi.fn(async ({ where }: { where: { code: string } }) =>
        linkRows.find((r) => r.code === where.code) || null
      ),
      // La ruta entrega la sesión con un gate deleteMany (atómico —
      // decide carreras entre polls concurrentes). El mock replica el
      // contrato real: devuelve { count } y solo el primero que borra
      // la fila la elimina.
      deleteMany: vi.fn(async ({ where }: { where: { code: string } }) => {
        const idx = linkRows.findIndex((r) => r.code === where.code);
        if (idx >= 0) {
          linkRows.splice(idx, 1);
          return { count: 1 };
        }
        return { count: 0 };
      }),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: { id: string } }) =>
        users.find((u) => u.id === where.id) || null
      ),
    },
  },
}));

import { GET } from './route';

function statusRequest(code: string | null, ip: string): NextRequest {
  const url = code
    ? `https://palomagest.test/api/auth/telegram-link/status?code=${encodeURIComponent(code)}`
    : 'https://palomagest.test/api/auth/telegram-link/status';
  return new NextRequest(url, {
    method: 'GET',
    headers: { 'X-Forwarded-For': ip },
  });
}

function seedRow(overrides: Partial<MockLinkRow> = {}): MockLinkRow {
  const row: MockLinkRow = {
    id: `row-${++rowSeq}`,
    code: 'AB3D7K',
    userId: null,
    telegramId: null,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    consumedAt: null,
    ...overrides,
  };
  linkRows.push(row);
  return row;
}

beforeEach(() => {
  linkRows.length = 0;
  users.length = 0;
  rowSeq = 0;
});

describe('GET /api/auth/telegram-link/status — validación', () => {
  it('sin code → 400 invalid', async () => {
    const res = await GET(statusRequest(null, '10.1.0.1'));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.status).toBe('invalid');
  });

  it('code malformado (5 chars, símbolos raros) → 400 invalid', async () => {
    const res1 = await GET(statusRequest('ABC12', '10.1.0.2'));
    expect(res1.status).toBe(400);
    const res2 = await GET(statusRequest('AB;DROP', '10.1.0.3'));
    expect(res2.status).toBe(400);
  });
});

describe('GET /api/auth/telegram-link/status — estados', () => {
  it('código vivo sin confirmar → pending con expiresAt', async () => {
    seedRow();
    const res = await GET(statusRequest('AB3D7K', '10.1.1.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('pending');
    expect(new Date(data.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('código caducado → expired (aunque no esté consumido)', async () => {
    seedRow({ expiresAt: new Date(Date.now() - 1000) });
    const res = await GET(statusRequest('AB3D7K', '10.1.1.2'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('expired');
  });

  it('código desconocido → invalid (el polling no enumera)', async () => {
    const res = await GET(statusRequest('ZZ9Z9Z', '10.1.1.3'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('invalid');
  });
});

describe('GET /api/auth/telegram-link/status — entrega de sesión', () => {
  it('código confirmado → linked con sesión OPACA del usuario correcto (B6)', async () => {
    const row = seedRow({ userId: 'user-1', telegramId: '777', consumedAt: new Date() });
    users.push({
      id: 'user-1',
      username: 'Reidel',
      loftName: 'Palomar E2E',
      loftPhoto: null,
      location: 'La Habana',
      tipsCompleted: true,
      telegramId: '777',
      qvaPayUsername: null,
      tokenVersion: 2,
    });

    const res = await GET(statusRequest(row.code, '10.1.2.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('linked');
    expect(data.user.id).toBe('user-1');
    expect(data.user.telegramId).toBe('777');
    expect(data.user.username).toBe('Reidel');

    // B6 (teardown): el body lleva el TOKEN OPACO de la sesión propia
    // (43 chars base64url, SIN puntos) — ya NO un JWT. La cookie HttpOnly
    // lleva el MISMO token (una sesión, dos transportes).
    expect(typeof data.token).toBe('string');
    expect((data.token as string).includes('.')).toBe(false);
    expect(data.token).toHaveLength(43);
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain(data.token as string);
  });

  it('la entrega es UNA sola vez: la fila se borra al responder linked', async () => {
    const row = seedRow({ userId: 'user-1', consumedAt: new Date() });
    users.push({
      id: 'user-1',
      username: 'Reidel',
      loftName: null,
      loftPhoto: null,
      location: null,
      tipsCompleted: false,
      telegramId: '777',
      qvaPayUsername: null,
      tokenVersion: 0,
    });

    const first = await GET(statusRequest(row.code, '10.1.2.2'));
    expect((await first.json()).status).toBe('linked');

    // Segunda consulta: la fila ya no existe → invalid (sin segundo JWT)
    const second = await GET(statusRequest(row.code, '10.1.2.2'));
    expect(second.status).toBe(200);
    expect((await second.json()).status).toBe('invalid');
  });

  it('usuario borrado tras confirmar → invalid (el código muere)', async () => {
    seedRow({ userId: 'user-fantasma', consumedAt: new Date() });
    // Sin usuario en el array: la cuenta fue borrada
    const res = await GET(statusRequest('AB3D7K', '10.1.2.3'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('invalid');
  });
});

describe('GET /api/auth/telegram-link/status — rate limit del polling', () => {
  it('241ª consulta desde la misma IP en 10 min → 429', async () => {
    seedRow();
    const ip = '10.1.3.1';
    let saw429 = false;
    for (let i = 0; i < 241; i++) {
      const res = await GET(statusRequest('AB3D7K', ip));
      if (res.status === 429) {
        saw429 = true;
        break;
      }
    }
    expect(saw429).toBe(true);
  });
});
