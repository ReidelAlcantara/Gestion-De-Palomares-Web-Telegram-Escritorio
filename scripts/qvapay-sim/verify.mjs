// Verificación E2E del harness del simulador QvaPay (sesión F2-fix)
// Uso: node scripts/qvapay-sim/verify.mjs [escenario]
// Escenarios: clean | stale-token | login | flicker | all (default)
import { chromium } from 'playwright';

const HARNESS = 'http://localhost:3311/';
const scenario = process.argv[2] || 'all';
const results = [];
const log = (name, ok, detail) => {
  results.push({ name, ok, detail });
  console.log(`${ok ? '✅' : '❌'} ${name}${detail ? ' — ' + detail : ''}`);
};

const browser = await chromium.launch({
  executablePath: '/home/z/.cache/ms-playwright/chromium_headless_shell-1200/chrome-headless-shell-linux64/chrome-headless-shell',
});
const page = await browser.newPage({ viewport: { width: 1400, height: 950 } });
await page.goto(HARNESS, { waitUntil: 'domcontentloaded' });

// Esperar a que el iframe de la mini-app (localhost:3000) exista y cargue
async function waitMiniFrame(timeoutMs = 30000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const f = page.frames().find((fr) => fr.url().includes('localhost:3000'));
    if (f) {
      try { await f.evaluate(() => 1); return f; } catch { /* aún cargando */ }
    }
    await page.waitForTimeout(300);
  }
  throw new Error('iframe de la mini-app no disponible en ' + timeoutMs + 'ms');
}

// Frame de la mini-app (localhost:3000)
const miniFrame = () => page.frames().find((f) => f.url().includes('localhost:3000'));
const mini = await waitMiniFrame();

async function reloadMini() {
  await page.evaluate(() => document.getElementById('btnReload').click());
  await page.waitForTimeout(1500);
}
async function harnessState() {
  return page.evaluate(() => ({
    cycles: Number(document.getElementById('stCycles').textContent),
    closed: document.getElementById('phone').className.includes('closed'),
    ready: document.getElementById('stReady').textContent,
  }));
}
async function harnessLog(n = 30) {
  return page.evaluate((k) =>
    document.getElementById('log').innerText.split('\n').slice(-k).join('\n'), n);
}

// ---------- Escenario 1: arranque limpio ----------
if (scenario === 'clean' || scenario === 'all') {
  await miniFrame().evaluate(() => localStorage.clear());
  await reloadMini();
  await page.waitForTimeout(9000); // splash 3s + decisiones
  const st = await harnessState();
  log('clean: la mini-app NO se cierra sola', st.cycles === 0 && !st.closed, `cycles=${st.cycles} closed=${st.closed}`);
  const screenText = await miniFrame().evaluate(() => document.body.innerText.slice(0, 300));
  const hasQvaPayLogin = /CONTINUAR CON QVAPAY/i.test(screenText);
  const hasGoogle = /google/i.test(screenText);
  log('clean: pantalla de cuenta SOLO con login QvaPay', hasQvaPayLogin && !hasGoogle, `google=${hasGoogle}`);
  const hasUpdateDialog = /NOVEDADES DE ESTA VERSIÓN|ACTUALIZAR AHORA/i.test(screenText);
  log('clean: sin dialog de novedades sobre la pantalla', !hasUpdateDialog);
}

// ---------- Escenario 2: token caduco ----------
if (scenario === 'stale-token' || scenario === 'all') {
  await miniFrame().evaluate(() => {
    localStorage.setItem('palomagest-web-token', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzdGFsZSJ9.invalid-signature');
    localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'c715a5d7-7f23-4d97-a722-785c1104ca52', telegramId: null, username: 'reidel', loftName: 'Mi Palomar', loftPhoto: null, location: null, tipsCompleted: true }));
  });
  await reloadMini();
  await page.waitForTimeout(9000);
  const st = await harnessState();
  log('stale-token: la mini-app NO se cierra (sin bucle abrir/cerrar)', st.cycles === 0 && !st.closed, `cycles=${st.cycles} closed=${st.closed}`);
  const screenText = await miniFrame().evaluate(() => document.body.innerText.slice(0, 300));
  log('stale-token: cae en el login de QvaPay (no pantalla muerta)', /CONTINUAR CON QVAPAY|CREAR CUENTA/i.test(screenText), screenText.slice(0, 60).replace(/\n/g, ' '));
}

// ---------- Escenario 3: login completo ----------
if (scenario === 'login' || scenario === 'all') {
  // Estado limpio
  await miniFrame().evaluate(() => localStorage.clear());
  await reloadMini();
  await page.waitForTimeout(8000);
  // Pulsar CONTINUAR CON QVAPAY dentro del frame
  const btn = miniFrame().getByText(/CONTINUAR CON QVAPAY/i).first();
  await btn.click({ timeout: 8000, force: true }).catch(async () => {
    // reintento por rol
    await miniFrame().getByRole('button', { name: /CONTINUAR CON QVAPAY/i }).first().click({ force: true, timeout: 8000 });
  });
  // La hoja del contenedor pide autorizar
  await page.getByRole('button', { name: 'Autorizar' }).click({ timeout: 8000 });
  await page.waitForTimeout(10000);
  const st = await harnessState();
  log('login: la mini-app no se cierra tras autenticar', !st.closed, `cycles=${st.cycles}`);
  const inside = miniFrame().evaluate(() => ({
    token: !!localStorage.getItem('palomagest-web-token'),
    body: document.body.innerText.slice(0, 400),
  }));
  const r = await inside;
  log('login: JWT almacenado', r.token);
  const onRegister = /CREAR CUENTA/i.test(r.body) && !/Mi Palomar|Dashboard|Buen[oa]s/i.test(r.body);
  log('login: supera la pantalla de cuenta (dashboard u onboarding)', !onRegister, r.body.slice(0, 80).replace(/\n/g, ' '));
}

// ---------- Escenario 4: parpadeo ----------
if (scenario === 'flicker' || scenario === 'all') {
  // Con sesión viva (resultado del login), navegar 3 pantallas y medir
  // cambios de subtítulo en el log (cada set de subtítulo ≈ un cambio
  // de pantalla). Un parpadeo real = muchos sets en pocos segundos.
  const before = await harnessLog(60);
  const t0 = Date.now();
  await page.waitForTimeout(8000);
  const after = await harnessLog(60);
  const sets = (after.match(/ui\.header\.set/g) || []).length - (before.match(/ui\.header\.set/g) || []).length;
  log('flicker: sin cambios de pantalla en reposo (8 s)', sets <= 2, `header.set en 8s = ${sets}`);
}

console.log('\n— Resumen:', results.filter((r) => r.ok).length + '/' + results.length, 'verificaciones OK');
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
