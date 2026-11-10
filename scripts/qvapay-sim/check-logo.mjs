// Verificación del logo/imágenes dentro de la mini-app en el simulador
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: '/home/z/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell',
});
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
await page.goto('http://localhost:3311/', { waitUntil: 'domcontentloaded' });
let mini;
for (let i = 0; i < 100; i++) {
  mini = page.frames().find((f) => f.url().includes('localhost:3000'));
  if (mini) { try { await mini.evaluate(() => 1); break; } catch { mini = undefined; } }
  await page.waitForTimeout(300);
}
if (!mini) { console.error('iframe no disponible'); process.exit(1); }

// Pantalla splash: revisar el <img> del icono durante los primeros 3 s
const splash = await mini.evaluate(() => new Promise((res) => {
  const t0 = Date.now();
  const check = () => {
    const img = document.querySelector('img[src*="icon-512"]');
    if (img) {
      res({
        found: true,
        src: img.getAttribute('src'),
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        rendered: { w: Math.round(img.getBoundingClientRect().width), h: Math.round(img.getBoundingClientRect().height) },
        complete: img.complete,
      });
    } else if (Date.now() - t0 > 4000) {
      res({ found: false });
    } else setTimeout(check, 200);
  };
  check();
}));
console.log('splash icon:', JSON.stringify(splash));

// Pantalla actual (tras el arranque): todas las imágenes visibles
await page.waitForTimeout(6000);
const imgs = await mini.evaluate(() =>
  Array.from(document.querySelectorAll('img')).map((i) => ({
    src: (i.getAttribute('src') || '').slice(0, 60),
    ok: i.complete && i.naturalWidth > 0,
    natural: i.naturalWidth + 'x' + i.naturalHeight,
    rendered: Math.round(i.getBoundingClientRect().width) + 'x' + Math.round(i.getBoundingClientRect().height),
    visible: i.getBoundingClientRect().width > 0 && getComputedStyle(i).visibility !== 'hidden',
  })),
);
console.log('imágenes en pantalla:', JSON.stringify(imgs, null, 1));

// Captura del teléfono para el registro
await page.evaluate(() => document.getElementById('phone').scrollIntoView());
await page.screenshot({ path: '/tmp/verify-logo.png' });
console.log('captura: /tmp/verify-logo.png');
await browser.close();
