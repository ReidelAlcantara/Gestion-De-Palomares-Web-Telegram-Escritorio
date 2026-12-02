// ============================================
// CAPTURAS DE PANTALLA PARA LA GUÍA DE LA APP — v3 (formas reales)
// ============================================
// Bugs anteriores (verificados con diagnóstico en vivo):
//  v1: faltaba 'palomagest-web-user' → sin sesión → AppShell mandaba
//      a la pantalla de login «Acceso Seguro» (todas las capturas
//      idénticas mostrando el login).
//  v2: el mock de /api/license/status no traía isPremium → el gate
//      de AppShell forzaba la pantalla de licencia en todos los módulos.
//  v3: la red de seguridad '{}' hacía reventar los módulos
//      (TypeError: t.map is not a function) → ErrorBoundary idéntico
//      en todas. Las APIs de lista devuelven ARRAYS PUROS y cada
//      pantalla consume campos concretos: aquí están todos mockeados
//      con la forma exacta de la API real.
// ============================================
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const BASE = process.env.GUIDE_BASE_URL || 'https://gestiondepalomares.cu';
const OUT = 'public/guide';

mkdirSync(OUT, { recursive: true });

// Versión compilada en producción (src/lib/version.ts): igualarla +
// marcarla como vista evita el diálogo «Novedades de la versión».
const APP_VERSION_PROD = '4.3.0';

const USER_DEMO = {
  id: 'u1', telegramId: 'google-demo', username: 'Reidel',
  loftName: 'Palomar Demo', loftPhoto: null, location: 'La Habana',
  tipsCompleted: true, tokenVersion: 0,
};

// ---------- Datos demo (formas exactas de las APIs) ----------
const palomas = [
  { id: 'p1', name: 'Campeón', color: 'Azul', breed: 'Mensajera', sex: 'M', role: 'Reproductor', photo: null, band: 'CU-2024-001', isActive: true, ageMonths: 22, fatherName: null, motherName: null, createdAt: '2024-01-15T10:00:00.000Z' },
  { id: 'p2', name: 'Estrella', color: 'Roja', breed: 'Deportiva', sex: 'H', role: 'Reproductora', photo: null, band: 'CU-2024-002', isActive: true, ageMonths: 20, fatherName: null, motherName: null, createdAt: '2024-02-20T10:00:00.000Z' },
  { id: 'p3', name: 'Rayo', color: 'Negro', breed: 'Mensajera', sex: 'M', role: 'Vuelo', photo: null, band: 'CU-2024-003', isActive: true, ageMonths: 19, fatherName: 'Campeón', motherName: 'Estrella', createdAt: '2024-03-10T10:00:00.000Z' },
  { id: 'p4', name: 'Luna', color: 'Blanca', breed: 'Titán', sex: 'H', role: 'Reproductora', photo: null, band: 'CU-2024-004', isActive: true, ageMonths: 18, fatherName: null, motherName: null, createdAt: '2024-04-05T10:00:00.000Z' },
];

const capturas = [
  { id: 'c1', capturerPigeonId: 'p1', capturerPigeon: { name: 'Campeón' }, capturedPigeonId: 'p2', capturedPigeon: { name: 'Estrella' }, captureDate: '2026-11-18', location: 'Palomar Norte', notes: 'Captura demo', userId: 'u1', createdAt: '2026-11-18T15:00:00.000Z' },
  { id: 'c2', capturerPigeonId: 'p1', capturerPigeon: { name: 'Campeón' }, capturedPigeonId: 'p3', capturedPigeon: { name: 'Rayo' }, captureDate: '2026-11-20', location: 'Palomar Sur', notes: '', userId: 'u1', createdAt: '2026-11-20T16:00:00.000Z' },
  { id: 'c3', capturerPigeonId: 'p3', capturerPigeon: { name: 'Rayo' }, capturedPigeonId: 'p2', capturedPigeon: { name: 'Estrella' }, captureDate: '2026-11-21', location: 'Palomar Este', notes: '', userId: 'u1', createdAt: '2026-11-21T17:00:00.000Z' },
];

// Forma REAL de /api/breedings (visto en la ruta): male/female (no
// father/mother), state (no status), chickCount, fosters…
const breedings = [
  {
    id: 'b1',
    maleId: 'p1', femaleId: 'p2',
    male: { id: 'p1', name: 'Campeón', color: 'Azul', sex: 'M', role: 'Reproductor' },
    female: { id: 'p2', name: 'Estrella', color: 'Roja', sex: 'H', role: 'Reproductora' },
    fosterMaleId: null, fosterFemaleId: null, fosterMale: null, fosterFemale: null,
    firstEggDate: '2026-11-05T00:00:00.000Z', secondEggDate: '2026-11-07T00:00:00.000Z',
    expectedHatchDate: '2026-11-23T00:00:00.000Z',
    useFosters: false,
    state: 'ACTIVE', // la app usa 'state', no 'status'
    notes: 'Camada demo para la guía',
    failedReason: null,
    chickCount: 1,
    chicks: [{ id: 'ch1', name: 'Pichón 1', color: 'Azul', sex: 'M', role: 'Vuelo', birthDate: '2026-11-23T00:00:00.000Z', status: 'ACTIVE' }],
    createdAt: '2026-11-01T10:00:00.000Z', updatedAt: '2026-11-22T10:00:00.000Z',
  },
];

const tratamientos = [
  { id: 't1', name: 'Desparasitación trimestral', disease: 'Parásitos', medication: 'Ivermectina', dose: '0.2 ml', startDate: '2026-11-15', endDate: '2026-11-19', status: 'ACTIVE', veterinarian: null, observations: 'Todo el palomar', isAllLoft: true, progress: 60, isActive: true, pigeonCount: -1, pigeons: [], createdAt: '2026-11-15T09:00:00.000Z', updatedAt: '2026-11-15T09:00:00.000Z' },
];

const stats = {
  totalPigeons: 4, activeBreedings: 1, activeTreatments: 1, capturesThisMonth: 3,
  totalCaptures: 12, totalTransactions: 5, overdueHatches: 0, upcomingHatches: 1,
};

// ---------- Navegador + mocks ----------
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 }, // móvil: la app es mobile-first
  deviceScaleFactor: 2,
});
const page = await context.newPage();

// Semillas COMPLETAS: las tres claves que el AuthProvider exige para
// restaurar la sesión web sin pasar por el login.
await page.addInitScript(([ver, user]) => {
  localStorage.setItem('palomagest-version-seen', ver);
  localStorage.setItem('palomagest-web-token', 'demo.jwt.token');
  localStorage.setItem('palomagest-web-user', JSON.stringify(user));
  localStorage.setItem('palomagest-storage', JSON.stringify({
    state: {
      isRegistered: true, tipsCompleted: true,
      userData: { username: user.username, loftName: user.loftName, loftPhoto: null, location: user.location },
      isPremium: false,
    },
    version: 0,
  }));
  // v5-fix (causa raíz de capturas idénticas): el SW de la PWA
  // (next-pwa + skipWaiting) toma el control desde la 2ª navegación y
  // sus fetch handlers responden 401 real del servidor SIN pasar por
  // page.route → apiFetch dispara clearWebSession() → todas las
  // capturas caían al login. Con serviceWorkers:'block' la librería
  // workbox-window crashea (.waiting de undefined). Solución: stub del
  // registro que devuelve una registration falsa — la app nunca queda
  // controlada por el SW y workbox no revienta.
  if ('serviceWorker' in navigator) {
    const fakeReg = {
      waiting: null, installing: null, active: null, scope: '/',
      navigationPreload: { enable: () => Promise.resolve(), disable: () => Promise.resolve() },
      addEventListener: () => {}, removeEventListener: () => {},
      getNotifications: () => Promise.resolve([]),
      update: () => Promise.resolve(),
      unregister: () => Promise.resolve(true),
      pushManager: { getSubscription: () => Promise.resolve(null) },
    };
    navigator.serviceWorker.register = () => Promise.resolve(fakeReg);
    navigator.serviceWorker.getRegistrations = () => Promise.resolve([]);
    navigator.serviceWorker.getRegistration = () => Promise.resolve(undefined);
    navigator.serviceWorker.addEventListener = () => {};
  }
}, [APP_VERSION_PROD, USER_DEMO]);

// --- Red de seguridad: cualquier /api/* sin mock específico responde
//     array vacío (las listas hacen .map) para no reventar módulos.
//     Registrada PRIMERO → LIFO → solo aplica si nadie más matchea.
await page.route('**/api/**', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: '[]' }));
const J = (r, body) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });

// Autenticación + versión + licencia (isPremium TRUE o AppShell tapa todo)
await page.route('**/api/auth/desktop/session', (r) => J(r, { success: true, user: USER_DEMO }));
await page.route('**/api/version', (r) => J(r, { version: APP_VERSION_PROD }));
await page.route('**/api/release', (r) => J(r, { available: false, version: `v${APP_VERSION_PROD}`, apkUrl: '' }));
await page.route('**/api/license/status', (r) => J(r, {
  isPremium: true,
  license: { activatedAt: '2026-11-01T00:00:00.000Z', expiresAt: '2027-11-01T00:00:00.000Z' },
  pendingRequest: null, telegramId: 'google-demo',
  trialInfo: { isTrialActive: false, trialExpiresAt: '2026-12-22T00:00:00.000Z', trialDaysLeft: 30, isTrialExpired: false },
}));
await page.route('**/api/settings/profile', (r) => J(r, { loftName: 'Palomar Demo', username: 'Reidel', location: 'La Habana', loftPhoto: null }));
await page.route('**/api/notifications**', (r) => J(r, []));

// Dashboard
await page.route('**/api/dashboard/stats', (r) => J(r, stats));
await page.route('**/api/dashboard/activity**', (r) => J(r, []));

// Mi Palomar (lista con .map — array puro)
await page.route('**/api/pigeons?**', (r) => J(r, palomas));
await page.route('**/api/pigeons', (r) => J(r, palomas));
await page.route('**/api/pigeons/eligible**', (r) => J(r, palomas));

// Reproducción
await page.route('**/api/breedings?**', (r) => J(r, breedings));
await page.route('**/api/breedings', (r) => J(r, breedings));
await page.route('**/api/breedings/active**', (r) => J(r, breedings));

// Tratamientos (calendario: objeto {days…} o lo que consuma → [] seguro no; ver forma)
await page.route('**/api/treatments?**', (r) => J(r, tratamientos));
await page.route('**/api/treatments', (r) => J(r, tratamientos));
await page.route('**/api/treatments/calendar**', (r) => J(r, []));

// Capturas
await page.route('**/api/captures?**', (r) => J(r, capturas));
await page.route('**/api/captures', (r) => J(r, capturas));

// Competiciones (competitions: array; rankings: objeto con arrays; points: objeto)
await page.route('**/api/competitions', (r) => J(r, [
  { id: 'cp1', name: 'Copa de Invierno', status: 'ACTIVE', startDate: '2026-11-01', endDate: '2026-12-01', description: 'Competición demo', prizes: null, results: [] },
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
await page.route('**/api/points**', (r) => J(r, {
  points: { total: 150, fromCompetitions: 0, fromRankings: 0, redeemed: 0, available: 150 },
  licenseProgress: { pointsNeeded: 500, pointsCurrent: 150, pointsRemaining: 350, progressPercent: 30, canRedeem: false },
  lastAwardDate: null, transactions: [],
}));

// Resto (offline sync, mercado, listas configurables, estadísticas)
await page.route('**/api/sync/pull**', (r) => J(r, { cursor: new Date().toISOString(), epoch: 1, hasMore: false, entities: {} }));
await page.route('**/api/sync/push', (r) => J(r, { results: [] }));
await page.route('**/api/market**', (r) => J(r, []));
await page.route('**/api/configurable-lists**', (r) => J(r, []));
// Statistics: objeto con los 5 bloques (array → TypeError en la pantalla)
await page.route('**/api/statistics**', (r) => J(r, {
  pigeonStats: {
    total: 4, active: 4, inactive: 0,
    bySex: { M: 2, H: 2 },
    byRole: { Reproductor: 1, Reproductora: 2, Vuelo: 1 },
    byColor: { Azul: 1, Roja: 1, Negro: 1, Blanca: 1 },
    byBreed: { Mensajera: 2, Deportiva: 1, Titán: 1 },
  },
  breedingStats: {
    total: 3, active: 1, completed: 2, failed: 0,
    successRate: 67, avgChicksPerBreeding: 1.5,
    topPairs: [{ fatherName: 'Campeón', motherName: 'Estrella', breedings: 2, chicks: 3 }],
  },
  treatmentStats: {
    total: 4, active: 1, completed: 3,
    mostCommonDiseases: [{ name: 'Parásitos', count: 2 }, { name: 'Resfriado', count: 1 }],
    mostUsedMedications: [{ name: 'Ivermectina', count: 2 }, { name: 'Complejo B', count: 1 }],
  },
  captureStats: {
    total: 12, thisMonth: 3,
    topCaptors: [{ name: 'Campeón', count: 6 }, { name: 'Rayo', count: 4 }],
    byWeather: { 'Soleado': 7, 'Nublado': 3, 'Lluvia': 2 },
    byCapturedSex: { M: 5, H: 7 },
  },
  financialStats: {
    totalIncome: 8500, totalExpenses: 3200, netBalance: 5300,
    biggestPurchase: { value: 1200, name: 'Comida 25kg' },
    biggestSale: { value: 3000, name: 'Pichón Campeón ×1' },
    monthlyTrend: [
      { month: 'Jun', income: 1500, expense: 800 },
      { month: 'Jul', income: 2000, expense: 600 },
      { month: 'Ago', income: 1000, expense: 500 },
      { month: 'Sep', income: 2500, expense: 400 },
      { month: 'Oct', income: 0, expense: 500 },
      { month: 'Nov', income: 1500, expense: 400 },
    ],
  },
}));

// ---------- Capturas ----------
await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' }).catch(() => {});
await sleep(3000);

// Verificación: sesión autenticada y SIN pantalla de login
const estadoAuth = await page.evaluate(() => ({
  botones: [...document.querySelectorAll('button')].map(b => b.textContent?.trim().slice(0, 30)).filter(Boolean).slice(0, 6),
}));
// v4.22.2 (B4, hallazgo CodeQL js/clear-text-logging ×2): del objeto
// devuelto por page.evaluate NO se loguea NINGÚN valor derivado (ni
// textos ni conteos — todo fluye del DOM): solo mensajes CONSTANTES
// con el veredicto booleano. El conteo se fue al hallar que hasta
// estadoAuth.botones.length viaja contaminado por el análisis.
const autenticado = !estadoAuth.botones.some(t => t.includes('Entrar con QvaPay'));
if (!autenticado) {
  console.error('✗ La sesión demo NO autenticó (botón de login visible)');
  await browser.close();
  process.exit(1);
}
console.log('✓ sesión autenticada (sin botón de login)');

// Espera al texto clave del módulo (confirma que el módulo renderizó)
async function esperarModulo(textos, timeoutMs = 15000) {
  const inicio = Date.now();
  while (Date.now() - inicio < timeoutMs) {
    const encontrado = await page.evaluate((tts) => {
      const body = document.body.innerText;
      return tts.find(t => body.includes(t));
    }, textos);
    if (encontrado) return encontrado;
    await sleep(400);
  }
  return null;
}

async function go(screen, file, textosEsperados, extraWait = 1500) {
  await page.goto(`${BASE}/?screen=${screen}`, { waitUntil: 'networkidle' }).catch(() => {});
  const visto = await esperarModulo(textosEsperados);
  await sleep(extraWait);
  await page.screenshot({ path: `${OUT}/${file}`, animations: 'disabled' });
  console.log(`✓ ${file}${visto ? ` (visto: «${visto}»)` : ' ⚠️ texto NO encontrado'}`);
  return !!visto;
}

// Textos de espera VERIFICADOS contra la app real (títulos de módulo
// que siempre renderizan, sin depender de los datos demo):
const ok1 = await go('dashboard', 'dashboard.png', ['RESUMEN GLOBAL', 'ACCIONES INTELIGENTES']);
const ok2 = await go('mi-palomar', 'mi-palomar.png', ['GESTIÓN DE POBLACIÓN', 'TOTAL']);
const ok3 = await go('reproduccion', 'reproduccion.png', ['REPRODUCCIÓN', 'LINAJES', 'Campeón']);
const ok4 = await go('tratamientos', 'tratamientos.png', ['TRATAMIENTOS', 'SALUD']);
const ok5 = await go('capturas', 'capturas.png', ['CAPTURAS', 'captur']);
const ok6 = await go('competiciones', 'competiciones.png', ['COMPETICIONES', 'RANKING']);
const ok7 = await go('estadisticas', 'estadisticas.png', ['Statify', 'Alpha']);
const ok8 = await go('configuracion', 'configuracion.png', ['MI PERFIL', 'LISTAS']);
const ok9 = await go('mi-palomar-add', 'mi-palomar-add.png', ['NUEVO REGISTRO', 'PROTOCOLO', 'IDENTIDAD'], 2500);
const ok10 = await go('capturas-add', 'capturas-add.png', ['NUEVA CAPTURA', 'SEDUCTOR', 'CAPTURADO'], 2500);

// landing: sin sesión ni store
await page.evaluate(() => {
  localStorage.removeItem('palomagest-storage');
  localStorage.removeItem('palomagest-web-token');
  localStorage.removeItem('palomagest-web-user');
});
await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }).catch(() => {});
await sleep(2500);
await page.screenshot({ path: `${OUT}/landing.png`, animations: 'disabled' });
console.log('✓ landing.png');

const fallos = [ok1, ok2, ok3, ok4, ok5, ok6, ok7, ok8, ok9, ok10].filter(x => !x).length;
await context.close();
await browser.close();
console.log(fallos === 0 ? '✓ TODAS las capturas con contenido verificado del módulo' : `⚠️ ${fallos} capturas sin confirmar`);
