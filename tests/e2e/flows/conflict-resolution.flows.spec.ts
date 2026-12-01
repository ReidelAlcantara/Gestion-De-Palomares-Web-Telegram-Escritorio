// ============================================
// E2E FLOWS — RESOLUCIÓN DE CONFLICTOS CAMPO A CAMPO
// PG-04, plan fase 2 §2.6 — v4.15.0
// ============================================
// Flujo completo de conflicto (los dos dispositivos del usuario):
//   1. "Pestaña A" leyó la paloma a las T1 y la editó offline (op en el
//      outbox con baseUpdatedAt=T1 + espejo optimista).
//   2. "Pestaña B" ya había sincronizado su edición: el servidor está
//      en T2 (mock del push responde stale-write CON su estado).
//   3. Se dispara el sync: el conflicto es VISIBLE (badge del header +
//      dead-letter con AMBOS estados en Configuración → Sincronización).
//   4. El usuario resuelve CAMPO A CAMPO: su nombre + el color del
//      servidor; la mezcla viaja como update con baseUpdatedAt=T2.
//   5. Estado final correcto: el espejo queda con los campos elegidos y
//      la entrada queda resuelta como 'merged' (auditoría).
// ============================================
import { test, expect, type Page } from '@playwright/test';
import {
  requireLocalFlowsServer,
  installFlowsMocks,
  seedWebSession,
  seedZustandStorage,
  queueResponses,
  E2E_TOKEN,
  E2E_USERS,
} from './helpers';

test.beforeAll(() => requireLocalFlowsServer());

const T1 = '2026-12-01T09:00:00.000Z'; // lectura de la "pestaña A"
const T2 = '2026-12-01T10:00:00.000Z'; // escritura del servidor ("pestaña B")
const T3 = '2026-12-01T11:00:00.000Z'; // versión final aplicada por la mezcla
const PIGEON_ID = 'e2e-pigeon-0001';

/** Fila espejo de la "pestaña A": su edición ya aplicada (optimista), leída en T1. */
const localPigeon = {
  id: PIGEON_ID,
  userId: 'e2e-user-existing',
  name: 'Editado en pestaña A',
  color: 'Gris',
  sex: 'MALE',
  role: 'CORREDOR',
  status: 'ACTIVE',
  deletedAt: null,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: T1,
};

/** Estado servidor ("pestaña B" ya sincronizó): difiere en nombre y color. */
const serverPigeon = {
  ...localPigeon,
  name: 'Editado en pestaña B',
  color: 'Azul',
  updatedAt: T2,
};

/** Inserta filas crudas en la Dexie del sync (misma BD que abre la app). */
async function seedDexie(page: Page, stores: Record<string, Record<string, unknown>[]>, clear: string[] = []): Promise<void> {
  await page.evaluate(
    async ({ stores: s, clear: c }) => {
      const openDb = (): Promise<IDBDatabase> =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('palomagest-sync');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const names = [...c, ...Object.keys(s)];
        const tx = db.transaction(names, 'readwrite');
        for (const name of c) tx.objectStore(name).clear();
        for (const [name, rows] of Object.entries(s)) {
          const store = tx.objectStore(name);
          for (const row of rows) {
            if (name === 'outbox' || name === 'dlq') store.add(row); // ++seq autoincrement
            else store.put(row);
          }
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    },
    { stores, clear }
  );
}

/** Lee filas crudas de la Dexie del sync. */
async function readDexie(page: Page, store: string): Promise<Record<string, unknown>[]> {
  return page.evaluate(
    async (storeName) => {
      const openDb = (): Promise<IDBDatabase> =>
        new Promise((resolve, reject) => {
          const req = indexedDB.open('palomagest-sync');
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => reject(req.error);
        });
      const db = await openDb();
      const rows = await new Promise<Record<string, unknown>[]>((resolve, reject) => {
        const rq = db.transaction([storeName]).objectStore(storeName).getAll();
        rq.onsuccess = () => resolve(rq.result as Record<string, unknown>[]);
        rq.onerror = () => reject(rq.error);
      });
      db.close();
      return rows;
    },
    store
  );
}

test.describe('Resolución de conflictos campo a campo (PG-04)', () => {
  test('editar en dos dispositivos → conflicto visible → mezcla campo a campo → estado final correcto', async ({ page }) => {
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

    // Contrato del push (LIFO sobre el mock base): 1er envío = conflicto
    // stale-write CON estado servidor; la MEZCLA después = aplicada.
    const pushBodies: Array<Record<string, unknown>> = [];
    await queueResponses(page, '**/api/sync/push', [
      {
        status: 200,
        body: () => ({
          results: [
            {
              clientOpId: 'e2e-op-conflict-01',
              status: 'conflict',
              reason: 'stale-write',
              error: 'El registro cambió en el servidor mientras lo editabas en otro dispositivo',
              server: { record: serverPigeon, updatedAt: T2, deleted: false },
            },
          ],
          serverTime: T2,
        }),
        onRequest: (body) => pushBodies.push(body as Record<string, unknown>),
      },
      {
        status: 200,
        body: () => ({
          results: [
            {
              clientOpId: 'e2e-op-merge-00001',
              status: 'applied',
              record: { ...serverPigeon, name: 'Editado en pestaña A', updatedAt: T3 },
            },
          ],
          serverTime: T3,
        }),
        onRequest: (body) => pushBodies.push(body as Record<string, unknown>),
      },
    ]);

    // --- Arranque en línea (la app abre su Dexie en v4) ---
    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: E2E_USERS.existing.username })).toBeVisible({
      timeout: 20_000,
    });

    // --- "Pestaña A": edición offline ya en el outbox (sello de lectura T1) ---
    await seedDexie(
      page,
      {
        pigeons: [localPigeon],
        outbox: [
          {
            clientOpId: 'e2e-op-conflict-01',
            entity: 'pigeons',
            action: 'update',
            id: PIGEON_ID,
            data: { name: 'Editado en pestaña A' },
            baseUpdatedAt: T1,
            enqueuedAt: Date.now(),
            attempts: 0,
          },
        ],
      },
      ['outbox', 'dlq']
    );

    // --- Sincronizar: el servidor responde conflicto CON su estado (T2) ---
    await page.evaluate(() => window.dispatchEvent(new Event('palomagest-sync-now')));

    // El conflicto es VISIBLE: badge persistente del header (§2.5)
    const badge = page.getByTestId('sync-conflicts-badge');
    await expect(badge).toBeVisible({ timeout: 15_000 });
    await expect(badge).toContainText('1 sin resolver');

    // La op viajó con su sello de lectura (contrato §2.2)
    expect(pushBodies.length).toBeGreaterThanOrEqual(1);
    const firstOp = (pushBodies[0].ops as Record<string, unknown>[])[0];
    expect(firstOp.baseUpdatedAt).toBe(T1);

    // --- Resolver: Configuración → Sincronización → resolutor ---
    // El wizard de onboarding solo salta si el usuario NO lo completó
    // (flag por cuenta) — se marca completado como un usuario real que ya
    // pasó por él, para llegar limpio a la pantalla de Configuración.
    await page.addInitScript(
      ([uid]) => localStorage.setItem(`palomagest-onboarding-completed:${uid}`, 'true'),
      [E2E_USERS.existing.id]
    );
    await page.goto('/?screen=configuracion', { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { name: 'Configuración' })).toBeVisible({
      timeout: 20_000,
    });
    // La sección de Sincronización vive en la pestaña "Sistema"
    await page.getByRole('button', { name: 'Sistema' }).click();
    const section = page.getByTestId('sync-dead-letter');
    await expect(section).toBeVisible({ timeout: 20_000 });

    // Desplegar la sección y ver la entrada del conflicto con AMBOS estados
    await section.getByRole('button', { name: /Revisar/ }).click();
    const row = page.getByTestId('sync-dead-letter-row-e2e-op-conflict-01');
    await expect(row).toBeVisible();

    // Abrir el diff campo a campo: nombre y color difieren (§2.5.2)
    await row.getByTestId('sync-conflict-open-diff').click();
    const diff = page.getByTestId('sync-conflict-diff');
    await expect(diff).toBeVisible();
    await expect(diff.getByTestId('sync-conflict-field-name')).toContainText('Editado en pestaña A');
    await expect(diff.getByTestId('sync-conflict-field-name')).toContainText('Editado en pestaña B');
    await expect(diff.getByTestId('sync-conflict-field-color')).toBeVisible();

    // Elección del usuario (explícita): MI nombre + el color del SERVIDOR
    await diff.getByTestId('sync-conflict-pick-name-local').click();
    await diff.getByTestId('sync-conflict-pick-color-server').click();
    await diff.getByTestId('sync-conflict-apply-merge').click();

    // La mezcla viaja como update con el token del servidor (baseUpdatedAt=T2)
    await expect(badge).toHaveCount(0, { timeout: 15_000 }); // resuelto: badge fuera
    expect(pushBodies.length).toBeGreaterThanOrEqual(2);
    const mergeOp = (pushBodies[pushBodies.length - 1].ops as Record<string, unknown>[])[0];
    expect(mergeOp.action).toBe('update');
    expect(mergeOp.baseUpdatedAt).toBe(T2);
    expect(mergeOp.data).toMatchObject({ name: 'Editado en pestaña A', color: 'Azul' });

    // --- Estado final correcto: el espejo quedó con los campos elegidos ---
    const finalPigeons = await readDexie(page, 'pigeons');
    expect(finalPigeons).toHaveLength(1);
    expect(finalPigeons[0]).toMatchObject({ id: PIGEON_ID, name: 'Editado en pestaña A', color: 'Azul' });

    // La entrada queda resuelta como 'merged' (trazabilidad de la decisión)
    const dlq = await readDexie(page, 'dlq');
    expect(dlq).toHaveLength(1);
    expect(dlq[0]).toMatchObject({ clientOpId: 'e2e-op-conflict-01', resolution: 'merged' });
    expect(dlq[0].resolvedAt).toEqual(expect.any(Number));

    // Y el outbox quedó limpio (la mezcla aplicó en el servidor)
    const outbox = await readDexie(page, 'outbox');
    expect(outbox).toHaveLength(0);
  });
});
