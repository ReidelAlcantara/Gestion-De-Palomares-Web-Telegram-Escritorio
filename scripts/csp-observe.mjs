// Captura de violaciones CSP contra un BASE_URL (§3.3.2, plan fase 2)
// Uso: node csp-observe.mjs [https://gestiondepalomares.cu]
import { chromium } from '@playwright/test';

const BASE = process.argv[2] || 'https://gestiondepalomares.cu';

const browser = await chromium.launch();
const page = await browser.newPage();
const violations = [];
page.on('console', (msg) => {
  const text = msg.text();
  if (text.includes('CSP-VIOLATION')) violations.push(text);
});
await page.addInitScript(() => {
  window.addEventListener('securitypolicyviolation', (e) => {
    console.error(
      `CSP-VIOLATION blocked=${e.blockedURI} directive=${e.effectiveDirective || e.directive} disposition=${e.disposition} sample=${(e.sample || '').slice(0, 30)}`
    );
  });
});
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
await page.waitForTimeout(6000);
await browser.close();

console.log(`\n=== ${violations.length} violaciones en ${BASE}/ ===`);
const byType = {};
for (const v of violations) {
  const key = v.match(/blocked=[^ ]+/)?.[0] ?? 'other';
  byType[key] = (byType[key] ?? 0) + 1;
}
console.log('Resumen:', JSON.stringify(byType));
for (const v of [...new Set(violations)]) console.log(' ·', v);
