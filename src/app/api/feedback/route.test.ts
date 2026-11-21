// ============================================
// TESTS DE /api/feedback (Soporte y Sugerencias)
// ============================================
// Criterios de aceptación:
//  - 401 sin sesión
//  - 503 sin ADMIN_TELEGRAM_ID configurado
//  - 400: categoría inválida / mensaje corto (<10) / largo (>2000) /
//    body no-JSON
//  - 404: usuario de la sesión no existe en BD
//  - 429: 4º mensaje dentro de la ventana de rate limit (3/15 min)
//  - happy path: mensaje formateado enviado al chat del admin con
//    username escapado (lección T-1: un "_" rompía el Markdown y el
//    mensaje nunca llegaba) y canal de contacto del remitente
//  - 503 si el bot de Telegram falla (sin lanzar)
//  - header X-Palomagest-Platform se refleja (android/web fallback)
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';

// ── Mocks (vi.hoisted: se izan antes de los imports del módulo) ──
const dbMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
}));

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
}));

const notifyMock = vi.hoisted(() => ({
  sendTelegramMessage: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: dbMock }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));
vi.mock('@/lib/telegram-notify', () => ({
  sendTelegramMessage: notifyMock.sendTelegramMessage,
  // El real escapa [_*`[] — suficiente reimplantación para los asserts
  escapeTelegramMarkdown: (t: string) => t.replace(/[_*`[]/g, (c) => `\\${c}`),
}));

import { POST } from '@/app/api/feedback/route';

const ADMIN = '111222333';
const MSG = 'x'.repeat(30);

// Usuario distinto por test: el rate limit (Map en memoria del módulo
// rate-limit.ts) persiste entre tests del mismo archivo — sin esto,
// el test de 429 contamina a los demás (lección de qvapay-payment).
let userSeq = 0;
let CURRENT_USER: string;

function feedbackRequest(body?: unknown, platform?: string): NextRequest {
  return new NextRequest('https://palomagest.test/api/feedback', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(platform ? { 'X-Palomagest-Platform': platform } : {}),
    },
    body: JSON.stringify(body ?? { category: 'sugerencia', message: MSG }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  userSeq += 1;
  CURRENT_USER = `user-${userSeq}`;
  process.env.ADMIN_TELEGRAM_ID = ADMIN;
  authMock.extractUserId.mockResolvedValue(CURRENT_USER);
  notifyMock.sendTelegramMessage.mockResolvedValue(true);
});

describe('POST /api/feedback', () => {
  it('401 sin sesión', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(feedbackRequest());
    expect(res.status).toBe(401);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('503 si ADMIN_TELEGRAM_ID no está configurado', async () => {
    delete process.env.ADMIN_TELEGRAM_ID;
    const res = await POST(feedbackRequest());
    expect(res.status).toBe(503);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('400 con categoría inválida', async () => {
    const res = await POST(feedbackRequest({ category: 'spam', message: MSG }));
    expect(res.status).toBe(400);
  });

  it('400 con mensaje demasiado corto', async () => {
    const res = await POST(feedbackRequest({ category: 'bug', message: 'corto' }));
    expect(res.status).toBe(400);
  });

  it('400 con mensaje demasiado largo (>2000)', async () => {
    const res = await POST(feedbackRequest({ category: 'bug', message: 'x'.repeat(2001) }));
    expect(res.status).toBe(400);
  });

  it('404 si el usuario no existe en BD', async () => {
    dbMock.user.findUnique.mockResolvedValue(null);
    const res = await POST(feedbackRequest());
    expect(res.status).toBe(404);
    expect(notifyMock.sendTelegramMessage).not.toHaveBeenCalled();
  });

  it('happy path: envía al chat del admin con escape y contacto', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      username: 'Reidel_dev', // "_" → debe llegar escapado (lección T-1)
      loftName: 'Palomar La Loma',
      telegramId: '999888777',
      qvaPayUsername: null,
      emailAccount: null,
    });
    const res = await POST(feedbackRequest({ category: 'bug', message: 'El botón Guardar no responde' }));

    expect(res.status).toBe(200);
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(1);

    const [chatId, text] = notifyMock.sendTelegramMessage.mock.calls[0];
    expect(chatId).toBe(ADMIN);
    expect(text).toContain('🐞');
    expect(text).toContain('El botón Guardar no responde');
    // Username con "_" escapado para el parse_mode Markdown legacy
    expect(text).toContain('Reidel\\_dev');
    // Canal de contacto: tiene Telegram ID → es el prioritario
    expect(text).toContain('999888777');
    // Contexto de palomar
    expect(text).toContain('Palomar La Loma');
    // Versión de la app incluida
    expect(text).toMatch(/v\d+\.\d+\.\d+/);
  });

  it('contacto por email cuando no hay Telegram ni QvaPay', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      username: 'Maria',
      loftName: null,
      telegramId: null,
      qvaPayUsername: null,
      emailAccount: { email: 'maria@test.cu' },
    });
    await POST(feedbackRequest());
    const [, text] = notifyMock.sendTelegramMessage.mock.calls[0];
    expect(text).toContain('maria@test.cu');
  });

  it('refleja la plataforma del header (android)', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      username: 'Ana', loftName: null, telegramId: '1', qvaPayUsername: null, emailAccount: null,
    });
    await POST(feedbackRequest(undefined, 'android'));
    const [, text] = notifyMock.sendTelegramMessage.mock.calls[0];
    expect(text).toContain('android');
  });

  it('429 en el 4º mensaje dentro de la ventana (3/15 min)', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      username: 'Spammer', loftName: null, telegramId: '2', qvaPayUsername: null, emailAccount: null,
    });
    const results: NextResponse[] = [];
    for (let i = 0; i < 4; i++) {
      results.push(await POST(feedbackRequest()));
    }
    expect(results.map(r => r.status)).toEqual([200, 200, 200, 429]);
    // El 4º no llegó a disparar el bot
    expect(notifyMock.sendTelegramMessage).toHaveBeenCalledTimes(3);
    expect(results[3].headers.get('Retry-After')).toBeTruthy();
  });

  it('503 si el bot de Telegram falla (sin lanzar)', async () => {
    dbMock.user.findUnique.mockResolvedValue({
      username: 'Pedro', loftName: null, telegramId: '3', qvaPayUsername: null, emailAccount: null,
    });
    notifyMock.sendTelegramMessage.mockResolvedValue(false);
    const res = await POST(feedbackRequest());
    expect(res.status).toBe(503);
  });
});
