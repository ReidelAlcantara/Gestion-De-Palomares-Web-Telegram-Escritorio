// ============================================
// CAPTURAS DE PANTALLA PARA LA GUÍA DE LA APP
// ============================================
// Estrategia (2026-11-22): el sandbox no tiene memoria para compilar
// el dev server local, así que las capturas se toman contra la app
// REAL de producción (https://gestiondepalomares.cu) con TODOS los
// endpoints /api/* interceptados y mockeados con datos demo — el
// frontend renderizado es exactamente el mismo código que verá el
// usuario. Sin tocar la BD ni la sesión real de nadie.
//
// Uso:  node scripts/capture-guide-screens.mjs
// Salida: public/guide/*.png
// ============================================
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = process.env.GUIDE_BASE_URL || 'https://gestiondepalomares.cu';
const OUT = 'public/guide';

mkdirSync(OUT, { recursive: true });

// ---------- Datos demo ----------
const palomas = [
  { id: 'p1', name: 'Campeón', color: 'Azul', breed: 'Mensajera', sex: 'M', role: 'Reproductor', photo: null, loftName: 'Palomar Demo', isActive: true, band: 'CU-2024-001', createdAt: '2024-01-15T10:00:00.000Z' },
  { id: 'p2', name: 'Estrella', color: 'Roja', breed: 'Deportiva', sex: 'H', role: 'Reproductora', photo: null, loftName: 'Palomar Demo', isActive: true, band: 'CU-2024-002', createdAt: '2024-02-20T10:00:00.000Z' },
  { id: 'p3', name: 'Rayo', color: 'Negro', breed: 'Mensajera', sex: 'M', role: 'Vuelo', photo: null, loftName: 'Palomar Demo', isActive: true, band: 'CU-2024-003', createdAt: '2024-03-10T10:00:00.000Z' },
  { id: 'p4', name: 'Luna', color: 'Blanca', breed: 'Titán', sex: 'H', role: 'Reproductora', photo: null, loftName: 'Palomar Demo', isActive: true, band: 'CU-2024-004', createdAt: '2024-04-05T10:00:00.000Z' },
];

const capturas = [
  { id: 'c1', capturerPigeonId: 'p1', capturedPigeonId: 'p2', captureDate: '2026-11-18', location: 'Palomar Norte', notes: 'Captura demo', userId: 'u1' },
  { id: 'c2', capturerPigeonId: 'p1', capturedPigeonId: 'p3', captureDate: '2026-11-20', location: 'Palomar Sur', notes: '', userId: 'u1' },
  { id: 'c3', capturerPigeonId: 'p3', capturedPigeonId: 'p2', captureDate: '2026-11-21', location: 'Palomar Este', notes: '', userId: 'u1' },
];

const breedings = [
  { id: 'b1', fatherId: 'p1', motherId: 'p2', startDate: '2026-11-01', status: 'ACTIVE', eggs: 2, hatchedChicks: 1, userId: 'u1', father: { name: 'Campeón' }, mother: { name: 'Estrella' } },
];

const tratamientos = [
  { id: 't1', name: 'Desparasitación trimestral', medication: 'Ivermectina', startDate: '2026-11-15', endDate: '2026-11-19', status: 'ACTIVE', notes: 'Todo el palomar', userId: 'u1', pigeons: [{ name: 'Campeón' }, { name: 'Rayo' }] },
];

const stats = {
  totalPigeons: 4, activeBreedings: 1, activeTreatments: 1, capturesThisMonth: 3,
  totalCaptures: 12, totalTransactions: 5, overdueHatches: 0, upcomingHatches: 1,
};

// ---------- Navegador + mocks ----------
const browser = await chromium.launch();
const page = await browser.newPage({
  viewport: { width: 390, height: 844 }, // móvil: la app es mobile-first
  deviceScaleFactor: 2,
});

// Semillas ANTES de cargar la app:
//  - sin diálogo de novedades (versión ya vista)
//  - token web presente → detectPlatform() = 'web' (si no, 'browser'
//    y el splash nunca navega al dashboard)
//  - store zustand registrado (partialize: isRegistered, userData…)
await page.addInitScript(() => {
  localStorage.setItem('palomagest-version-seen', '99.0.0');
  localStorage.setItem('palomagest-web-token', 'demo.jwt.token');
  localStorage.setItem('palomagest-storage', JSON.stringify({
    state: {
      isRegistered: true,
      tipsCompleted: true,
      userData: { username: 'Reidel', loftName: 'Palomar Demo', loftPhoto: null, location: 'La Habana' },
      isPremium: false,
    },
    version: 0,
  }));
});

// --- Red de seguridad: cualquier /api/* sin mock específico se cumple
//     con {} para no tocar el servidor real. Registrada PRIMERO → LIFO.
await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
const J = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

await page.route('**/api/auth/desktop/session', (r) => J(r, {
  success: true,
  user: { id: 'u1', telegramId: 'google-demo', username: 'Reidel', loftName: 'Palomar Demo', loftPhoto: null, location: 'La Habana', tipsCompleted: true, tokenVersion: 0 },
}));
await page.route('**/api/settings/profile', (r) => J(r, { loftName: 'Palomar Demo', username: 'Reidel', location: 'La Habana', loftPhoto: null }));
await page.route('**/api/license/status', (r) => J(r, {
  valid: true, isActive: true, type: 'TRIAL', expiresAt: '2026-12-22T00:00:00.000Z', daysRemaining: 30, canRedeem: false,
}));
await page.route('**/api/version', (r) => J(r, { version: '99.0.0' }));
await page.route('**/api/release', (r) => J(r, { available: false, version: 'v99.0.0', apkUrl: '' }));
await page.route('**/api/notifications**', (r) => J(r, []));
await page.route('**/api/dashboard/stats', (r) => J(r, stats));
await page.route('**/api/pigeons?**', (r) => J(r, palomas));
await page.route('**/api/pigeons', (r) => J(r, palomas));
await page.route('**/api/captures?**', (r) => J(r, capturas));
await page.route('**/api/captures', (r) => J(r, capturas));
await page.route('**/api/breedings?**', (r) => J(r, breedings));
await page.route('**/api/breedings', (r) => J(r, breedings));
await page.route('**/api/treatments?**', (r) => J(r, tratamientos));
await page.route('**/api/treatments', (r) => J(r, tratamientos));
await page.route('**/api/competitions', (r) => J(r, [
  { id: 'cp1', name: 'Copa de Invierno', status: 'ACTIVE', startDate: '2026-11-01', endDate: '2026-12-01', description: 'Competición demo' },
]));
await page.route('**/api/rankings**', (r) => J(r, {
  period: 'month', pointsPerCapture: 50, topPigeon: null,
  criadorRankings: [
    { rank: 1, username: 'Reidel', loftName: 'Palomar Demo', location: 'La Habana', captures: 3, points: 150, isCurrentUser: true },
    { rank: 2, username: 'Carlos', loftName: 'Colombo Rojo', location: 'Matanzas', captures: 2, points: 100, isCurrentUser: false },
  ],
  palomoRankings: [
    { rank: 1, pigeonName: 'Campeón', ownerName: 'Palomar Demo', captures: 2, points: 100, isCurrentUser: true },
    { rank: 2, pigeonName: 'Rayo', ownerName: 'Palomar Demo', captures: 1, points: 50, isCurrentUser: true },
  ],
  rankings: [],
}));
await page.route('**/api/market**', (r) => J(r, []));
await page.route('**/api/sync/pull**', (r) => J(r, { cursor: new Date().toISOString(), epoch: 1, hasMore: false, entities: {} }));
await page.route('**/api/sync/push', (r) => J(r, { results: [] }));
await page.route('**/api/points**', (r) => J(r, { points: { total: 150, fromCompetitions: 0, fromRankings: 0, redeemed: 0, available: 150 }, licenseProgress: { pointsNeeded: 500, pointsCurrent: 150, pointsRemaining: 350, progressPercent: 30, canRedeem: false }, lastAwardDate: null, transactions: [] }));
await page.route('**/api/configurable-lists**', (r) => J(r, []));

// ---------- Capturas ----------
// Primer arranque en el dominio (instala cookies/origen antes de tocar localStorage)
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }).catch(() => {});
await sleep(3000);

async function go(screen, file, extraWait = 2500) {
  await page.evaluate((s) => {
    const raw = localStorage.getItem('palomagest-store');
    const st = raw ? JSON.parse(raw) : { state: {}, version: 0 };
    // currentScreen NO se persiste (partialize) — se navega por URL:
    // los shortcuts de la PWA usan ?screen=… contra la lista blanca
    localStorage.setItem('palomagest-guide-screen', s);
  }, screen);
  await page.goto(`${BASE}/?screen=${screen}`, { waitUntil: 'networkidle' }).catch(() => {});
  await sleep(extraWait);
  await page.screenshot({ path: `${OUT}/${file}`, animations: 'disabled' });
  console.log(`✓ ${file}`);
}

await go('dashboard', 'dashboard.png');
await go('mi-palomar', 'mi-palomar.png');
await go('reproduccion', 'reproduccion.png');
await go('tratamientos', 'tratamientos.png');
await go('capturas', 'capturas.png');
await go('competiciones', 'competiciones.png');
await go('estadisticas', 'estadisticas.png');
await go('configuracion', 'configuracion.png');
await go('mi-palomar-add', 'mi-palomar-add.png', 3500);
await go('capturas-add', 'capturas-add.png', 3500);

// landing: sin sesión ni store
await page.evaluate(() => localStorage.removeItem('palomagest-store'));
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }).catch(() => {});
await sleep(2000);
await page.screenshot({ path: `${OUT}/landing.png`, animations: 'disabled' });
console.log('✓ landing.png');

// Configuración → pestaña Ayuda (la guía nueva): clic en el tab y captura
await page.goto(`${BASE}/?screen=configuracion`, { waitUntil: 'networkidle' }).catch(() => {});
await sleep(3000);
// El tab móvil Ayuda: buscar botón con texto 'Ayuda'
try {
  await page.getByText('Ayuda', { exact: true }).first().click();
  await sleep(2500);
} catch { console.log('· no se pudo clicar el tab Ayuda (continuo)'); }
await page.screenshot({ path: `${OUT}/guia-ayuda.png`, animations: 'disabled' });
console.log('✓ guia-ayuda.png');

await browser.close();
console.log('✓ capturas completas en', OUT);
