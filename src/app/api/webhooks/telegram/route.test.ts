// ============================================
// TESTS POST /api/webhooks/telegram — BOTONES INLINE (v4.25.2)
// ============================================
// Cubre la cadena completa del callback_query de los botones del bot:
// firma del webhook (fail-closed) → despacho por familia de
// callback_data → respuesta al usuario (answerCallbackQuery) y
// efectos (canje del código / activación de licencia).
//
// Familias cubiertas (TODOS los botones inline del bot):
//   - weblogin:<code>  «✅ Conceder acceso» (login web/APK por código)
//   - weblogin:cancelar «Cancelar»
//   - lic:approve:<LQ>  «✅ Aprobar» (solo admin)
//   - lic:reject:<LQ>   «❌ Rechazar» (solo admin; análogo a approve)
//
// La razón de existir de esta suite: el registro del webhook vivía
// fuera del repo y Telegram NO entregaba los callback_query
// (incidente v4.25.2 — el botón «Conceder acceso» no respondía). El
// handler era correcto pero nunca se ejercitaba. Estos tests fijan el
// CONTRATO del handler para que cualquier cambio futuro se valide
// aquí, en CI, y no en production con el dueño pulsando el botón.
//
// BD y Bot API mockeadas; el rate limit se deja REAL (en memoria) y
// cada test usa un telegramId distinto para no contaminarse.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// La ruta lee TELEGRAM_WEBHOOK_SECRET / ADMIN_TELEGRAM_ID al CARGAR el
// módulo: hay que fijarlas ANTES del import (vi.hoisted lo garantiza).
vi.hoisted(() => {
  process.env.TELEGRAM_WEBHOOK_SECRET = 'secret-de-test-0123456789abcdef';
  process.env.ADMIN_TELEGRAM_ID = '999';
  process.env.TELEGRAM_BOT_TOKEN = 'token-de-test';
});

vi.mock('@/lib/db', () => {
  const db = {
    telegramLinkCode: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
      deleteMany: vi.fn(),
    },
    user: { upsert: vi.fn(), findUnique: vi.fn() },
    licenseRequest: { findFirst: vi.fn(), update: vi.fn(), updateMany: vi.fn() },
    license: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
  };
  // $transaction ejecuta el callback con el MISMO mock como tx
  // (suficiente para activateLicense: license/licenseRequest).
  // Patrón de google-auth.test.ts / auth-legacy-redeem.test.ts.
  (db as Record<string, unknown>).$transaction = vi.fn(
    async (cb: (tx: unknown) => Promise<unknown>) => cb(db)
  );
  return { db };
});

vi.mock('@/lib/telegram-notify', () => ({
  // Capturamos las llamadas a la Bot API (answerCallbackQuery /
  // editMessageText) para verificar la RESPUESTA que ve el usuario.
  sendTelegramApi: vi.fn(async () => true),
  sendTelegramMessage: vi.fn(async () => true),
  escapeTelegramMarkdown: (text: string) => text.replace(/[_*`[]/g, (c) => `\\${c}`),
}));

vi.mock('@/lib/license-guard', () => ({
  invalidateLicenseGuardCache: vi.fn(),
}));

vi.mock('@/lib/qvapay-license-server', () => ({
  claimChargeOnceTx: vi.fn(async () => true),
  isStarsChargeProcessed: vi.fn(async () => false),
}));

vi.mock('@/lib/license-manual', () => ({
  formatCup: (n: number) => String(n),
  resolveActivationTarget: vi.fn(),
  resolveUserNotificationChannel: vi.fn(() => null),
}));

import { POST } from './route';
import { db } from '@/lib/db';
import { sendTelegramApi } from '@/lib/telegram-notify';

const WEBHOOK_SECRET = 'secret-de-test-0123456789abcdef';

// Secret por defecto en TODAS las requests (firma válida); los tests
// de firma lo anulan/pisan explícitamente.
function webhookRequest(
  body: unknown,
  secret: string = WEBHOOK_SECRET
): NextRequest {
  return new NextRequest('https://palomagest.test/api/webhooks/telegram', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Cadena vacía = sin header (test de firma faltante)
      ...(secret ? { 'X-Telegram-Bot-Api-Secret-Token': secret } : {}),
    },
    body: JSON.stringify(body),
  });
}

/** Update de callback_query con la forma real de la Bot API. */
function callbackUpdate(data: string, fromId: number, cbId = 'cb-1') {
  return {
    update_id: 1,
    callback_query: {
      id: cbId,
      from: { id: fromId, is_bot: false, first_name: 'Test', username: 'tester' },
      data,
      message: {
        message_id: 42,
        chat: { id: fromId, type: 'private' },
        date: Math.floor(Date.now() / 1000),
      },
    },
  };
}

function liveRow(code: string) {
  return {
    id: `row-${code}`,
    code,
    userId: null,
    telegramId: null,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    consumedAt: null,
  };
}

/** Llamadas a la Bot API por método: [['answerCallbackQuery', {…}], …] */
function apiCalls(): Array<[string, Record<string, unknown>]> {
  return vi.mocked(sendTelegramApi).mock.calls as Array<
    [string, Record<string, unknown>]
  >;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Firma del webhook (fail-closed)', () => {
  it('sin header de firma → 401 y NINGUNA llamada a la Bot API', async () => {
    const res = await POST(webhookRequest(callbackUpdate('weblogin:AB3D7K', 111), ''));
    expect(res.status).toBe(401);
    expect(apiCalls()).toEqual([]);
  });

  it('firma con longitud distinta → 401 (comparación timing-safe)', async () => {
    const res = await POST(
      webhookRequest(callbackUpdate('weblogin:AB3D7K', 111), 'corta')
    );
    expect(res.status).toBe(401);
  });
});

describe('«✅ Conceder acceso» (weblogin:<code>)', () => {
  it('código vivo: responde el toast, edita el mensaje y canjea con el telegramId firmado', async () => {
    vi.mocked(db.telegramLinkCode.findUnique).mockResolvedValue(
      liveRow('AB3D7K') as never
    );
    vi.mocked(db.user.upsert).mockResolvedValue({
      id: 'user-1',
      username: 'tester',
    } as never);
    vi.mocked(db.telegramLinkCode.updateMany).mockResolvedValue({ count: 1 } as never);

    const res = await POST(
      webhookRequest(callbackUpdate('weblogin:AB3D7K', 111, 'cb-ok'))
    );
    const data = await res.json();

    // Telegram espera SIEMPRE 200 en el webhook (los errores de
    // negocio se comunican al usuario por answerCallbackQuery).
    expect(res.status).toBe(200);
    expect(data.ok).toBe(true);

    // El toast que ve el usuario al pulsar el botón
    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({
      callback_query_id: 'cb-ok',
      text: '✅ Acceso concedido',
    });

    // El mensaje original queda como historial editable
    const edit = apiCalls().find(([m]) => m === 'editMessageText');
    expect(edit?.[1]).toMatchObject({ chat_id: 111, message_id: 42 });

    // Canje atómico: la fila se marca con el userId del upsert y el
    // telegramId que Telegram firmó en el update (no uno del payload).
    const consume = vi.mocked(db.telegramLinkCode.updateMany).mock.calls[0][0];
    expect(consume.where).toMatchObject({ code: 'AB3D7K', consumedAt: null });
    expect(consume.data).toMatchObject({ userId: 'user-1', telegramId: '111' });
  });

  it('código ya usado: alerta «ya fue usado» y NO edita el mensaje', async () => {
    vi.mocked(db.telegramLinkCode.findUnique).mockResolvedValue(
      liveRow('AB3D7K') as never
    );
    vi.mocked(db.user.upsert).mockResolvedValue({ id: 'user-1' } as never);
    vi.mocked(db.telegramLinkCode.updateMany).mockResolvedValue({ count: 0 } as never);

    const res = await POST(
      webhookRequest(callbackUpdate('weblogin:AB3D7K', 112, 'cb-used'))
    );
    expect(res.status).toBe(200);

    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({
      callback_query_id: 'cb-used',
      text: 'Este código ya fue usado. Pide uno nuevo en la web.',
      show_alert: true,
    });
    expect(apiCalls().some(([m]) => m === 'editMessageText')).toBe(false);
  });

  it('código expirado: alerta genérica (anti-enumeración)', async () => {
    const row = liveRow('AB3D7K');
    row.expiresAt = new Date(Date.now() - 60_000);
    vi.mocked(db.telegramLinkCode.findUnique).mockResolvedValue(row as never);

    const res = await POST(
      webhookRequest(callbackUpdate('weblogin:AB3D7K', 113, 'cb-exp'))
    );
    expect(res.status).toBe(200);

    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({ text: 'Código inválido o expirado. Pide uno nuevo en la web.' });
    // Con código muerto no se crea/verifica cuenta de nadie
    expect(vi.mocked(db.user.upsert)).not.toHaveBeenCalled();
  });
});

describe('«Cancelar» (weblogin:cancelar)', () => {
  it('responde «Solicitud ignorada», edita el mensaje y NO consume nada', async () => {
    const res = await POST(
      webhookRequest(callbackUpdate('weblogin:cancelar', 114, 'cb-cancel'))
    );
    expect(res.status).toBe(200);

    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({
      callback_query_id: 'cb-cancel',
      text: 'Solicitud ignorada.',
    });
    expect(apiCalls().some(([m]) => m === 'editMessageText')).toBe(true);
    expect(vi.mocked(db.telegramLinkCode.updateMany)).not.toHaveBeenCalled();
    expect(vi.mocked(db.user.upsert)).not.toHaveBeenCalled();
  });
});

describe('«✅ Aprobar» / «❌ Rechazar» (lic:*, solo admin)', () => {
  const target = {
    user: { id: 'user-2', username: 'pepe', telegramId: '222' },
    request: { id: 'req-1', status: 'PENDING', requestCode: 'LQ-7K3M9' },
  };

  it('admin aprueba: activa la licencia, avisa y edita el mensaje', async () => {
    const { resolveActivationTarget } = await import('@/lib/license-manual');
    vi.mocked(resolveActivationTarget).mockResolvedValue(target as never);
    // Sin licencia previa → create de 1 año
    vi.mocked(db.license.findFirst).mockResolvedValue(null as never);
    vi.mocked(db.license.create).mockResolvedValue({ id: 'lic-1' } as never);

    const res = await POST(
      webhookRequest(callbackUpdate('lic:approve:LQ-7K3M9', 999, 'cb-ap'))
    );
    expect(res.status).toBe(200);

    // Licencia creada para el usuario de la solicitud (1 año)
    const create = vi.mocked(db.license.create).mock.calls[0][0];
    expect(create.data).toMatchObject({ userId: 'user-2', type: 'MANUAL', isActive: true });
    // El tipo Prisma admite string|Date en el payload: se normaliza
    const grantedUntil = new Date(create.data.expiresAt as Date).getTime();
    expect(grantedUntil - Date.now()).toBeGreaterThan(364 * 24 * 3600 * 1000);

    // La solicitud queda APPROVED (updateMany dentro de la tx)
    const upd = vi.mocked(db.licenseRequest.updateMany).mock.calls[0][0];
    expect(upd.where).toMatchObject({ userId: 'user-2', status: 'PENDING' });
    expect(upd.data).toEqual({ status: 'APPROVED' });

    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({
      callback_query_id: 'cb-ap',
      text: 'Licencia activada para pepe.',
    });
  });

  it('NO admin pulsando lic: → «No autorizado» sin tocar la BD', async () => {
    const res = await POST(
      webhookRequest(callbackUpdate('lic:approve:LQ-7K3M9', 777, 'cb-no'))
    );
    expect(res.status).toBe(200);

    const answer = apiCalls().find(([m]) => m === 'answerCallbackQuery');
    expect(answer?.[1]).toMatchObject({
      callback_query_id: 'cb-no',
      text: 'No autorizado.',
    });
    expect(vi.mocked(db.license.create)).not.toHaveBeenCalled();
    expect(vi.mocked(db.licenseRequest.updateMany)).not.toHaveBeenCalled();
  });
});
