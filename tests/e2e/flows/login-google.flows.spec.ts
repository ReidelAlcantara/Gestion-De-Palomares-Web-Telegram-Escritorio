// ============================================
// E2E F7 — LOGIN GOOGLE EN WEB
// ============================================
// Cubre los DOS caminos de "Continuar con Google" (v4.2.0) YA con la
// sesión propia opaca de B2 (cookie '__Host-' HttpOnly):
//
//  1. Callback interactivo de GIS (popup/FedCM): el botón oficial
//     entrega {credential} → POST /api/auth/google → desde B2 la
//     respuesta fija la cookie HttpOnly de sesión opaca (Set-Cookie)
//     ADEMÁS del token legacy en el body → el cliente NO persiste el
//     token (PG-05: ilegible para XSS) y la cookie no aparece en
//     document.cookie. Cuenta nueva sin palomar → "Configurar Palomar".
//     El script de accounts.google.com se stubbea con el contrato
//     exacto (initialize + renderButton + callback).
//
//  2. Retorno del modo REDIRECT sin cookie utilizable (p. ej. cookies
//     bloqueadas): el callback del servidor aterriza en
//     /#palomagest-token=… (el fragment que consume AuthProvider al
//     arrancar) → el sondeo de cookie falla → degradación elegante a
//     Bearer: el token se valida contra /api/auth/session y viaja como
//     Authorization en las llamadas (fallback documentado del plan §5).
//
// Además cubre la sesión legacy ya guardada (recarga normal).
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedRegisteredUser,
  stubGoogleIdentityServices,
  E2E_GOOGLE_CREDENTIAL,
  E2E_TOKEN,
  E2E_USERS,
  E2E_SESSION_COOKIE,
  E2E_OPAQUE_TOKEN,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Login Google — camino interactivo (GIS callback)', () => {
  test('botón GIS → POST /api/auth/google → cookie HttpOnly → Configurar Palomar (B2)', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });
    await stubGoogleIdentityServices(page);

    // POST /api/auth/google con el contrato REAL de B2: Set-Cookie de la
    // sesión opaca (HttpOnly) + token legacy en el body (compatibilidad)
    await page.route('**/api/auth/google', (route) => {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ credential: E2E_GOOGLE_CREDENTIAL });
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: JSON.stringify({ success: true, token: E2E_TOKEN, user: E2E_USERS.fresh }),
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Splash (3 s) → landing (primera visita sin registro)
    await expect(page.getByRole('button', { name: 'Ya tengo cuenta' })).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Ya tengo cuenta' }).click();

    // Pantalla de login web: título + botón Google del stub
    await expect(page.getByText('Acceso Seguro')).toBeVisible();
    const gsiButton = page.getByTestId('e2e-gsi-button');
    await expect(gsiButton).toBeVisible({ timeout: 10_000 });
    await gsiButton.click();

    // Cuenta nueva sin palomar → post-auth es "Configurar Palomar"
    await expect(page.getByText('Configurar Palomar')).toBeVisible({ timeout: 10_000 });

    // B2/PG-05: el token del body NO se persiste — la sesión vive en la
    // cookie HttpOnly que el JS no puede leer
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBeNull();
    // La marca no sensible de sesión por cookie queda para detectPlatform
    const flag = await page.evaluate(() => localStorage.getItem('palomagest-web-session'));
    expect(flag).toBe('cookie');
    // La cookie de sesión es HttpOnly: document.cookie NO la expone
    const visibleCookies = await page.evaluate(() => document.cookie);
    expect(visibleCookies).not.toContain('palomagest-session');
    // El usuario quedó como copia local (fallback offline)
    const storedUser = await page.evaluate(() =>
      JSON.parse(localStorage.getItem('palomagest-web-user') || 'null')
    );
    expect(storedUser?.id).toBe(E2E_USERS.fresh.id);
  });
});

test.describe('Login Google — retorno del modo redirect (#palomagest-token)', () => {
  test('token del fragment SIN cookie → fallback Bearer → dashboard', async ({ page }) => {
    const captured = await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'trial',
    });

    // Aterrizar como el callback del servidor: token en el fragment
    await page.goto(`/#palomagest-token=${encodeURIComponent(E2E_TOKEN)}`, {
      waitUntil: 'domcontentloaded',
    });

    // El dashboard del usuario existente (tras el splash de 3 s)
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // El token NO permanece en la barra de direcciones (auditoría v4.2.0)
    await expect(page).not.toHaveURL(/palomagest-token/);

    // El JWT viaja como Bearer en las llamadas autenticadas (sync)
    await expect
      .poll(() => captured.authHeaders.some((h) => h === `Bearer ${E2E_TOKEN}`), {
        timeout: 15_000,
      })
      .toBe(true);
  });

  test('token muerto en el fragment → sesión limpiada → pantalla de login', async ({ page }) => {
    await installFlowsMocks(page, {
      session: { status: 401 },
      license: 'trial',
    });

    await page.goto(`/#palomagest-token=${encodeURIComponent(E2E_TOKEN)}`, {
      waitUntil: 'domcontentloaded',
    });

    // Sin sesión válida, la web vuelve a la pantalla de acceso
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 20_000 });
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBeNull();
  });
});

test.describe('Login Google — sesión ya guardada (recarga normal)', () => {
  test('recarga con JWT válido → sin pasar por el login → dashboard', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    // Un usuario con sesión ya pasó el registro: el store persistido
    // lo recuerda (sin esto el splash aterriza en el landing)
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Acceso Seguro')).toHaveCount(0);
  });
});
