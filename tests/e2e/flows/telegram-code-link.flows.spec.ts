// ============================================
// E2E F7 — LOGIN WEB/APK CON TELEGRAM POR CÓDIGO (v4.6.0)
// ============================================
// Flujo completo de "Continuar con Telegram" en web (sustituye al
// login por código QvaPay, retirado en v4.6.0):
//
//   click → POST /api/auth/telegram-link/start → código visible
//   → polling GET /api/auth/telegram-link/status cada 3,5 s
//   → {status:'linked', token, user} → ¡Conectado! → sesión JWT
//   → cuenta sin palomar → Configurar Palomar
//
// Y la rama de fallo: código expirado → pantalla "Código
// Expirado" → "Generar Otro Código" pide uno nuevo al servidor.
//
// La "confirmación" (botón «✅ Conceder acceso» en el bot) es la
// parte que ocurre en OTRO dispositivo: aquí se simula con el mock
// del polling.
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  queueResponses,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Login web con Telegram por código', () => {
  test('código → espera → linked → sesión aplicada', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    let startCalls = 0;
    await queueResponses(page, '**/api/auth/telegram-link/start', [
      {
        status: 200,
        // Expiry relativa AL REQUEST (la página tarda en cargar: splash
        // 3 s + navegación — una fecha fija nacería casi vencida)
        body: () => ({
          success: true,
          code: 'AB3CD5',
          expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
          botUsername: 'PalomaGestBot',
          deepLink: 'https://t.me/PalomaGestBot?start=web-AB3CD5',
        }),
        onRequest: () => {
          startCalls += 1;
        },
      },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Landing → login → "Continuar con Telegram"
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();
    await expect(page.getByText('Acceso Seguro')).toBeVisible();

    await page.getByRole('button', { name: /Continuar con Telegram/ }).click();

    // El código de 6 caracteres se muestra grande y seleccionable
    await expect(page.locator('p.select-all').filter({ hasText: 'AB3CD5' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Esperando confirmación/)).toBeVisible();

    // El enlace al bot está disponible (deep link de Telegram)
    await expect(page.getByRole('link', { name: /Abrir Telegram/ })).toHaveAttribute(
      'href',
      'https://t.me/PalomaGestBot?start=web-AB3CD5'
    );

    // Polling: primero espera, luego el "otro dispositivo" confirma
    await queueResponses(page, '**/api/auth/telegram-link/status**', [
      { status: 200, body: { status: 'pending' } },
      {
        status: 200,
        body: { status: 'linked', token: E2E_TOKEN, user: E2E_USERS.fresh },
      },
    ]);

    // Confirmación visual y sesión aplicada
    await expect(page.getByText('¡Conectado!')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Configurar Palomar')).toBeVisible({ timeout: 10_000 });

    // B2: el login fija la cookie HttpOnly; este mock NO la simula (sin
    // Set-Cookie) → el sondeo falla y el cliente degrada a Bearer con el
    // token del body (fallback documentado del plan §5). La persistencia
    // es asíncrona (llega tras el sondeo): se espera con poll.
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('palomagest-web-token')))
      .toBe(E2E_TOKEN);
    expect(startCalls).toBe(1);
  });

  test('código expirado → "Código Expirado" → generar otro pide uno nuevo', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    // El primer código vive solo 4 s (alcanza a mostrarse y expira):
    // así la rama de expiración se alcanza sin esperar 10 minutos
    await queueResponses(page, '**/api/auth/telegram-link/start', [
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'AA2222',
          expiresAt: new Date(Date.now() + 4_000).toISOString(),
          botUsername: null,
          deepLink: null,
        }),
      },
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'BB3333',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          botUsername: 'PalomaGestBot',
          deepLink: 'https://t.me/PalomaGestBot?start=web-BB3333',
        }),
      },
    ]);
    await queueResponses(page, '**/api/auth/telegram-link/status**', [
      { status: 200, body: { status: 'pending' } },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();

    await page.getByRole('button', { name: /Continuar con Telegram/ }).click();
    await expect(page.locator('p.select-all').filter({ hasText: 'AA2222' })).toBeVisible({ timeout: 10_000 });

    // Sin deep link (botUsername null): la UI degrada y muestra la
    // instrucción manual de abrir el bot
    await expect(page.getByText(/busca el bot de/)).toBeVisible();

    // La cuenta atrás llega a 0 → pantalla de expiración
    await expect(page.getByText('Código Expirado')).toBeVisible({ timeout: 20_000 });

    // Reenviar: nuevo código del servidor
    await page.getByRole('button', { name: /Generar Otro Código/ }).click();
    await expect(page.locator('p.select-all').filter({ hasText: 'BB3333' })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Esperando confirmación/)).toBeVisible();
  });

  test('reenvío desde la vista de espera conserva el flujo', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    await queueResponses(page, '**/api/auth/telegram-link/start', [
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'CC4444',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          botUsername: 'PalomaGestBot',
          deepLink: 'https://t.me/PalomaGestBot?start=web-CC4444',
        }),
      },
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'DD5555',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
          botUsername: 'PalomaGestBot',
          deepLink: 'https://t.me/PalomaGestBot?start=web-DD5555',
        }),
      },
    ]);
    await queueResponses(page, '**/api/auth/telegram-link/status**', [
      { status: 200, body: { status: 'pending' } },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();
    await page.getByRole('button', { name: /Continuar con Telegram/ }).click();

    await expect(page.locator('p.select-all').filter({ hasText: 'CC4444' })).toBeVisible({ timeout: 10_000 });

    // "Reenviar código" pide otro sin pasar por la selección
    await page.getByRole('button', { name: /Reenviar código/ }).click();
    await expect(page.locator('p.select-all').filter({ hasText: 'DD5555' })).toBeVisible({ timeout: 10_000 });

    // "Volver" cancela y regresa a la selección de método
    await page.getByRole('button', { name: /Volver/ }).click();
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 10_000 });
  });

  test('la web YA NO ofrece el login con QvaPay (auth exclusiva v4.6.0)', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();
    await expect(page.getByText('Acceso Seguro')).toBeVisible();

    // Métodos disponibles: Telegram (siempre) — QvaPay NUNCA en web
    await expect(page.getByRole('button', { name: /Continuar con Telegram/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Entrar con QvaPay/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /QvaPay/ })).toHaveCount(0);
  });
});
