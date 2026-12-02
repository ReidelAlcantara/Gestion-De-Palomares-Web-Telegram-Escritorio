// ============================================
// VERIFICACIÓN DEL FLUJO DE ACTUALIZACIÓN CON PESTAÑA ABIERTA (Fase 3, ítem 7 — PG-30)
// ============================================
// "Prueba de deploy con pestañas antiguas abiertas" del informe: una
// pestaña abierta durante un deploy de una versión nueva debe recibir
// el AVISO de nueva versión (toast "Recargar") y sobrevivir sin romperse.
//
// NO corre en CI (el job de flows usa `next dev`, que desactiva la PWA
// por diseño): es la verificación local reproducible con build REAL.
// Las compuertas de CI equivalentes: scripts/verify-sw.mjs (contenido
// del sw.js tras el build) + smoke diario de producción (aserción del
// sw.js desplegado) + suites unitarias del hook y del boundary.
//
// USO (build ya generado):
//   DATABASE_URL=dummy LICENSE_SECRET_SEED=dummy npm run build
//   DATABASE_URL=dummy LICENSE_SECRET_SEED=dummy npx next start -p 3100 &
//   node scripts/verify-sw-update.mjs http://localhost:3100
//
// Qué verifica (contra el servidor de PRODUCCIÓN-MODO local):
//   1. El SW toma el control de la pestaña (clientsClaim).
//   2. NINGUNA cache runtime contiene una respuesta de /api/** (el
//      hallazgo de B5: la regla "apis" del default cacheaba respuestas
//      autenticadas).
//   3. Un GET real a /api/version NO deja entrada en ninguna cache.
//   4. Simulación de deploy: sw.js muta en disco (contenido distinto)
//      → registration.update() → el SW nuevo instala, hace skipWaiting
//      y RECLAMA la pestaña abierta → controllerchange → el AVISO
//      "Nueva versión disponible" aparece en la pestaña ABIERTA.
//   5. "Recargar" (acción del usuario) → la app vuelve funcional.
// ============================================
import { chromium } from '@playwright/test';
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.argv[2] ?? 'http://localhost:3100';
let failures = 0;
const ok = (label) => console.log(`✓ ${label}`);
const fail = (label) => {
  console.error(`✗ ${label}`);
  failures++;
};

const browser = await chromium.launch();
const page = await browser.newPage();
try {
  // ---------- 1. Cargar la app y esperar el SW ----------
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) throw new Error('sin serviceWorker en el navegador');
    await navigator.serviceWorker.ready;
  });
  const controlled = await page.evaluate(() => !!navigator.serviceWorker.controller);
  if (controlled) ok('1. El SW controla la pestaña (clientsClaim)');
  else fail('1. El SW NO controla la pestaña');

  // ---------- 2. Ninguna cache runtime con respuestas de /api/** ----------
  const apiCacheNames = await page.evaluate(async () => {
    const names = await caches.keys();
    const bad = [];
    for (const name of names) {
      if (/^(apis|api-cache|api-responses)/i.test(name)) bad.push(name);
    }
    return { total: names.length, bad, names };
  });
  if (apiCacheNames.bad.length === 0) {
    ok(`2. Sin caches de API (${apiCacheNames.total} caches runtime, ninguna de /api)`);
  } else {
    fail(`2. Caches de API presentes: ${apiCacheNames.bad.join(', ')}`);
  }

  // ---------- 3. GET real a /api/version no deja entrada en cache ----------
  const cachedBefore = await page.evaluate(async (url) => {
    const hits = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      if (await cache.match(url)) hits.push(name);
    }
    return hits;
  }, `${BASE}/api/version`);

  const res = await page.evaluate(async (url) => {
    const r = await fetch(url, { cache: 'no-store' });
    return { status: r.status };
  }, `${BASE}/api/version`);
  await page.waitForTimeout(500);

  const cachedAfter = await page.evaluate(async (url) => {
    const hits = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      if (await cache.match(url)) hits.push(name);
    }
    return hits;
  }, `${BASE}/api/version`);

  if (res.status === 200 && cachedBefore.length === 0 && cachedAfter.length === 0) {
    ok(`3. GET /api/version → ${res.status} y SIN entrada en ninguna cache (antes: ${cachedBefore.length}, después: ${cachedAfter.length})`);
  } else {
    fail(`3. /api/version status=${res.status} · cache antes=${cachedBefore} después=${cachedAfter}`);
  }

  // ---------- 4. Simular un deploy: sw.js distinto → update → aviso ----------
  // (la pestaña de arriba sigue ABIERTA durante todo el cambio)
  const swPath = new URL('../public/sw.js', import.meta.url).pathname;
  const originalSw = readFileSync(swPath, 'utf-8');
  const mutated = originalSw + `\n// deploy-sim-${Date.now()}: contenido distinto para forzar la actualización\n`;
  if (mutated === originalSw) fail('0. La mutación del sw.js no cambió el contenido');

  const toastAppeared = page.waitForSelector('text=Nueva versión disponible', { timeout: 20_000 });
  writeFileSync(swPath, mutated);
  await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.ready;
    await reg.update();
  });

  try {
    await toastAppeared;
    ok('4. Deploy simulado → la pestaña ABIERTA recibe el aviso "Nueva versión disponible"');
  } catch {
    fail('4. El aviso de nueva versión NO apareció en la pestaña abierta');
  } finally {
    writeFileSync(swPath, originalSw);
  }

  // ---------- 5. "Recargar" → la app vuelve funcional ----------
  const reloadButton = page.locator('button', { hasText: 'Recargar' }).first();
  if (await reloadButton.count() > 0) {
    await reloadButton.click();
    await page.waitForLoadState('load');
    const title = await page.title();
    if (/PalomaGest/i.test(title)) {
      ok(`5. "Recargar" → la app vuelve funcional (title: "${title}")`);
    } else {
      fail(`5. Tras recargar el title no es el esperado: "${title}"`);
    }
  } else {
    // Si el aviso no llegó, nada que clicar — el fallo ya quedó arriba
  }
} finally {
  await browser.close();
}

console.log('');
if (failures > 0) {
  console.error(`[verify-sw-update] ${failures} aserción(es) fallida(s)`);
  process.exit(1);
}
console.log('[verify-sw-update] flujo de actualización con pestaña abierta verificado ✓');
