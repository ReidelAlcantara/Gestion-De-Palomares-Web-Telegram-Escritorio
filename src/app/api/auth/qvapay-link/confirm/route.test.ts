// ============================================
// TESTS /api/auth/qvapay-link/confirm (F5)
// ============================================
// Verifica (plan §7-F5):
//   1. Sin JWT → 401 (solo sesiones legítimas canjean).
//   2. Code malformado → 400 con mensaje de formato.
//   3. Código válido → 200 success y la fila queda consumida por
//      el usuario correcto (canje atómico).
//   4. Código ya consumido → 400 con el MISMO mensaje genérico
//      (anti-enumeración: no distingue consumido/expirado/desconocido).
//   5. Código expirado → 400 genérico.
//   6. Código desconocido → 400 genérico idéntico.
//   7. Rate limit: 11º intento del mismo usuario → 429.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { createJWT, verifyJWT } from '@/lib/auth';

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
  qvaPayUuid: string | null;
  qvaPayUsername: string | null;
  tokenVersion: number | null;
}

const linkRows: MockLinkRow[] = [];
const users: MockUser[] = [];
let rowSeq = 0;

vi.mock('@/lib/db', () => ({
  db: {
    qvaPayLinkCode: {
      // Canje atómico simulado: solo la primera confirmación de una
      // fila disponible gana (igual que el UPDATE ... WHERE real)
      updateMany: vi.fn(
        async ({
          where,
          data,
        }: {
          where: { code: string; consumedAt: null; expiresAt: { gt: Date } };
          data: { consumedAt: Date; userId: string };
        }) => {
          const row = linkRows.find((r) => r.code === where.code);
          if (
            !row ||
            row.consumedAt !== null ||
            row.expiresAt.getTime() <= where.expiresAt.gt.getTime()
          ) {
            return { count: 0 };
          }
          row.consumedAt = data.consumedAt;
          row.userId = data.userId;
          return { count: 1 };
        }
      ),
    },
    user: {
      findUnique: vi.fn(async ({ where }: { where: Record<string, string> }) =>
        users.find((u) => (where.id ? u.id === where.id : u.qvaPayUuid === where.qvaPayUuid)) ||
        null
      ),
    },
  },
}));

import { POST } from './route';

const USER_ID = 'user-qp-1';

function confirmRequest(body: unknown, token?: string): NextRequest {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Forwarded-For': '10.2.0.1',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;
  return new NextRequest('https://palomagest.test/api/auth/qvapay-link/confirm', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
}

/** JWT de sesión válido para USER_ID (como el que emite F3). */
function sessionToken(userId: string = USER_ID, tv = 0): string {
  return createJWT({ userId, tv }, 30);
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
  users.push({
    id: USER_ID,
    username: 'Reidel QP',
    loftName: 'Palomar La Loma',
    loftPhoto: null,
    location: 'La Habana',
    tipsCompleted: true,
    telegramId: null,
    qvaPayUuid: 'qp-uuid-1',
    qvaPayUsername: 'reidel_qp',
    tokenVersion: 0,
  });
});

describe('POST /api/auth/qvapay-link/confirm — autenticación', () => {
  it('sin Authorization → 401', async () => {
    const res = await POST(confirmRequest({ code: 'AB3D7K' }));
    expect(res.status).toBe(401);
  });

  it('con token inválido → 401', async () => {
    const res = await POST(confirmRequest({ code: 'AB3D7K' }, 'no-es-un-jwt'));
    expect(res.status).toBe(401);
  });

  it('con token de usuario inexistente → 401', async () => {
    seedRow();
    const res = await POST(confirmRequest({ code: 'AB3D7K' }, sessionToken('user-fantasma')));
    expect(res.status).toBe(401);
  });
});

describe('POST /api/auth/qvapay-link/confirm — validación', () => {
  it('sin code → 400', async () => {
    const res = await POST(confirmRequest({}, sessionToken()));
    expect(res.status).toBe(400);
  });

  it('code de 5 chars → 400', async () => {
    const res = await POST(confirmRequest({ code: 'ABC12' }, sessionToken()));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toMatch(/6 letras/i);
  });

  it('normaliza minúsculas y guiones antes de canjear', async () => {
    seedRow();
    const res = await POST(confirmRequest({ code: ' ab-3d 7k ' }, sessionToken()));
    expect(res.status).toBe(200);
    expect(linkRows[0].userId).toBe(USER_ID);
  });
});

describe('POST /api/auth/qvapay-link/confirm — canje', () => {
  it('código válido → 200 success y fila consumida por el usuario', async () => {
    seedRow();
    const res = await POST(confirmRequest({ code: 'AB3D7K' }, sessionToken()));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.message).toBeTruthy();

    expect(linkRows[0].consumedAt).not.toBeNull();
    expect(linkRows[0].userId).toBe(USER_ID);
  });

  it('código ya consumido → 400 con el MISMO mensaje genérico', async () => {
    seedRow({ consumedAt: new Date(), userId: 'otro-user' });
    const res = await POST(confirmRequest({ code: 'AB3D7K' }, sessionToken()));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('Código inválido o expirado. Pide uno nuevo en la web.');
    // La fila no cambia de dueño
    expect(linkRows[0].userId).toBe('otro-user');
  });

  it('código expirado → 400 con el mismo mensaje genérico', async () => {
    seedRow({ expiresAt: new Date(Date.now() - 1000) });
    const res = await POST(confirmRequest({ code: 'AB3D7K' }, sessionToken()));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('Código inválido o expirado. Pide uno nuevo en la web.');
    expect(linkRows[0].consumedAt).toBeNull();
  });

  it('código desconocido → 400 con el mismo mensaje genérico', async () => {
    const res = await POST(confirmRequest({ code: 'ZZ9Z9Z' }, sessionToken()));
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toBe('Código inválido o expirado. Pide uno nuevo en la web.');
  });

  it('dos confirmaciones concurrentes: la primera gana, la segunda ve 400', async () => {
    // Ambas cuentas existen (el JWT se valida contra la BD)
    users.push(
      {
        id: 'user-a', username: 'A', loftName: null, loftPhoto: null, location: null,
        tipsCompleted: false, telegramId: null, qvaPayUuid: 'qp-a', qvaPayUsername: null, tokenVersion: 0,
      },
      {
        id: 'user-b', username: 'B', loftName: null, loftPhoto: null, location: null,
        tipsCompleted: false, telegramId: null, qvaPayUuid: 'qp-b', qvaPayUsername: null, tokenVersion: 0,
      }
    );
    seedRow();
    const tokenA = sessionToken('user-a');
    const tokenB = sessionToken('user-b');
    // El mock aplica el WHERE condicionado: la primera update gana
    const first = await POST(confirmRequest({ code: 'AB3D7K' }, tokenA));
    const second = await POST(confirmRequest({ code: 'AB3D7K' }, tokenB));
    expect(first.status).toBe(200);
    expect(second.status).toBe(400);
    expect(linkRows[0].userId).toBe('user-a');
  });
});

describe('POST /api/auth/qvapay-link/confirm — rate limit', () => {
  it('11º intento del mismo usuario en 10 min → 429', async () => {
    users.push({
      id: 'user-rl', username: 'RL', loftName: null, loftPhoto: null, location: null,
      tipsCompleted: false, telegramId: null, qvaPayUuid: 'qp-rl', qvaPayUsername: null, tokenVersion: 0,
    });
    seedRow({ code: 'RT6Y3N' });
    let last: Response | undefined;
    for (let i = 0; i < 11; i++) {
      last = await POST(confirmRequest({ code: 'RT6Y3N' }, sessionToken('user-rl')));
    }
    expect(last?.status).toBe(429);
  });
});

// Sanity: el JWT de sesión que usa el flujo es verificable y lleva tv
describe('token de sesión del flujo', () => {
  it('verifyJWT decodifica userId y tv', () => {
    const payload = verifyJWT(sessionToken(USER_ID, 7));
    expect(payload?.userId).toBe(USER_ID);
    expect(payload?.tv).toBe(7);
  });
});
