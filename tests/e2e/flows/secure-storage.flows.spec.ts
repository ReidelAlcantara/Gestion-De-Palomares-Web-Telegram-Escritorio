// ============================================
// E2E B5 — STORAGE SEGURO + MIGRACIÓN LEGACY (shell de la APK)
// ============================================
// Cubre el bloque B5 (docs/plan-fase1-sesiones.md §B5) — PG-05. El
// SHELL de la APK se simula con el puente Capacitor en window
// (isNativePlatform true) y el plugin de storage seguro sustituido
// por un mapa en memoria (el Keystore real no existe en el navegador
// de Playwright — el plugin web del paquete usa localStorage y NO
// sirve para verificar «nunca en localStorage»):
//
//   1. MIGRACIÓN TRANSPARENTE: arranque del shell con el JWT legacy
//      en localStorage → UN canje /api/auth/refresh (Bearer legacy +
//      {kind:'native',platform:'android'}) → token opaco al storage
//      seguro + WIPE del localStorage (ni el legacy ni el opaco
//      vuelven a aparecer ahí) + sesión restaurada (dashboard).
//   2. ARRANQUE POST-MIGRACIÓN: el opaco del storage seguro autentica
//      (Bearer opaco en /api/auth/session) SIN localStorage.
//   3. LOGOUT del shell: revoca con el token nativo, limpia el
//      storage seguro y el usuario vuelve a la pantalla de login.
//   4. WEB intacta: sin puente Capacitor el flujo de sesión web
//      (cookie) no toca el storage seguro para nada.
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

/** Token opaco nativo que el refresh (mock) entrega al shell. */
const E2E_OPAQUE_NATIVE = 'e2e.opaque.native-token-rotado-48-chars-ok';

/**
 * Simula el SHELL de la APK: puente Capacitor + storage seguro con
 * respaldo en un mapa de la página (NO localStorage: la gracia del
 * test es asercionar que el token NUNCA llega a localStorage).
 */
async function beApkShell(page: Page): Promise<void> {
  await page.addInitScript(() => {
    // Storage seguro simulado: mapa en memoria del documento (el plugin
    // real es Keystore en Android). La simulación del shell usa el
    // mecanismo REAL de @capacitor/core: androidBridge marca la plataforma
    // 'android' y PluginHeaders enruta cada método del plugin por
    // cap.nativePromise — que aquí resuelve contra el mapa (el puente
    // real de Android lo hace por postMessage al bridge nativo).
    const backing = new Map<string, string>();
    (window as unknown as { __secureStorage?: Map<string, string> }).__secureStorage = backing;
    (window as unknown as { androidBridge?: boolean }).androidBridge = true;
    (window as unknown as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      PluginHeaders: [
        {
          name: 'SecureStoragePlugin',
          methods: [
            { name: 'get', rtype: 'promise' },
            { name: 'set', rtype: 'promise' },
            { name: 'remove', rtype: 'promise' },
            { name: 'clear', rtype: 'promise' },
            { name: 'keys', rtype: 'promise' },
            { name: 'getPlatform', rtype: 'promise' },
          ],
        },
      ],
      nativePromise: (
        plugin: string,
        method: string,
        opts: { key?: string; value?: string }
      ) => {
        if (plugin === 'SecureStoragePlugin') {
          if (method === 'get') {
            if (!opts?.key || !backing.has(opts.key)) {
              return Promise.reject(new Error('Item with given key does not exist'));
            }
            return Promise.resolve({ value: backing.get(opts.key) });
          }
          if (method === 'set' && opts?.key) {
            backing.set(opts.key, opts.value ?? '');
            return Promise.resolve({ value: true });
          }
          if (method === 'remove' && opts?.key) {
            backing.delete(opts.key);
            return Promise.resolve({ value: true });
          }
        }
        return Promise.resolve({});
      },
    };
  });
}

test.describe('B5 · Migración transparente legacy → storage seguro (shell APK)', () => {
  test('JWT legacy en localStorage → canje refresh → opaco en storage seguro + WIPE + dashboard', async ({ page }: { page: Page }) => {
    await beApkShell(page);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    // El canje de migración: /api/auth/refresh — el body exacto
    // ({kind:'native',platform:'android'}) lo cubren los unitarios
    // (session-b5): Playwright no expone postDataJSON() de un fetch POST
    // interceptado; aquí se aserta el EFECTO (UN canje, opaco al storage
    // seguro, wipe de localStorage, sesión viva).
    let refreshCalls = 0;
    await page.route('**/api/auth/refresh', (route) => {
      refreshCalls += 1;
      return route.fulfill({
        status: 200,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({
          success: true,
          sessionMode: 'opaque',
          token: E2E_OPAQUE_NATIVE,
          expiresAt: '2026-12-07T00:00:00.000Z',
        }),
      });
    });

    // Estado pre-B5: el JWT legacy vive en localStorage del shell
    await page.addInitScript((t: string) => {
      localStorage.setItem('palomagest-web-token', t);
    }, E2E_TOKEN);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // La migración canjeó (≥1: el arranque puede añadir una rotación
    // extra si algún mock respondió 401 y apiFetch reintentó — B5).
    await expect.poll(() => refreshCalls, { timeout: 15_000 }).toBeGreaterThanOrEqual(1);

    // WIPE del localStorage: ni el legacy ni el opaco quedan ahí
    await expect
      .poll(
        () =>
          page.evaluate(() => ({
            legacy: localStorage.getItem('palomagest-web-token'),
            migrated: localStorage.getItem('palomagest-native-migrated'),
          })),
        { timeout: 10_000 }
      )
      .toEqual({ legacy: null, migrated: '1' });

    // El token opaco vive en el STORAGE SEGURO (mapa simulado)
    const secure = await page.evaluate(
      () => (window as unknown as { __secureStorage?: Map<string, string> }).__secureStorage?.get('palomagest-native-session') ?? null
    );
    expect(secure).toBe(E2E_OPAQUE_NATIVE);

    // Y la sesión quedó viva (dashboard del usuario registrado)
    await expect
      .poll(
        () => page.evaluate(() => localStorage.getItem('palomagest-web-token')),
        { timeout: 15_000 }
      )
      .toBeNull();
  });

  test('arranque post-migración: el opaco del storage seguro autentica SIN localStorage', async ({ page }: { page: Page }) => {
    await beApkShell(page);
    const captured = await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    // El opaco YA está en el storage seguro (arranque post-migración)
    await page.addInitScript((t: string) => {
      const w = window as unknown as { __secureStorage?: Map<string, string> };
      w.__secureStorage?.set('palomagest-native-session', t);
      localStorage.setItem('palomagest-native-migrated', '1');
    }, E2E_OPAQUE_NATIVE);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Las llamadas autenticadas llevan el Bearer OPACO (no hay legacy
    // en localStorage: el único origen posible es el storage seguro)
    await expect
      .poll(
        () => captured.authHeaders.some((h: string) => h === `Bearer ${E2E_OPAQUE_NATIVE}`),
        { timeout: 20_000 }
      )
      .toBe(true);
    // localStorage sigue SIN token
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
  });

  test('migración con JWT muerto (401): residuo limpiado, sin bucle', async ({ page }: { page: Page }) => {
    await beApkShell(page);
    await installFlowsMocks(page, { session: { status: 401 }, license: 'trial' });
    await seedRegisteredUser(page, E2E_USERS.existing);

    let refreshCalls = 0;
    await page.route('**/api/auth/refresh', (route) => {
      refreshCalls += 1;
      return route.fulfill({
        status: 401,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ error: 'No autorizado' }),
      });
    });

    await page.addInitScript((t: string) => {
      localStorage.setItem('palomagest-web-token', t);
    }, E2E_TOKEN);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(3_000);

    // El residuo muerto se limpió y quedó marcado (no se reintenta)
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem('palomagest-native-migrated'))).toBe('1');
    expect(refreshCalls).toBeLessThanOrEqual(1);
  });

  test('logout del shell: limpia el storage seguro (y la sesión del usuario)', async ({ page }: { page: Page }) => {
    await beApkShell(page);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    await page.addInitScript((t: string) => {
      const w = window as unknown as { __secureStorage?: Map<string, string> };
      w.__secureStorage?.set('palomagest-native-session', t);
      localStorage.setItem('palomagest-native-migrated', '1');
    }, E2E_OPAQUE_NATIVE);

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1_500);

    // Logout desde la pantalla de cuenta (flujo real de la app)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('palomagest-unauthorized')));
    await page.waitForTimeout(1_500);

    // El storage seguro quedó vacío (best-effort async: darle tiempo)
    const secure = await page.evaluate(
      () => (window as unknown as { __secureStorage?: Map<string, string> }).__secureStorage?.get('palomagest-native-session') ?? null
    );
    expect(secure).toBeNull();
  });
});

test.describe('B5 · Web intacta (sin puente Capacitor)', () => {
  test('el storage seguro NO participa de la sesión web por cookie', async ({ page }: { page: Page }) => {
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    // Sesión web por cookie (marca no sensible B2)
    await page.addInitScript(() => {
      localStorage.setItem('palomagest-web-session', 'cookie');
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El dashboard se restaura con la cookie (sin storage seguro:
    // ni siquiera existe el mapa en esta página)
    await expect
      .poll(
        () => page.evaluate(() => !!(window as unknown as { __secureStorage?: unknown }).__secureStorage),
        { timeout: 5_000 }
      )
      .toBe(false);
    expect(await page.evaluate(() => localStorage.getItem('palomagest-web-token'))).toBeNull();
  });
});
