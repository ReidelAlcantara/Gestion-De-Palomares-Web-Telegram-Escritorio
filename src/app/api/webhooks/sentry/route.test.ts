// ============================================
// TESTS DEL WEBHOOK SENTRY → TELEGRAM (F8)
// ============================================
// Criterios de aceptación:
//  (1) firma HMAC correcta → mensaje enviado al chat del admin;
//      firma inválida/faltante → 401 sin llamar a Telegram;
//  (2) acciones informativas (created/resolved/unresolved) notifican;
//      assigned/archived/desconocidas → 2xx sin notificar;
//  (3) dedup: dos "created" del mismo issue en <10 min → solo el
//      primero notifica;
//  (4) payload sin issue/event → 2xx sin mensaje;
//  (5) el Markdown del mensaje escapa _ * ` [ (T-1a) — un título
//      con caracteres especiales no rompe el parseo de Telegram.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHmac } from 'crypto';

// ── Mock de telegram-notify: espía el envío sin red ──
const notifyMock = vi.hoisted(() => ({
  sendTelegramMessage: vi.fn().mockResolvedValue(true),
  escapeTelegramMarkdown: (text: string) => text.replace(/[_*`[]/g, (c) => `\\${c}`),
}));

vi.mock('@/lib/telegram-notify', () => notifyMock);

import { POST } from '@/app/api/webhooks/sentry/route';
import { buildSentryTelegramMessage } from '@/lib/sentry-webhook';

// ============================================
// Helpers
// ============================================

const WEBHOOK_SECRET = 'test-sentry-webhook-secret';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function sentryRequest(body: string, headers: Record<string, string>): NextRequest {
  return new NextRequest('https://palomagest.test/api/webhooks/sentry', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  });
}

function signedHeaders(body: string, secret = WEBHOOK_SECRET): Record<string, string> {
  const signature = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return {
    'Sentry-Hook-Resource': 'issue',
    'Sentry-Hook-Signature': signature,
    'Sentry-Hook-Timestamp': String(Math.floor(Date.now() / 1000)),
  };
}

function issuePayload(overrides: Record<string, unknown> = {}, issueId = '4512028621406208'): string {
  return JSON.stringify({
    action: 'created',
    actor: { type: 'application', id: 'sentry', name: 'Sentry' },
    installation: { uuid: 'a8e5d37a-696c-4c54-adb5-b3f28d64c7de' },
    data: {
      issue: {
        id: issueId,
        shortId: 'JAVASCRIPT-NEXTJS-1',
        title: 'TypeError: Cannot read properties of undefined (reading "paloma")',
        culprit: 'app/api/pigeons/route.ts in GET',
        permalink: 'https://sentry.io/organizations/ada-surl/issues/4512028621406208/',
        level: 'error',
        status: 'unresolved',
        substatus: 'new',
        count: '1',
        userCount: 1,
        firstSeen: new Date().toISOString(),
        lastSeen: new Date().toISOString(),
        project: { name: 'javascript-nextjs', slug: 'javascript-nextjs', platform: 'javascript' },
      },
    },
    ...overrides,
  });
}

function eventAlertPayload(issueId = '4512028621406208'): string {
  return JSON.stringify({
    action: 'triggered',
    actor: { type: 'application', id: 'sentry', name: 'Sentry' },
    data: {
      triggered_rule: 'Errores de producción',
      event: {
        event_id: 'e4874d664c3540c1a32eab185f12c5ab',
        issue_id: issueId,
        title: 'ReferenceError: paloma is not defined',
        culprit: '?(<anonymous>)',
        level: 'error',
        web_url: 'https://sentry.io/organizations/ada-surl/issues/1/events/e487/',
      },
    },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  notifyMock.sendTelegramMessage.mockResolvedValue(true);
  process.env.SENTRY_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.ADMIN_TELEGRAM_ID = '123456789';
});

// ============================================
// Autenticidad
// ============================================
describe('POST /api/webhooks/sentry — autenticidad', () => {
  it('responde 401 con firma inválida y NO envía a Telegram', async () => {
    const req = sentryRequest(issuePayload(), {
      'Sentry-Hook-Signature': 'f'.repeat(64),
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('responde 401 sin cabecera de firma (fail-closed)', async () => {
    const req = sentryRequest(issuePayload(), {});
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('responde 401 si SENTRY_WEBHOOK_SECRET no está configurado', async () => {
    delete process.env.SENTRY_WEBHOOK_SECRET;
    const body = issuePayload();
    const req = sentryRequest(body, signedHeaders(body));
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('rechaza firma válida pero generada con OTRO secret', async () => {
    const body = issuePayload();
    const req = sentryRequest(body, signedHeaders(body, 'otro-secret'));
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('la firma se calcula sobre el cuerpo CRUDO (espacios incluidos)', async () => {
    // JSON con indentación: si la ruta re-serializara el body antes
    // de validar, el HMAC no coincidiría
    const body = JSON.stringify(JSON.parse(issuePayload()), null, 2);
    const req = sentryRequest(body, signedHeaders(body));
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);
  });
});

// ============================================
// Envío y formato
// ============================================
describe('POST /api/webhooks/sentry — notificación', () => {
  it('issue created envía mensaje al admin con título, lugar y enlace', async () => {
    const body = issuePayload({}, 'issue-notif-1');
    const res = await POST(sentryRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);
    const [chatId, message] = notifyMock.sendTelegramMessage.mock.calls[0];
    expect(chatId).toBe('123456789');
    expect(message).toContain('NUEVO ERROR');
    expect(message).toContain('TypeError: Cannot read');
    expect(message).toContain('pigeons/route.ts');
    expect(message).toContain('https://sentry.io/organizations/ada-surl/issues/');
  });

  it('event_alert (triggered) notifica con la regla y el evento', async () => {
    const body = eventAlertPayload('issue-alert-1');
    const res = await POST(sentryRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);
    const message = notifyMock.sendTelegramMessage.mock.calls[0][1];
    expect(message).toContain('ReferenceError: paloma is not defined');
    expect(message).toContain('Errores de producción');
  });

  it('responde 2xx aunque Telegram falle (sin bucle de reintentos)', async () => {
    notifyMock.sendTelegramMessage.mockResolvedValue(false);
    const body = issuePayload({}, 'issue-tg-fail-1');
    const res = await POST(sentryRequest(body, signedHeaders(body)));
    expect(res.status).toBe(200);
  });

  it('payload sin issue ni event → 2xx sin mensaje', async () => {
    const body = JSON.stringify({ action: 'created', data: {} });
    const req = sentryRequest(body, signedHeaders(body));
    const res = await POST(req);
    expect(res.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });
});

// ============================================
// Filtrado por acción
// ============================================
describe('POST /api/webhooks/sentry — filtrado de acciones', () => {
  it('resolved y unresolved también notifican', async () => {
    let seq = 0;
    for (const action of ['resolved', 'unresolved']) {
      notifyMock.sendTelegramMessage.mockClear();
      const body = issuePayload({ action }, `issue-status-${seq++}`);
      const res = await POST(sentryRequest(body, signedHeaders(body)));
      expect(res.status).toBe(200);
      expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);
    }
  });

  it('assigned y archived NO notifican (2xx silencioso)', async () => {
    for (const action of ['assigned', 'archived']) {
      notifyMock.sendTelegramMessage.mockClear();
      const body = issuePayload({ action });
      const res = await POST(sentryRequest(body, signedHeaders(body)));
      expect(res.status).toBe(200);
      expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
    }
  });
});

// ============================================
// Deduplicación anti-spam
// ============================================
describe('POST /api/webhooks/sentry — dedup por issue', () => {
  it('dos created del MISMO issue en <10 min → solo el primero notifica', async () => {
    const body = issuePayload({}, 'issue-dedup-1');

    const res1 = await POST(sentryRequest(body, signedHeaders(body)));
    expect(res1.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);

    const res2 = await POST(sentryRequest(body, signedHeaders(body)));
    expect(res2.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1); // sin doble
  });

  it('issues DISTINTOS notifican cada uno', async () => {
    const body1 = issuePayload({}, 'issue-distinto-1');
    const body2 = issuePayload(
      {
        data: {
          issue: {
            id: 'issue-distinto-2',
            shortId: 'APP-2',
            title: 'Error 2',
            permalink: 'https://sentry.io/issues/999/',
            level: 'fatal',
          },
        },
      },
      'issue-distinto-2'
    );

    await POST(sentryRequest(body1, signedHeaders(body1)));
    await POST(sentryRequest(body2, signedHeaders(body2)));
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(2);
  });
});

// ============================================
// Formato del mensaje (lib pura)
// ============================================
describe('buildSentryTelegramMessage', () => {
  it('escapa los caracteres especiales del Markdown legacy en el título', () => {
    const msg = buildSentryTelegramMessage(
      {
        action: 'created',
        data: {
          issue: {
            id: '1',
            title: 'Error en `listar_palomas` del modulo [Core]',
            culprit: 'a_b(c)',
            permalink: 'https://sentry.io/issues/1/',
            level: 'error',
          },
        },
      },
      'PalomaGest'
    );
    // Título y culprit llegan escapados: Telegram no responde 400
    expect(msg).toContain('\\`listar\\_palomas\\`');
    expect(msg).toContain('\\[Core]');
    expect(msg).toContain('a\\_b(c)');
  });

  it('incluye eventos y usuarios afectados cuando vienen', () => {
    const msg = buildSentryTelegramMessage(
      {
        action: 'created',
        data: {
          issue: {
            id: '1',
            title: 'X',
            count: '42',
            userCount: 7,
            permalink: 'https://sentry.io/issues/1/',
          },
        },
      },
      'PalomaGest'
    );
    expect(msg).toContain('Eventos: 42 · 7 usuarios');
  });

  it('nivel fatal usa 💀 y error usa ❌', () => {
    const base = { id: '1', title: 'X', permalink: 'https://sentry.io/issues/1/' };
    expect(
      buildSentryTelegramMessage({ action: 'created', data: { issue: { ...base, level: 'fatal' } } }, 'A')
    ).toContain('💀');
    expect(
      buildSentryTelegramMessage({ action: 'created', data: { issue: { ...base, level: 'error' } } }, 'A')
    ).toContain('❌');
  });

  it('devuelve string vacío sin issue ni event', () => {
    expect(buildSentryTelegramMessage({ action: 'created', data: {} }, 'A')).toBe('');
    expect(buildSentryTelegramMessage({}, 'A')).toBe('');
  });
});
