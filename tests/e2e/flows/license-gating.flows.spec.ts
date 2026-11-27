// ============================================
// E2E F7 — FREEMIUM REAL (v4.7.0)
// ============================================
// Criterio del modelo (directriz del dueño): la app es gratuita con
// registros y funciones limitados — el plan Free usa la app COMPLETA
// dentro de sus cuotas y NO hay puerta que lo fuerce a la pantalla
// de licencia (el upgrade aparece al alcanzar un límite o desde el
// menú). El plan Pro lo ve todo sin límites.
//
//   1. Usuario Free autenticado → dashboard normal, sin "Acceso
//      Limitado", y la pantalla de Licencia muestra "Plan Free" con
//      los métodos de activación.
//   2. Usuario Pro → dashboard con su nombre (sin límites).
//   3. JWT revocado (401) → sesión limpiada → login.
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedRegisteredUser,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Freemium real — plan Free sin puerta de licencia', () => {
  test('usuario Free llega al dashboard y NO se le fuerza la suscripción', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'free',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Free usa la app con normalidad: dashboard con su nombre
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // Ya NO existe el estado "Acceso Limitado" del modelo trial
    await expect(page.getByText('Acceso Limitado')).toHaveCount(0);
    await expect(page.getByText('Suscripción Pendiente')).toHaveCount(0);
  });

  test('usuario Free: la pantalla de Licencia muestra el plan y los métodos', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'free',
    });

    await page.goto('/?screen=licencia', { waitUntil: 'domcontentloaded' });

    await expect(page.getByText('Gestión de Licencias')).toBeVisible({ timeout: 20_000 });

    // Estado: plan Free (gratis para siempre), sin "Acceso Limitado"
    await expect(page.getByText('Plan Free', { exact: true }).first()).toBeVisible();
    await expect(page.getByText('Acceso Limitado')).toHaveCount(0);

    // Uso del plan Free visible (barras de progreso)
    await expect(page.getByText('Uso de tus registros')).toBeVisible();
    await expect(page.getByText('Palomas', { exact: true })).toBeVisible();

    // Los 4 métodos de activación están ofrecidos
    await expect(page.getByRole('button', { name: /QvaPay/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Estrellas Telegram/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Solicitud Directa/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Clave de Regalo/ })).toBeVisible();
  });

  test('usuario Pro (licencia activa) → dashboard normal', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Acceso Limitado')).toHaveCount(0);
  });

  test('JWT revocado (401) → sesión limpiada → login', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 401 },
      license: 'free',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // La sesión muerta se descarta y la web vuelve al acceso
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 20_000 });
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBeNull();
  });
});
