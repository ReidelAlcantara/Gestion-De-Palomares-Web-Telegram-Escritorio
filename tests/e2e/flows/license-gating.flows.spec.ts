// ============================================
// E2E F7 — PUERTA DE LICENCIA (trial expirado)
// ============================================
// Criterio del plan §7-F7: "trial expirado → pantalla licencia".
//
// Usuario autenticado (JWT válido) cuyo /api/license/status
// devuelve isPremium:false (prueba vencida, sin licencia):
// el AppShell DEBE forzar la pantalla de Suscripción y la app
// muestra "Acceso Limitado" + los métodos de activación
// (QvaPay primero, Telegram Stars, solicitud manual, regalo).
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

test.describe('Trial expirado → pantalla de licencia', () => {
  test('usuario sin premium queda retenido en Suscripción', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'expired',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // El shell fuerza la pantalla de licencia (aunque el splash
    // intente ir al dashboard: la puerta siempre gana)
    await expect(page.getByText('Suscripción').first()).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText('Gestión de Licencias')).toBeVisible();

    // Estado: acceso limitado, suscripción pendiente
    await expect(page.getByText('Acceso Limitado')).toBeVisible();
    await expect(page.getByText('Suscripción Pendiente')).toBeVisible();

    // Los 4 métodos de activación están ofrecidos
    await expect(page.getByRole('button', { name: /QvaPay/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Estrellas Telegram/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Solicitud Directa/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Clave de Regalo/ })).toBeVisible();
  });

  test('con trial activo NO se fuerza la pantalla de licencia', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedRegisteredUser(page, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'trial',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Trial activo (isPremium) → dashboard normal
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Acceso Limitado')).toHaveCount(0);
  });

  test('JWT revocado (401) → sesión limpiada → login', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await installFlowsMocks(page, {
      session: { status: 401 },
      license: 'trial',
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // La sesión muerta se descarta y la web vuelve al acceso
    await expect(page.getByText('Acceso Seguro')).toBeVisible({ timeout: 20_000 });
    const stored = await page.evaluate(() => localStorage.getItem('palomagest-web-token'));
    expect(stored).toBeNull();
  });
});
