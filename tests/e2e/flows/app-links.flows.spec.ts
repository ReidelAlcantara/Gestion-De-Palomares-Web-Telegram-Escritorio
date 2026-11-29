// ============================================
// E2E B4 — APP LINKS + CÓDIGO TEMPORAL WEB→APK (plan fase 1)
// ============================================
// Cubre el bloque B4 (docs/plan-fase1-sesiones.md §B4) — PG-10. El
// webview de la APK se simula con UA «; wv» (heuristic de
// tryNativeReturn) SIN puente Capacitor, corriendo en el SERVIDOR
// LOCAL de flujos (el origen público en producción):
//
//   1. RETORNO DEL GOOGLE-REDIRECT con ?shell-nonce=… en la URL y
//      token legacy en el fragment: el arranque pide UN link-code
//      (POST /api/auth/link-code {nonce}) y navega al App Link
//      /auth/complete?code=…&nonce=… — el JWT NUNCA viaja por la
//      URL de retorno (aserción central de PG-10).
//   2. SIN nonce en la URL (o link-code fallido): fallback legacy —
//      deep link palomagest://auth#palomagest-token=… (se conserva
//      durante 2 versiones de APK).
//   3. PÁGINA /auth/complete: aterriza limpia el query (el code no
//      queda expuesto en la barra) y muestra la confirmación.
//   4. SMOKE de verificación de App Links: el servidor local sirve
//      /.well-known/assetlinks.json → 200 JSON con la huella correcta
//      (regresión de la verificación: sin huella, Android no entrega
//      el link a la APK).
// ============================================
import { test, expect, type Page } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedRegisteredUser,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

/** Nonce del shell de la APK (fixture, 22 chars base64url). */
const E2E_SHELL_NONCE = 'shellnonce-e2e-22-chars-ok';

/** UA de WebView de Android: la heurística «; wv» sin puente Capacitor. */
const APK_WEBVIEW_UA =
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Mobile Safari/537.36; wv';

/** Simula el webview de la APK corriendo en el origen público. */
async function beApkWebView(page: Page): Promise<void> {
  // UA «; wv» del WebView de Android SIN puente Capacitor: la heurística
  // de tryNativeReturn/isAndroidWebView lo detecta como webview de la APK.
  await page.addInitScript((ua: string) => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    Object.defineProperty(navigator, 'userAgent', {
      get: () => ua,
      configurable: true,
    });
  }, APK_WEBVIEW_UA);
}

test.describe('B4 · Retorno del Google-redirect por App Link (webview de la APK)', () => {
  test('con shell-nonce → link-code → navega a /auth/complete SIN token en la URL', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await beApkWebView(page);
    await seedRegisteredUser(page, E2E_USERS.existing);

    // El servidor local responde el link-code con el contrato de B1
    let linkCodeCalls = 0;
    await page.route('**/api/auth/link-code', (route) => {
      linkCodeCalls += 1;
      expect(route.request().postDataJSON()).toEqual({ nonce: E2E_SHELL_NONCE });
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ success: true, code: 'codigo-e2e-de-un-solo-uso-32b!!', expiresIn: 60 }),
      });
    });

    // Aterrizar como el webview de la APK tras el Google-redirect: la
    // cookie fijó la sesión (mock de /api/auth/session 200), el JWT
    // legacy vino en el fragment y el ?shell-nonce=… quedó en el query.
    await page.goto(
      `/?shell-nonce=${E2E_SHELL_NONCE}#palomagest-token=${encodeURIComponent(E2E_TOKEN)}`,
      { waitUntil: 'domcontentloaded' }
    );

    // El arranque pidió UN link-code con el nonce del shell
    await expect.poll(() => linkCodeCalls, { timeout: 10_000 }).toBe(1);

    // Y navegó al App Link: /auth/complete?code=…&nonce=… — la URL de
    // la página NO contiene el token (PG-10: ni JWT ni opaco por URL)
    await expect
      .poll(
        () => page.url(),
        { timeout: 10_000 }
      )
      .toContain('/auth/complete?code=');
    expect(page.url()).toContain(`nonce=${E2E_SHELL_NONCE}`);
    expect(page.url()).not.toContain('palomagest-token');
    expect(page.url()).not.toContain(E2E_TOKEN);
  });

  test('sin shell-nonce → fallback legacy: deep link palomagest://auth con el JWT', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await beApkWebView(page);
    await seedRegisteredUser(page, E2E_USERS.existing);

    let linkCodeCalls = 0;
    await page.route('**/api/auth/link-code', (route) => {
      linkCodeCalls += 1;
      return route.fulfill({ status: 200, body: '{}' });
    });

    // Sin ?shell-nonce: el link-code NO se puede pedir (el webview no
    // recibió el nonce del shell) → retorno legacy con el JWT.
    await page.goto(`/#palomagest-token=${encodeURIComponent(E2E_TOKEN)}`, {
      waitUntil: 'domcontentloaded',
    });

    // Ningún link-code pedido y la URL de retorno es el deep link custom.
    // Chromium aborta la navegación a un esquema custom sin handler y
    // RESTAURA location.href — así que el deep link se verifica por el
    // intento de navegación (request a palomagest://), igual que haría
    // Android al entregárselo a MainActivity como appUrlOpen.
    const deepLinkRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith('palomagest://')) deepLinkRequests.push(req.url());
    });
    await page.waitForTimeout(3_000);
    expect(linkCodeCalls).toBe(0);
    expect(deepLinkRequests.length).toBeGreaterThan(0);
    // El request navega al esquema (Chromium normaliza el fragment fuera
    // de la URL del request: el JWT no viaja como parte visible — pero
    // el destino ES palomagest://auth, el deep link de retorno legacy)
    expect(deepLinkRequests[0]).toMatch(/^palomagest:\/\/auth(\?|#|$)/);
  });

  test('página /auth/complete: limpia el query y muestra confirmación', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await seedRegisteredUser(page, E2E_USERS.existing);

    // Aterrizaje del App Link en el navegador (la APK atendió el link
    // en el dispositivo real; aquí el navegador queda en la página)
    await page.goto('/auth/complete?code=codigo-efimero-32-bytes!!&nonce=shellnonce-e2e-22-chars-ok', {
      waitUntil: 'domcontentloaded',
    });

    // El query se limpia de la barra (el code no queda expuesto)
    await expect(page).not.toHaveURL(/code=/, { timeout: 10_000 });
    // Confirmación visible
    await expect(page.getByText('Abriendo PalomaGest')).toBeVisible({ timeout: 10_000 });
    // Enlace a la versión web
    await expect(page.getByRole('link', { name: /Ir a la versión web/ })).toBeVisible();
  });
});

test.describe('B4 · Verificación de App Links servida por el origen', () => {
  test('GET /.well-known/assetlinks.json → 200 JSON con la huella del keystore v2', async ({ request }: { request: import('@playwright/test').APIRequestContext }) => {
    const res = await request.get('/.well-known/assetlinks.json');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0].relation).toContain('delegate_permission/common.handle_all_urls');
    expect(body[0].target.package_name).toBe('com.ada.palomagest.com');
    expect(body[0].target.sha256_cert_fingerprints).toContain(
      '2F:16:CA:7B:56:53:0A:75:AF:6B:2C:5F:01:1F:04:FA:96:C5:D7:14:EB:F4:13:84:AE:E5:A0:04:92:EE:7F:2A'
    );
  });
});
