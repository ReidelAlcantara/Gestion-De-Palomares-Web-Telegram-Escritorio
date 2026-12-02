// ============================================
// E2E B4/B6 — APP LINKS + RETORNO DEL WEBVIEW DE LA APK (plan fase 1)
// ============================================
// Cubre el flujo del retorno del login con Google al SHELL de la APK
// (B4 + teardown B6). El webview de la APK se simula con UA «; wv»
// (heurística de isAndroidWebView) SIN puente Capacitor, corriendo en
// el SERVIDOR LOCAL de flujos (el origen público en producción):
//
//   1. RETORNO del Google-redirect (B6: SIN token en la URL): el
//      callback fijó la cookie HttpOnly y dejó el eco del
//      ?shell-nonce=… + el marcador #auth-return=google. El arranque
//      aplica la sesión por cookie y devuelve la sesión al shell:
//      pide UN link-code (POST /api/auth/link-code {nonce}) y navega
//      al App Link /auth/complete?code=…&nonce=… — el token NUNCA
//      viaja por la URL de retorno (aserción central de PG-10).
//   2. SIN nonce en la URL (APK vieja que no lo anexa): NO se pide
//      link-code y NO se navega a ningún esquema custom (retirado en
//      B6) — la sesión queda como web normal en el webview.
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
  seedCookieSession,
  seedRegisteredUser,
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
  // de isAndroidWebView lo detecta como webview de la APK.
  await page.addInitScript((ua: string) => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    Object.defineProperty(navigator, 'userAgent', {
      get: () => ua,
      configurable: true,
    });
  }, APK_WEBVIEW_UA);
}

test.describe('B6 · Retorno del Google-redirect por App Link (webview de la APK)', () => {
  test('cookie + shell-nonce → link-code → navega a /auth/complete SIN token en la URL', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await beApkWebView(page);
    await seedRegisteredUser(page, E2E_USERS.existing);
    // La cookie del callback (B6): Set-Cookie sobre la 303 del callback
    // de Google, sembrada con el mecanismo real del navegador
    await seedCookieSession(page, E2E_USERS.existing);

    // v4.22.2 (B4): captura determinística de la navegación al App Link
    // (framenavigated dispara cuando la navegación se confirma, ANTES de
    // que la página corra su limpieza de query). Solo la PRIMERA URL con
    // code= cuenta: la limpieza posterior no la sobreescribe.
    let capturedAuthCompleteUrl = '';
    page.on('framenavigated', (frame) => {
      if (frame === page.mainFrame() && !capturedAuthCompleteUrl) {
        const url = frame.url();
        if (url.includes('/auth/complete') && url.includes('code=')) {
          capturedAuthCompleteUrl = url;
        }
      }
    });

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

    // Aterrizar como el webview de la APK tras el Google-redirect (B6):
    // el callback fijó la cookie (sembrada arriba) y dejó el eco del
    // ?shell-nonce=… en el query + el marcador #auth-return=google en el
    // fragment — SIN token en la URL en ningún sitio.
    await page.goto(
      `/?shell-nonce=${E2E_SHELL_NONCE}#auth-return=google`,
      { waitUntil: 'domcontentloaded' }
    );

    // El arranque pidió UN link-code con el nonce del shell
    await expect.poll(() => linkCodeCalls, { timeout: 10_000 }).toBe(1);

    // Y navegó al App Link: /auth/complete?code=…&nonce=… — la URL de
    // la página NO contiene el token (PG-10: ni JWT ni opaco por URL).
    // v4.22.2 (B4): la URL con code= es TRANSITORIA (la página
    // /auth/complete limpia el query al montar — el test «limpia el
    // query» lo verifica), así que se captura EN EL MOMENTO de la
    // navegación (framenavigated) en vez de competir en carrera con la
    // limpieza — el flake del 2026-12-02 salió exactamente de eso.
    await expect
      .poll(
        () => capturedAuthCompleteUrl,
        { timeout: 10_000 }
      )
      .toContain('/auth/complete?code=');
    expect(capturedAuthCompleteUrl).toContain(`nonce=${E2E_SHELL_NONCE}`);
    expect(capturedAuthCompleteUrl).not.toContain('palomagest-token');
    expect(capturedAuthCompleteUrl).not.toContain('e2e.opaque-token');
  });

  test('sin shell-nonce (APK vieja): sin link-code, sin esquema custom — sesión web en el webview', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, { license: 'premium' });
    await beApkWebView(page);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await seedCookieSession(page, E2E_USERS.existing);

    let linkCodeCalls = 0;
    await page.route('**/api/auth/link-code', (route) => {
      linkCodeCalls += 1;
      return route.fulfill({ status: 200, body: '{}' });
    });

    // Vigilante ANTES de navegar: cualquier intento de deep link custom
    // (palomagest://…) durante el arranque queda registrado — igual que
    // haría Android al entregárselo a MainActivity como appUrlOpen.
    const deepLinkRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().startsWith('palomagest://')) deepLinkRequests.push(req.url());
    });

    // Sin ?shell-nonce (APK ≤4.11 que no lo anexa): el marcador del
    // retorno sigue aplicando la sesión web, pero NO hay link-code
    // posible — B6 retiró el deep link legacy palomagest://auth.
    await page.goto('/#auth-return=google', { waitUntil: 'domcontentloaded' });

    // La sesión web quedó aplicada en el webview (dashboard)
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // Ningún link-code pedido…
    await page.waitForTimeout(3_000);
    expect(linkCodeCalls).toBe(0);
    // …y NINGUNA navegación a un esquema custom (B6: retirado)
    expect(deepLinkRequests.length).toBe(0);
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
