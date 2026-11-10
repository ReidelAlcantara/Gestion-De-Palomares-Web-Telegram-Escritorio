// Debug del canje de init_data en /api/auth/qvapay (dev server)
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: '/home/z/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell',
});
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
const apiCalls = [];
page.on('response', async (r) => {
  if (r.url().includes('/api/auth/qvapay')) {
    let body = '';
    try { body = (await r.text()).slice(0, 300); } catch { body = '<sin cuerpo>'; }
    apiCalls.push({ url: r.url(), status: r.status(), body });
  }
});
page.on('console', (m) => {
  if (m.type() === 'error' || m.text().includes('QVAPAY')) console.log('[console]', m.type(), m.text().slice(0, 200));
});

await page.goto('http://localhost:3311/', { waitUntil: 'domcontentloaded' });
// esperar frame
let mini;
for (let i = 0; i < 100; i++) {
  mini = page.frames().find((f) => f.url().includes('localhost:3000'));
  if (mini) { try { await mini.evaluate(() => 1); break; } catch { mini = undefined; } }
  await page.waitForTimeout(300);
}
if (!mini) { console.error('ERROR: iframe no disponible'); await browser.close(); process.exit(1); }
console.log('iframe OK:', mini.url().slice(0, 60));
await mini.evaluate(() => localStorage.clear());
await page.evaluate(() => document.getElementById('btnReload').click());
await page.waitForTimeout(8000);
const btn = mini.getByRole('button', { name: /CONTINUAR CON QVAPAY/i }).first();
await btn.click({ force: true, timeout: 8000 });
await page.getByRole('button', { name: 'Autorizar' }).click({ timeout: 8000 });
await page.waitForTimeout(8000);
const st = await mini.evaluate(() => ({
  token: !!localStorage.getItem('palomagest-web-token'),
  body: document.body.innerText.slice(0, 200),
}));
console.log('token almacenado:', st.token);
console.log('pantalla:', st.body.replace(/\n/g, ' | ').slice(0, 150));
console.log('llamadas /api/auth/qvapay:', JSON.stringify(apiCalls, null, 1));
await browser.close();
