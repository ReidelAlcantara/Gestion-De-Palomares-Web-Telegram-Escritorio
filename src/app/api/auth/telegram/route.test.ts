// ============================================
// TESTS /api/auth/telegram (v4.8.1)
// ============================================
// Bug del dueño (27-11-2026): «dos cuentas y ambas ponen "Tu sesión
// de Telegram no es válida o expiró"». Causa raíz: en
// @telegram-apps/init-data-node 1.2.2 validate() retorna undefined
// cuando la firma es válida — el login leía data.user de ese retorno
// → 'no-user' → 401 para TODAS las cuentas (desde 6932dad, 14-nov;
// destapado por v4.6.0 al hacer de Telegram la única identidad de
// la mini-app). La ruta ahora valida vía lib/telegram-initdata
// (ventana de 24 h desde B6 + multi-token) y expone el motivo del rechazo.
//
//   1. initData válida de 23 h → 200 — el login FUNCIONA (regresión
//      del bug: una firma válida SIEMPRE resuelve al usuario).
//   2. initData de 25 h → 401 con reason 'expired' (B6: la initData
//      solo se usa en el canje/login; el webview vivo queda cubierto
//      por la sesión propia deslizante).
//   3. initData firmada por un token desconocido → 401 con reason
//      'invalid-signature'.
//   4. initData firmada por TELEGRAM_BOT_TOKEN_ALT configurado → 200
//      (mini-app movida de bot sin tocar código).
//   5. Sin initData en el body → 400.
//
// BD mockeada en memoria (patrón de telegram-link/start.test.ts).
// Cada test usa una IP distinta para no contaminar el rate limit
// en memoria del módulo.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';
import { sign, signData } from '@telegram-apps/init-data-node';

const users = new Map<string, { id: string; telegramId: string; username: string }>();

vi.mock('@/lib/db', () => ({
  db: {
    user: {
      upsert: vi.fn(async ({ where, create }: { where: { telegramId: string }; create: { id?: string } & Record<string, unknown> }) => {
        let user = users.get(where.telegramId);
        if (!user) {
          user = {
            id: `user-${where.telegramId}`,
            telegramId: where.telegramId,
            username: (create.username as string) ?? 'tester',
          };
          users.set(where.telegramId, user);
        }
        return user;
      }),
    },
  },
}));

import { POST } from './route';

const PRIMARY = 'token-principal-del-bot';
const ALT = 'token-del-bot-alternativo';
const UNKNOWN = 'token-de-otro-bot';

/** Firma una initData de prueba como lo hace Telegram (lib oficial). */
function signedInitData(
  token: string,
  authDate: Date,
  user: { id: number; firstName?: string } | null = { id: 987654, firstName: 'Criador' },
): string {
  // El tipo SignData exige `signature` (Ed25519) pero sign() lo omite
  // si no está — cast: Telegram no siempre lo incluye tampoco.
  return sign(
    (user ? { user } : {}) as Parameters<typeof sign>[0],
    token,
    authDate,
    signData as Parameters<typeof sign>[3],
  );
}

function loginRequest(ip: string, body: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/auth/telegram', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  vi.unstubAllEnvs();
  vi.stubEnv('TELEGRAM_BOT_TOKEN', PRIMARY);
  delete process.env.TELEGRAM_BOT_TOKEN_ALT;
});

afterEach(() => {
  vi.unstubAllEnvs();
  delete process.env.TELEGRAM_BOT_TOKEN_ALT;
});

describe('ventana de 24 h (B6: la initData solo importa en el canje/login)', () => {
  it('acepta la initData de 23 h (el webview vivo del día puede entrar)', async () => {
    const initData = signedInitData(PRIMARY, new Date(Date.now() - 23 * 60 * 60 * 1000));
    const res = await POST(loginRequest('10.0.0.1', { initData }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.user.telegramId).toBe('987654');
  });

  it('rechaza la initData de 25 h con reason expired (re-canje al reabrir del bot)', async () => {
    const initData = signedInitData(PRIMARY, new Date(Date.now() - 25 * 60 * 60 * 1000));
    const res = await POST(loginRequest('10.0.0.2', { initData }));
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.reason).toBe('expired');
  });
});

describe('motivo del rechazo en la respuesta (sanitizado)', () => {
  it('firma de un token desconocido → reason invalid-signature', async () => {
    const initData = signedInitData(UNKNOWN, new Date());
    const res = await POST(loginRequest('10.0.0.3', { initData }));
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.reason).toBe('invalid-signature');
    // El mensaje nunca expone tokens ni detalles internos
    expect(typeof data.error).toBe('string');
  });

  it('sin initData en el body → 400 (distinto del 401 de validación)', async () => {
    const res = await POST(loginRequest('10.0.0.4', {}));
    expect(res.status).toBe(400);
  });
});

describe('multi-token por la ruta (mini-app movida de bot)', () => {
  it('acepta la initData firmada por TELEGRAM_BOT_TOKEN_ALT', async () => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN_ALT', ALT);
    const initData = signedInitData(ALT, new Date());
    const res = await POST(loginRequest('10.0.0.5', { initData }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.user.telegramId).toBe('987654');
  });
});
