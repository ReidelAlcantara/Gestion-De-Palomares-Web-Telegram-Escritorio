// ============================================
// E2E F7 — PAGO QVAPAY (Modo prueba) → PRO ACTIVO
// ============================================
// Criterio del plan §7-F7: "pago simulado (Modo prueba) → Pro activo".
//
// En web/APK el pago abre qvapay.com en una pestaña nueva y la
// pantalla queda a la escucha del estado (webhook → BD → /status).
// Aquí se simula el Modo prueba de QvaPay:
//
//   1. Usuario del plan Free → pantalla Suscripción (v4.7.0: sin
//      puerta forzada — se navega directo con ?screen=licencia)
//   2. Método QvaPay → "Pagar 1 qUSD" → POST /api/license/qvapay-payment
//      → {transactionUuid, paymentUrl}
//   3. Se abre la URL de pago (pestaña capturada; el HTML de la
//      factura de prueba se sirve mockeado)
//   4. GET /api/license/qvapay-payment/status?uuid= pasa de
//      'pending' a 'activated' (el "webhook" del Modo prueba)
//   5. La UI refleja Pro activo: toast + Nivel Premium + métodos fuera
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedRegisteredUser,
  queueResponses,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Pago QvaPay en web → activación Pro', () => {
  test('factura → pestaña de pago → confirmación → Pro activo', async ({ page, context }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'expired',
    });

    // La "factura" del Modo prueba (HTML de qvapay.com/pay/<uuid>).
    // A nivel de CONTEXTO: la pestaña de pago es un popup y los
    // page.route NO se heredan a las páginas nuevas.
    await context.route('**/www.qvapay.com/pay/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html; charset=utf-8',
        body: '<html><body><h1>Factura de prueba E2E</h1><p>1.00 qUSD — PalomaGest Pro</p></body></html>',
      })
    );

    const TXN = 'e2e-txn-uuid-1';
    const PAYMENT_URL = `https://www.qvapay.com/pay/${TXN}`;

    await queueResponses(page, '**/api/license/qvapay-payment', [
      {
        status: 200,
        body: { transactionUuid: TXN, paymentUrl: PAYMENT_URL },
      },
    ]);

    // Estado: pendiente al principio, activado tras "pagar"
    await queueResponses(page, '**/api/license/qvapay-payment/status**', [
      { status: 200, body: { status: 'pending' } },
      { status: 200, body: { status: 'pending' } },
      { status: 200, body: { status: 'activated', expiresAt: new Date(Date.now() + 364 * 86_400_000).toISOString() } },
    ]);

    await page.goto('/?screen=licencia', { waitUntil: 'domcontentloaded' });

    // 1. Pantalla de licencia (plan Free, v4.7.0: sin puerta forzada)
    await expect(page.getByText('Suscripción').first()).toBeVisible({ timeout: 20_000 });

    // 2. Elegir QvaPay y pagar
    await page.getByRole('button', { name: /^QvaPay/ }).click();
    await expect(page.getByText('PalomaGest Pro 1 Año')).toBeVisible();
    await expect(page.getByText('1 qUSD', { exact: true })).toBeVisible();

    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /Pagar 1 qUSD con QvaPay/ }).click();

    // 3. La pestaña de pago abre la URL de la factura
    const popup = await popupPromise;
    await expect(popup).toHaveURL(new RegExp(`/pay/${TXN}$`));
    await expect(popup.getByText('Factura de prueba E2E')).toBeVisible();
    await popup.close();

    // La pantalla quedó esperando la confirmación
    await expect(page.getByText(/Esperando tu pago en QvaPay/)).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Plan Free', { exact: true }).first()).toBeVisible();

    // 4. "Ya pagué" → el estado llega 'activated' (webhook simulado)
    await page.getByRole('button', { name: /Ya pagué — Comprobar ahora/ }).click();

    // 5. Pro activo: toast + banner premium + métodos desmontados
    await expect(page.getByText('¡Licencia Pro activada!')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Nivel Pro', { exact: true }).first()).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText('Activación Full')).toBeVisible();
    await expect(page.getByRole('button', { name: /Pagar 1 qUSD con QvaPay/ })).toHaveCount(0);

    // El estado premium queda persistido para el arranque offline
    const persisted = await page.evaluate(() => {
      const raw = localStorage.getItem('palomagest-storage');
      return raw ? JSON.parse(raw).state.isPremium : null;
    });
    expect(persisted).toBe(true);
  });

  test('pago cancelado → vuelve a poder intentarlo', async ({ page, context }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'expired',
    });
    await context.route('**/www.qvapay.com/pay/**', (route) =>
      route.fulfill({ status: 200, contentType: 'text/html', body: '<html><body>cancelado</body></html>' })
    );

    const TXN = 'e2e-txn-uuid-2';
    await queueResponses(page, '**/api/license/qvapay-payment', [
      { status: 200, body: { transactionUuid: TXN, paymentUrl: `https://www.qvapay.com/pay/${TXN}` } },
    ]);
    await queueResponses(page, '**/api/license/qvapay-payment/status**', [
      { status: 200, body: { status: 'cancelled' } },
    ]);

    await page.goto('/?screen=licencia', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Suscripción').first()).toBeVisible({ timeout: 20_000 });

    await page.getByRole('button', { name: /^QvaPay/ }).click();
    const popupPromise = page.waitForEvent('popup');
    await page.getByRole('button', { name: /Pagar 1 qUSD con QvaPay/ }).click();
    const popup = await popupPromise;
    await popup.close();

    // Cancelado: toast de error y el botón de pago vuelve a estar
    await expect(page.getByText('El pago no se completó. Inténtalo de nuevo.')).toBeVisible({
      timeout: 10_000,
    });
    await expect(page.getByRole('button', { name: /Pagar 1 qUSD con QvaPay/ })).toBeVisible({
      timeout: 10_000,
    });
  });
});
