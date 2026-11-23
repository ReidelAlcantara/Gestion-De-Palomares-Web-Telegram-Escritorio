// ============================================
// TESTS /api/auth/qvapay-link/status (F5)
// ============================================
// Verifica (plan §7-F5):
//   1. Sin code / code malformado → 400 status invalid.
//   2. Código vivo sin confirmar → pending + expiresAt.
//   3. Código caducado → expired.
//   4. Código confirmado → linked con token JWT verificable de 30 d
//      y el usuario correcto (el que canjeó, no otro).
//   5. La entrega es UNA sola vez: tras responder linked la fila se
//      borra → segunda consulta → invalid.
//   6. Código desconocido → invalid (sin distinguir de un ya
//      entregado: el polling no enumera).
//   7. Rate limit del polling: 241ª consulta desde la misma IP
//      en 10 min → 429.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { verifyJWT } from '@/lib/auth';

interface MockLinkRow {
  id: string;
  code: string;
  userId: string | null;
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
    qvaPayLinkCode: {
      findUnique: vi.fn(async ({ where }: { where: { code: string } }) =>
        linkRows.find((r) => r.code === where.code) || null
      ),
      // v4.3.1: la ruta entrega la sesión con un gate deleteMany
      // (atómico — decide carreras entre polls concurrentes). El mock
      // replica el contrato real: devuelve { count } y solo el
      // primero que borra la fila la elimina.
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
    ? `https://palomagest.test/api/auth/qvapay-link/status?code=${encodeURIComponent(code)}`
    : 'https://palomagest.test/api/auth/qvapay-link/status';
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

describe('GET /api/auth/qvapay-link/status — validación', () => {
  it('sin code → 400 invalid', async () => {
    const res = await GET(statusRequest(null, '10.1.0.1'));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.status).toBe('invalid');
  });

  it('code malformado (5 chars, minúscula con símbolos raros) → 400 invalid', async () => {
    const res1 = await GET(statusRequest('ABC12', '10.1.0.2'));
    expect(res1.status).toBe(400);
    const res2 = await GET(statusRequest('AB;DROP', '10.1.0.3'));
    expect(res2.status).toBe(400);
  });
});

describe('GET /api/auth/qvapay-link/status — estados', () => {
  it('código vivo sin confirmar → pending con expiresAt', async () => {
    seedRow();
    const res = await GET(statusRequest('AB3D7K', '10.1.1.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('pending');
    expect(new Date(data.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  it('acepta el código en minúsculas con espacios (normalización)', async () => {
    seedRow();
    const res = await GET(statusRequest(' ab3d 7k ', '10.1.1.2'));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('pending');
  });

  it('código caducado sin confirmar → expired', async () => {
    seedRow({ expiresAt: new Date(Date.now() - 1000) });
    const res = await GET(statusRequest('AB3D7K', '10.1.1.3'));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('expired');
  });

  it('código desconocido → invalid (no enumera)', async () => {
    const res = await GET(statusRequest('ZZ9Z9Z', '10.1.1.4'));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('invalid');
  });
});

describe('GET /api/auth/qvapay-link/status — entrega de la sesión', () => {
  it('confirmado → linked con JWT verificable del usuario correcto', async () => {
    users.push({
      id: 'user-1',
      username: 'Reidel QP',
      loftName: 'Palomar La Loma',
      loftPhoto: null,
      location: 'La Habana',
      tipsCompleted: true,
      telegramId: null,
      qvaPayUsername: 'reidel_qp',
      tokenVersion: 3,
    });
    seedRow({ userId: 'user-1', consumedAt: new Date() });

    const res = await GET(statusRequest('AB3D7K', '10.1.2.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('linked');
    expect(data.token).toBeTruthy();
    expect(data.user.id).toBe('user-1');
    expect(data.user.qvaPayUsername).toBe('reidel_qp');

    // El JWT es el mismo formato que Google/Telegram: {userId, tv}
    const payload = verifyJWT(data.token);
    expect(payload?.userId).toBe('user-1');
    expect(payload?.tv).toBe(3);
    // 30 días de vida
    expect((payload?.exp as number) - (payload?.iat as number)).toBe(30 * 24 * 60 * 60);
  });

  it('la entrega es UNA sola vez: la fila se borra tras responder', async () => {
    users.push({
      id: 'user-2',
      username: 'Otro',
      loftName: null,
      loftPhoto: null,
      location: null,
      tipsCompleted: false,
      telegramId: null,
      qvaPayUsername: null,
      tokenVersion: 0,
    });
    seedRow({ userId: 'user-2', consumedAt: new Date() });

    const first = await GET(statusRequest('AB3D7K', '10.1.2.2'));
    expect((await first.json()).status).toBe('linked');

    const second = await GET(statusRequest('AB3D7K', '10.1.2.2'));
    expect(second.status).toBe(200);
    expect((await second.json()).status).toBe('invalid');
    expect(linkRows).toHaveLength(0);
  });

  it('confirmado pero cuenta borrada → invalid y la fila muere', async () => {
    seedRow({ userId: 'user-fantasma', consumedAt: new Date() });
    const res = await GET(statusRequest('AB3D7K', '10.1.2.3'));
    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('invalid');
    expect(linkRows).toHaveLength(0);
  });
});

describe('GET /api/auth/qvapay-link/status — rate limit del polling', () => {
  it('241ª consulta desde la misma IP en 10 min → 429', async () => {
    const ip = '10.1.3.1';
    seedRow({ code: 'XY4W8M' });
    let last: Response | undefined;
    for (let i = 0; i < 241; i++) {
      last = await GET(statusRequest('XY4W8M', ip));
    }
    expect(last?.status).toBe(429);
  });
});
