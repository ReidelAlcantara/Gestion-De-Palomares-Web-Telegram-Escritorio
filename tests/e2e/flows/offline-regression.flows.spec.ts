// ============================================
// E2E F7 — REGRESIÓN OFFLINE (Dexie + sesión local)
// ============================================
// Criterio del plan §7-F7: "Regresión offline: sync Dexie intacto".
//
//  1. Online: usuario premium entra al dashboard → la BD local
//     Dexie 'palomagest-sync' queda creada (SyncProvider).
//  2. Se "corta la red" (aborto de TODAS las llamadas /api/* —
//     context.setOffline también corta localhost y el propio
//     dev server, así que se simula la caída a nivel de API, que
//     es lo que la app experimenta sin conexión) y se RECARGA:
//     la app debe seguir arrancando con la copia local (fallback
//     de AuthProvider) y el dashboard renderiza con los datos
//     persistidos (userData del store Zustand).
//  3. La BD Dexie sigue presente tras el arranque offline.
// ============================================
import { test, expect } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedZustandStorage,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

test.describe('Regresión offline', () => {
  test('arranque sin red: sesión local + Dexie intacta', async ({ page }) => {
    await seedWebSession(page, E2E_TOKEN, E2E_USERS.existing);
    await seedZustandStorage(page, {
      isRegistered: true,
      tipsCompleted: true,
      isPremium: true,
      userData: {
        loftName: E2E_USERS.existing.loftName,
        username: E2E_USERS.existing.username,
        loftPhoto: null,
        location: E2E_USERS.existing.location,
      },
    });
    await installFlowsMocks(page, {
      session: { status: 200, user: E2E_USERS.existing },
      license: 'premium',
    });

    // --- FASE ONLINE ---
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // La BD Dexie del sync existe (la abre SyncProvider al montar)
    const dbsOnline = await page.evaluate(async () =>
      (await indexedDB.databases()).map((d) => d.name)
    );
    expect(dbsOnline).toContain('palomagest-sync');

    // --- FASE OFFLINE: recarga con todas las APIs caídas ---
    // (route.abort = fetch rechazado en el navegador: el mismo
    // camino de código que una red sin conexión)
    await page.route('**/api/**', (route) => route.abort());
    await page.reload({ waitUntil: 'domcontentloaded' });

    // La sesión se restaura desde la copia local (fallback offline
    // del AuthProvider) y el dashboard vuelve a renderizar
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText('Acceso Seguro')).toHaveCount(0);

    // Dexie sigue íntegra offline: mismo nombre de BD y tablas base
    const offlineDb = await page.evaluate(async () => {
      const names = (await indexedDB.databases()).map((d) => d.name);
      return { hasDb: names.includes('palomagest-sync') };
    });
    expect(offlineDb.hasDb).toBe(true);

    // El usuario sigue siendo premium para el shell (persistido):
    // sin red NO se fuerza la pantalla de licencia
    await expect(page.getByText('Acceso Limitado')).toHaveCount(0);
  });
});
