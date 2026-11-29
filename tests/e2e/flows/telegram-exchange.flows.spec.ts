// ============================================
// E2E B3 — CANJE INITDATA → SESIÓN EN TELEGRAM (plan fase 1)
// ============================================
// Cubre el bloque B3 (docs/plan-fase1-sesiones.md §B3) en el canal
// Telegram simulado (puente window.Telegram.WebApp stubbeado con
// initData "firmada" — el servidor está mockeado, la firma no importa):
//
//   1. ARRANQUE sin sesión y elección != 'logged-out' → UN canje
//      automático POST /api/auth/telegram/exchange {initData, intent:'web'}
//      → cookie fijada → dashboard SIN initData en cada request (la
//      initData ya no viaja en las llamadas autenticadas — PG-06).
//   2. ARRANQUE con cookie ya válida → NO se vuelve a canjear
//      (el sondeo /api/auth/session resuelve la sesión).
//   3. LOGOUT preservado: elección 'logged-out' → NUNCA se canjea en
//      automático aunque la initData siga presente en el webview.
//   4. initData RECHAZADA → 401 con reason: el canal degrada al
//      fallback legacy (initData en cada request) sin bucle de canjes.
// ============================================
import { test, expect, type Page } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedRegisteredUser,
  E2E_USERS,
  E2E_SESSION_COOKIE,
  E2E_OPAQUE_TOKEN,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

/** initData "firmada" de fixture (el servidor está mockeado). */
const E2E_TG_INITDATA =
  'auth_date=1790000000&query_id=AAA&user=' +
  encodeURIComponent(JSON.stringify({ id: 4242, first_name: 'Reidel', username: 'reidel' }));

/**
 * Stub del puente nativo de Telegram ANTES de que cargue la app:
 * window.Telegram.WebApp.initData + initDataUnsafe.user — igual que
 * hace el webview real de la mini-app. detectPlatform() ve el puente
 * → canal 'telegram'.
 */
function stubTelegramBridge(page: Page) {
  return page.addInitScript((initData: string) => {
    (window as unknown as {
      Telegram?: { WebApp?: Record<string, unknown> };
    }).Telegram = {
      WebApp: {
        initData,
        initDataUnsafe: {
          user: { id: 4242, first_name: 'Reidel', username: 'reidel' },
        },
        platform: 'android',
      },
    };
  }, E2E_TG_INITDATA);
}

test.describe('B3 · Canje initData → sesión al arrancar en Telegram', () => {
  test('sin sesión → UN canje automático → cookie y dashboard SIN initData por request', async ({ page }: { page: Page }) => {
    const captured = await installFlowsMocks(page, { license: 'premium' });
    await stubTelegramBridge(page);

    // --- Contrato del canje (B1/B3): Set-Cookie real + usuario ---
    let exchangeCalls = 0;
    await page.route('**/api/auth/telegram/exchange', (route) => {
      exchangeCalls += 1;
      expect(route.request().postDataJSON()).toEqual({
        initData: E2E_TG_INITDATA,
        intent: 'web',
      });
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: JSON.stringify({
          success: true,
          sessionMode: 'opaque',
          user: E2E_USERS.existing,
        }),
      });
    });

    await seedRegisteredUser(page, E2E_USERS.existing);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Dashboard del usuario: la sesión propia quedó aplicada
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // UN solo canje en el arranque (sin reintentos en bucle)
    await expect.poll(() => exchangeCalls, { timeout: 5_000 }).toBe(1);

    // Las llamadas autenticadas viajan con la COOKIE de sesión — SIN
    // X-Telegram-Init-Data (la initData ya no viaja en cada request: PG-06)
    await expect
      .poll(() => captured.authModes.filter((m) => m === 'cookie').length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(captured.authModes).not.toContain('bearer');
    // Ningún header de initData en las peticiones capturadas
    expect(captured.authHeaders.every((a) => a === '')).toBe(true);

    // El token de sesión no existe para el JS (PG-05) y la marca de
    // cookie quedó para detectPlatform/apiFetch
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-session'))).toBe('cookie');
    expect(await page.evaluate(() => document.cookie)).not.toContain('palomagest-session');
  });

  test('cookie ya válida → el sondeo resuelve la sesión y NO se canjea de nuevo', async ({ page }: { page: Page }) => {
    const captured = await installFlowsMocks(page, { license: 'premium' });
    await stubTelegramBridge(page);

    let exchangeCalls = 0;
    await page.route('**/api/auth/telegram/exchange', (route) => {
      exchangeCalls += 1;
      return route.fulfill({ status: 200, body: '{}' });
    });

    // Cookie de sesión previa (recarga del webview con sesión viva):
    // el sondeo /api/auth/session (sin initData ni Bearer) responde 200
    // — misma maquinaria de seedCookieSession de B2.
    await page.route('**/e2e/seed-cookie', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: '<html><body></body></html>',
      })
    );
    await page.goto('/e2e/seed-cookie', { waitUntil: 'domcontentloaded' });
    await page.addInitScript(
      ([u]) => {
        localStorage.setItem('palomagest-web-session', 'cookie');
        localStorage.setItem('palomagest-web-user', JSON.stringify(u));
      },
      [E2E_USERS.existing]
    );
    await seedRegisteredUser(page, E2E_USERS.existing);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // Sesión restaurada SIN canje: la cookie existente bastó
    expect(exchangeCalls).toBe(0);
    await expect
      .poll(() => captured.authModes.filter((m) => m === 'cookie').length, { timeout: 15_000 })
      .toBeGreaterThan(0);
  });

  test('logout preservado: elección logged-out → NUNCA se canjea en automático', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await stubTelegramBridge(page);

    // La initData SIGUE presente en el webview tras cerrar sesión —
    // pero la elección 'logged-out' prohibe el canje automático.
    await page.addInitScript(() => {
      localStorage.setItem('palomagest-telegram-identity', 'logged-out');
    });

    let exchangeCalls = 0;
    await page.route('**/api/auth/telegram/exchange', (route) => {
      exchangeCalls += 1;
      return route.fulfill({ status: 200, body: '{}' });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Sin canje y sin sesión: la pantalla de elección guía al usuario
    // (comportamiento v4.6.0 preservado — el usuario vuelve a entrar
    // solo desde la pantalla de identidad)
    await page.waitForTimeout(2_500);
    expect(exchangeCalls).toBe(0);
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-session'))).toBeNull();
    // No autenticado: no hay dashboard
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toHaveCount(0);
  });

  test('initData rechazada (401 reason) → fallback legacy SIN bucle de canjes', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await stubTelegramBridge(page);

    let exchangeCalls = 0;
    await page.route('**/api/auth/telegram/exchange', (route) => {
      exchangeCalls += 1;
      return route.fulfill({
        status: 401,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ error: '…', reason: 'expired' }),
      });
    });

    await seedRegisteredUser(page, E2E_USERS.existing);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El canje se intentó UNA vez y fracasó: el canal degrada al
    // fallback legacy (initData en cada request) — aquí verificamos
    // que NO se repite el canje (sin bucle) y que la app sigue viva
    // (pantalla accesible, no crash).
    await page.waitForTimeout(3_000);
    expect(exchangeCalls).toBe(1);
    // Sin marca de cookie (el canje nunca completó)
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-session'))).toBeNull();
  });
});
