// ============================================
// E2E F7 — LOGIN GOOGLE EN WEB
// ============================================
// Cubre los DOS caminos de "Continuar con Google" con la sesión propia
// opaca de la fase 1 (cookie '__Host-' HttpOnly) y el retorno del modo
// redirect de B6 (sin JWT en la URL):
//
//  1. Callback interactivo de GIS (popup/FedCM): el botón oficial
//     entrega {credential} → POST /api/auth/google → la respuesta fija
//     la cookie HttpOnly de sesión opaca (Set-Cookie) ADEMÁS del token
//     OPACO en el body (B6: transporte alternativo, ya no el JWT
//     legacy) → el cliente NO persiste el token (PG-05: ilegible para
//     XSS) y la cookie no aparece en document.cookie. Cuenta nueva sin
//     palomar → "Configurar Palomar". El script de accounts.google.com
//     se stubbea con el contrato exacto (initialize + renderButton +
//     callback).
//
//  2. Retorno del modo REDIRECT (B6): el callback del servidor aterriza
//     en /#auth-return=google (marcador NO sensible, SIN token en la
//     URL) con la cookie ya fijada → el arranque fuerza la plataforma
//     'web', sondea la cookie y aplica la sesión (dashboard). Sin
//     cookie utilizable (cookies bloqueadas) → pantalla de acceso.
//
//  3. Token de sesión muerto (Bearer opaco) → limpieza + pantalla de
//     acceso (sin bucle).
//
// Además cubre la sesión ya guardada (recarga normal).
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedCookieSession,
  seedRegisteredUser,
  stubGoogleIdentityServices,
  E2E_GOOGLE_CREDENTIAL,
  E2E_OPAQUE_TOKEN,
  E2E_USERS,
  E2E_SESSION_COOKIE,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Login Google — camino interactivo (GIS callback)', () => {
  test('botón GIS → POST /api/auth/google → cookie HttpOnly → Configurar Palomar (B2/B6)', async ({ page }) => {
    await installFlowsMocks(page, { session: { status: 200, user: E2E_USERS.fresh } });
    await stubGoogleIdentityServices(page);

    // POST /api/auth/google con el contrato REAL de B6: Set-Cookie de la
    // sesión opaca (HttpOnly) + el MISMO token opaco en el body
    // (transporte alternativo — ya no hay JWT legacy)
    await page.route('**/api/auth/google', (route) => {
      const body = route.request().postDataJSON();
      expect(body).toEqual({ credential: E2E_GOOGLE_CREDENTIAL });
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        headers: {
          'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
        },
        body: JSON.stringify({ success: true, token: E2E_OPAQUE_TOKEN, user: E2E_USERS.fresh }),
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

test.describe('Login Google — retorno del modo redirect (B6: marcador + cookie, sin token en la URL)', () => {
  test('retorno con la cookie fijada → dashboard y URL limpia', async ({ page }) => {
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    // La cookie del callback (Set-Cookie sobre la 303): se siembra igual
    // que en producción (ruta mockeada que fija la cookie real) + marca
    // no sensible para detectPlatform
    await seedCookieSession(page, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);

    // Aterrizar como el retorno de B6: marcador NO sensible en el
    // fragment — SIN token en la URL (ni fragment ni query)
    await page.goto('/#auth-return=google', { waitUntil: 'domcontentloaded' });

    // El dashboard del usuario existente (tras el splash de 3 s)
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // El marcador no permanece en la barra de direcciones
    await expect(page).not.toHaveURL(/auth-return/);
    await expect(page).not.toHaveURL(/palomagest-token/);
    // El token de sesión NO existe para el JS (PG-05)
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
  });

  test('retorno SIN cookie (cookies bloqueadas) → pantalla de acceso y nada persistido', async ({ page }) => {
    await installFlowsMocks(page, {
      session: { status: 401 },
      license: 'trial',
    });

    // El marcador fuerza la plataforma 'web' del arranque; sin cookie y
    // sin token previo, no hay sesión que restaurar (B6: el fragment ya
    // NO trae credencial alguna)
    await page.goto('/#auth-return=google', { waitUntil: 'domcontentloaded' });

    // Sin sesión válida, la web vuelve a la pantalla de acceso
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 20_000 });
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBeNull();
    // El marcador se limpia de la barra (no queda basura en el historial)
    await expect(page).not.toHaveURL(/auth-return/);
  });
});

test.describe('Login Google — sesión ya guardada (recarga normal)', () => {
  test('recarga con Bearer opaco válido → sin pasar por el login → dashboard', async ({ page }) => {
    // B6: el Bearer persistido es el token OPACO de la sesión (el JWT
    // legacy ya no autentifica — se canjea solo en /api/auth/refresh)
    await seedWebSession(page, E2E_OPAQUE_TOKEN, E2E_USERS.existing);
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

  test('token opaco MUERTO en localStorage → sesión limpiada → pantalla de login', async ({ page }) => {
    await seedWebSession(page, E2E_OPAQUE_TOKEN, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 401 },
      license: 'trial',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El 401 del Bearer muerto dispara la limpieza y la pantalla de acceso
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 20_000 });
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
  });
});
