// ============================================
// E2E F7 — VINCULACIÓN POR CÓDIGO QVAPAY (F5)
// ============================================
// Flujo completo de "Entrar con QvaPay" en web:
//
//   click → POST /api/auth/qvapay-link/start → código visible
//   → polling GET /api/auth/qvapay-link/status cada 3,5 s
//   → {status:'linked', token, user} → ¡Conectado! → sesión JWT
//   → cuenta sin palomar → Configurar Palomar
//
// Y la rama de fallo: código expirado → pantalla "Código
// Expirado" → "Generar Otro Código" pide uno nuevo al servidor.
//
// La "confirmación" (canje desde la mini-app QvaPay) es la parte
// que ocurre en OTRO dispositivo: aquí se simula con el mock del
// polling — exactamente el "mock de la confirmación" del plan §7-F7.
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

test.describe('Vinculación por código QvaPay', () => {
  test('código → espera → linked → sesión aplicada', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    let startCalls = 0;
    await queueResponses(page, '**/api/auth/qvapay-link/start', [
      {
        status: 200,
        // Expiry relativa AL REQUEST (la página tarda en cargar: splash
        // 3 s + navegación — una fecha fija nacería casi vencida)
        body: () => ({
          success: true,
          code: 'AB3CD5',
          expiresAt: new Date(Date.now() + 10 * 60_000).toISOString(),
        }),
        onRequest: () => {
          startCalls += 1;
        },
      },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Landing → login → "Entrar con QvaPay"
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();
    await expect(page.getByText('Acceso Seguro')).toBeVisible();

    await page.getByRole('button', { name: /Entrar con QvaPay/ }).click();

    // El código de 6 caracteres se muestra grande y seleccionable
    await expect(page.getByText('AB3CD5', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Esperando confirmación/)).toBeVisible();

    // Polling: primero espera, luego el "otro dispositivo" canjea
    await queueResponses(page, '**/api/auth/qvapay-link/status**', [
      { status: 200, body: { status: 'waiting' } },
      {
        status: 200,
        body: { status: 'linked', token: E2E_TOKEN, user: E2E_USERS.fresh },
      },
    ]);

    // Confirmación visual y sesión aplicada
    await expect(page.getByText('¡Conectado!')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText('Configurar Palomar')).toBeVisible({ timeout: 10_000 });

    // JWT persistido + elección de identidad no aplicada (esto es web)
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBe(E2E_TOKEN);
    expect(startCalls).toBe(1);
  });

  test('código expirado → "Código Expirado" → generar otro pide uno nuevo', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    // El primer código vive solo 4 s (alcanza a mostrarse y expira):
    // así la rama de expiración se alcanza sin esperar 10 minutos
    await queueResponses(page, '**/api/auth/qvapay-link/start', [
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'AA1111',
          expiresAt: new Date(Date.now() + 4_000).toISOString(),
        }),
      },
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'BB2222',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }),
      },
    ]);
    await queueResponses(page, '**/api/auth/qvapay-link/status**', [
      { status: 200, body: { status: 'waiting' } },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();

    await page.getByRole('button', { name: /Entrar con QvaPay/ }).click();
    await expect(page.getByText('AA1111', { exact: true })).toBeVisible({ timeout: 10_000 });

    // La cuenta atrás llega a 0 → pantalla de expiración
    await expect(page.getByText('Código Expirado')).toBeVisible({ timeout: 20_000 });

    // Reenviar: nuevo código del servidor
    await page.getByRole('button', { name: /Generar Otro Código/ }).click();
    await expect(page.getByText('BB2222', { exact: true })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/Esperando confirmación/)).toBeVisible();
  });

  test('reenvío desde la vista de espera conserva el flujo', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });

    await queueResponses(page, '**/api/auth/qvapay-link/start', [
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'CC3333',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }),
      },
      {
        status: 200,
        body: () => ({
          success: true,
          code: 'DD4444',
          expiresAt: new Date(Date.now() + 600_000).toISOString(),
        }),
      },
    ]);
    await queueResponses(page, '**/api/auth/qvapay-link/status**', [
      { status: 200, body: { status: 'waiting' } },
    ]);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();
    await page.getByRole('button', { name: /Entrar con QvaPay/ }).click();

    await expect(page.getByText('CC3333', { exact: true })).toBeVisible({ timeout: 10_000 });

    // "Reenviar código" pide otro sin pasar por la selección
    await page.getByRole('button', { name: /Reenviar código/ }).click();
    await expect(page.getByText('DD4444', { exact: true })).toBeVisible({ timeout: 10_000 });

    // "Volver" cancela y regresa a la selección de método
    await page.getByRole('button', { name: /Volver/ }).click();
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 10_000 });
  });
});
