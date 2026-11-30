// ============================================
// E2E B2 — SESIÓN POR COOKIE HTTPONLY EN WEB/QVAPAY (plan fase 1)
// ============================================
// Cubre el comportamiento nuevo del bloque B2 (docs/plan-fase1-sesiones.md
// §B2) que no existe en los specs de login existentes:
//
//   1. RECARGA con cookie '__Host-' válida: dashboard sin pasar por el
//      login, y las llamadas autenticadas viajan SOLO con la cookie
//      (sin header Authorization — el token no existe para el JS).
//   2. 401 en modo cookie → UN refresh (/api/auth/refresh rota la
//      cookie) → reintento automático de la petición original.
//   3. LOGIN QVAPAY en la mini-app (puente window.QvaPay stubbeado):
//      la tarjeta → POST /api/auth/qvapay con Set-Cookie → sesión en
//      modo cookie (el token opaco del body NO se persiste — PG-05).
//   4. B6 (smoke del plan): POST /api/auth/refresh SIN sesión → 401
//      contra el servidor local REAL (el mock no puede probar el 401
//      del contrato de sesión).
//
// Las aserciones de flags de la cookie (no legible por document.cookie)
// son el criterio de salida del plan para este bloque.
// ============================================
import { test, expect, type Page } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedCookieSession,
  seedRegisteredUser,
  E2E_OPAQUE_TOKEN,
  E2E_USERS,
  E2E_SESSION_COOKIE,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

/** Stub del puente de QvaPay ANTES de que cargue la app (detectPlatform
 *  cuenta window.QvaPay para el canal 'qvapay'). Superficie mínima que
 *  usan QvaPayProvider y QvaPayLoginCard (todo con opcional). */
function stubQvaPayBridge(page: Page) {
  return page.addInitScript(() => {
    (window as unknown as Record<string, unknown>).QvaPay = {
      version: '1.0',
      launchParams: { slug: 'palomagest', language: 'es' },
      theme: null,
      ready: () => Promise.resolve(null),
      close: () => Promise.resolve(null),
      on: () => {},
      off: () => {},
      auth: {
        requestLogin: () => Promise.resolve({ init_data: 'e2e-init-data-firmado' }),
      },
    };
  });
}

test.describe('B2 · Sesión por cookie HttpOnly — recarga y transporte', () => {
  test('cookie válida → dashboard sin login, llamadas SIN Authorization', async ({ page }: { page: Page }) => {
    const captured = await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    // Cookie real del navegador (HttpOnly, como en producción) + marca
    // no sensible para detectPlatform. SIN token en localStorage.
    await seedCookieSession(page, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Dashboard directo, sin pantalla de acceso
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Acceso Seguro')).toHaveCount(0);

    // Las llamadas autenticadas (sync, perfil…) viajan SOLO con cookie
    await expect
      .poll(() => captured.authModes.filter((m) => m === 'cookie').length, { timeout: 15_000 })
      .toBeGreaterThan(0);
    expect(captured.authModes).not.toContain('bearer');

    // El token de sesión no existe para el JS (PG-05)
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
    // Y la cookie HttpOnly no es legible desde document.cookie
    expect(await page.evaluate(() => document.cookie)).not.toContain('palomagest-session');
  });

  test('401 en modo cookie → refresh rota la cookie → reintento automático', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedCookieSession(page, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);

    // El primer GET de stats llega con la cookie "caducada" (401); tras
    // el refresh (cookie rotada) el reintento pasa (200).
    let statsCalls = 0;
    await page.route('**/api/dashboard/stats', (route) => {
      statsCalls += 1;
      return route.fulfill({
        status: statsCalls === 1 ? 401 : 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify(
          statsCalls === 1
            ? { error: 'Sesión expirada o revocada' }
            : { totalPigeons: 3, totalBreedings: 0, totalCaptures: 1, totalTransactions: 0 }
        ),
      });
    });

    let refreshCalls = 0;
    await page.route('**/api/auth/refresh', (route) => {
      refreshCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=rotada-${refreshCalls}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: JSON.stringify({ success: true, sessionMode: 'opaque' }),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El dashboard renderiza con los datos del REINTENTO (la sesión se
    // recuperó sola: rotación de cookie + reenvío de la petición)
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    // La petición original (401) fue reintentada y pasó (200). El
    // dashboard puede pedir stats más veces (remount/refetch): lo
    // esencial es que hubo reintento tras el refresh y UN solo refresh.
    expect(statsCalls).toBeGreaterThanOrEqual(2);
    expect(refreshCalls).toBe(1); // UN solo refresh, sin bucle

    // Sin logout accidental: la sesión sigue viva
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-session'))).toBe('cookie');
  });

  test('B6 (smoke del plan): POST /api/auth/refresh SIN sesión → 401 del servidor real', async ({ request }: { request: import('@playwright/test').APIRequestContext }) => {
    // Contra el servidor local REAL (sin mocks): una petición sin cookie
    // ni Bearer no puede rotar ni canjear nada (criterio del plan B6).
    const res = await request.post('/api/auth/refresh', { data: {} });
    expect(res.status()).toBe(401);
  });
});

test.describe('B2 · Login QvaPay en la mini-app — cookie HttpOnly', () => {
  test('tarjeta QvaPay → POST /api/auth/qvapay con Set-Cookie → sesión por cookie', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await stubQvaPayBridge(page);

    // Contrato real de B6: Set-Cookie de sesión opaca + el MISMO token
    // opaco en el body (transporte alternativo del webview — ya no hay
    // JWT legacy)
    await page.route('**/api/auth/qvapay', (route) => {
      expect(route.request().postDataJSON()).toEqual({ initData: 'e2e-init-data-firmado' });
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: JSON.stringify({
          success: true,
          token: E2E_OPAQUE_TOKEN,
          isNewAccount: false,
          user: E2E_USERS.existing,
        }),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // La mini-app sin sesión muestra la tarjeta de login de QvaPay
    const btn = page.getByRole('button', { name: /Continuar con QvaPay/ });
    await expect(btn).toBeVisible({ timeout: 20_000 });
    await btn.click();

    // Sesión aplicada → dashboard del usuario existente
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 15_000,
    });

    // Modo cookie: el token del body NO se persiste (PG-05) y la marca
    // no sensible queda para detectPlatform
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('palomagest-web-token')))
      .toBe(null);
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-session'))).toBe('cookie');
    // La cookie de sesión es HttpOnly: invisible para document.cookie
    expect(await page.evaluate(() => document.cookie)).not.toContain('palomagest-session');
  });
});
