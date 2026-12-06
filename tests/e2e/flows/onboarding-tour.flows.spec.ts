// ============================================
// E2E F7 — TOUR DE BIENVENIDA (v4.26.0)
// ============================================
// Encargo del dueño: el tutorial de la app se muestra LUEGO de la
// pantalla de presentación (no al entrar a Configuración), cubre
// TODOS los módulos, termina en el dashboard, se presenta UNA sola
// vez por usuario (también para los ya registrados) y se puede
// reproducir desde Configuración cuando quiera.
//
//   1. Primera vez: tras el splash aparece el tour sobre el
//      dashboard; «Omitir» → dashboard; recarga → NO reaparece.
//   2. Replay: Configuración → Sistema → «Ver tutorial» → tour en
//      modo repaso → «Omitir» → dashboard.
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedCookieSession,
  seedRegisteredUser,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Tour de bienvenida', () => {
  test('primera vez: aparece tras la presentación, se omite y no vuelve', async ({ page }) => {
    await seedCookieSession(page, E2E_USERS.existing);
    // tourSeen: false — SIN el flag del tour: primera vez real
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
      tourSeen: false,
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El splash (3 s) cae al dashboard con sesión — y el tour de
    // bienvenida aparece ENCIMA (overlay post-presentación)
    await expect(page.getByText(/Bienvenido a PalomaGest/i)).toBeVisible({
      timeout: 20_000,
    });

    // Lleva las láminas de los módulos (encargo: «breve descripción
    // de todos los módulos»): el primer paso tras Comenzar es el
    // registro de palomas
    await page.getByRole('button', { name: /Comenzar/i }).click();
    await expect(page.getByText(/Mi Palomar — registra tus palomas/i)).toBeVisible();

    // Omitir: cuenta como visto (encargo: «no se presenta más»)
    await page.getByRole('button', { name: /Omitir/i }).click();

    // El dashboard queda al descubierto con el usuario de la sesión
    await expect(
      page.getByRole('heading', { name: E2E_USERS.existing.username })
    ).toBeVisible({ timeout: 10_000 });

    // Recarga: el splash vuelve a correr y esta vez el tour NO
    // aparece (flag por usuario ya marcado)
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(
      page.getByRole('heading', { name: E2E_USERS.existing.username })
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText(/Bienvenido a PalomaGest/i)).not.toBeVisible();
  });

  test('replay desde Configuración: «Ver tutorial» cuando el usuario quiera', async ({ page }) => {
    await seedCookieSession(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });
    await seedRegisteredUser(page, E2E_USERS.existing);

    // Directo a Configuración (shortcut ?screen=, mismo patrón del
    // flow de conflictos) — el tour ya está visto (flag del helper)
    await page.goto('/?screen=configuracion', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Configuración' })).toBeVisible({
      timeout: 20_000,
    });

    // La tarjeta del tutorial vive en la pestaña Sistema
    await page.getByRole('button', { name: 'Sistema' }).click();
    const verTutorial = page.getByRole('button', { name: /Ver tutorial/i });
    await expect(verTutorial).toBeVisible({ timeout: 10_000 });
    await verTutorial.click();

    // Modo repaso: mismas láminas, sin setup de listas
    await expect(page.getByText(/Tutorial de PalomaGest/i)).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: /Comenzar/i }).click();
    await expect(page.getByText(/Mi Palomar — registra tus palomas/i)).toBeVisible();

    // Al omitir vuelve al dashboard
    await page.getByRole('button', { name: /Omitir/i }).click();
    await expect(
      page.getByRole('heading', { name: E2E_USERS.existing.username })
    ).toBeVisible({ timeout: 10_000 });
  });
});
