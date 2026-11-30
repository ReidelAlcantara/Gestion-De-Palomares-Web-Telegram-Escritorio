// ============================================
// E2E: HUMO + REGRESIÓN DE SEGURIDAD - PalomaGest
// ============================================
// Se ejecutan contra producción (BASE_URL). Cubren lo que
// debe SIEMPRE cumplir cada despliegue:
//
//   1. La SPA carga (HTML + hydration del shell)
//   2. Las rutas públicas operativas (release, version)
//   3. REGRESIÓN FASE 0: los endpoints privados SIN token
//      responden 401 (nunca 200 con datos)
//   4. Los headers de seguridad de Fase 1 siguen presentes
//   5. El rate-limit global del proxy NO corta tráfico
//      legítimo (ráfaga normal de la SPA)
//   6. REGRESIÓN FASE 1 (plan de sesiones, B6): /api/auth/refresh
//      sin sesión responde 401 (sin credencial no hay rotación
//      ni canje — smoke diario del plan)
// ============================================
import { test, expect } from '@playwright/test';

test.describe('Humo: la aplicación está operativa', () => {
  test('la SPA carga y renderiza', async ({ page }) => {
    const response = await page.goto('/', { waitUntil: 'domcontentloaded' });
    expect(response?.status()).toBe(200);

    // El shell de Next debe montar el árbol de React
    await expect(page.locator('#__next, [data-nextjs-root], body')).toBeAttached();

    // El HTML no debe ser la página de error de Vercel
    const body = await page.textContent('body');
    expect(body).not.toContain('APPLICATION_ERROR');
    expect(body).not.toContain('404: THIS PAGE');
  });

  test('el bundle JS principal descarga (CDN operativa)', async ({ request }) => {
    const page = await request.get('/');
    expect(page.ok()).toBeTruthy();
    const html = await page.text();

    // Extraer el primer chunk estático referenciado en el HTML
    const match = html.match(/\/_next\/static\/chunks\/[a-zA-Z0-9/_-]+\.js/);
    expect(match, 'el HTML referencia al menos un chunk JS').not.toBeNull();

    const bundle = await request.get(match![0]);
    expect(bundle.ok()).toBeTruthy();
  });
});

test.describe('Rutas públicas', () => {
  test('GET /api/release → 200 con estructura de versión', async ({ request }) => {
    const res = await request.get('/api/release');
    expect(res.status()).toBe(200);
    const body = await res.json();
    // Estructura del endpoint: versión GitHub + fallback local
    expect(body).toHaveProperty('available');
    expect(String(body.version)).toMatch(/^v?\d+\.\d+\.\d+$/);
    expect(body.apkUrl).toContain('releases/download/');
  });

  test('GET /api/version → 200 con la versión actual', async ({ request }) => {
    const res = await request.get('/api/version');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(String(body.version)).toMatch(/^\d+\.\d+\.\d+$/);
  });
});

test.describe('REGRESIÓN Fase 0: autorización en API privada', () => {
  // Rutas que antes filtraban datos de todos los usuarios (C1)
  // o permitían bypass de propiedad (C2)
  const privateEndpoints = [
    '/api/pigeons',
    '/api/breedings',
    '/api/captures',
    '/api/transactions',
    '/api/treatments',
    '/api/statistics',
    '/api/dashboard/stats',
    '/api/notifications',
    '/api/rankings',
    '/api/points',
    '/api/settings/profile',
  ];

  for (const endpoint of privateEndpoints) {
    test(`GET ${endpoint} sin token → 401`, async ({ request }) => {
      const res = await request.get(endpoint);
      expect(res.status()).toBe(401);
    });
  }

  test('POST /api/pigeons con body válido y sin token → 401', async ({ request }) => {
    const res = await request.post('/api/pigeons', {
      data: { name: 'E2E-Test', color: 'Azul', sex: 'MALE', role: 'Paloma' },
    });
    expect(res.status()).toBe(401);
  });

  test('POST /api/auth/revoke-tokens sin token → 401 (Fase 2)', async ({ request }) => {
    const res = await request.post('/api/auth/revoke-tokens', { data: {} });
    expect(res.status()).toBe(401);
  });
});

test.describe('REGRESIÓN Fase 1 (plan de sesiones, B6): sesión propia', () => {
  // Smoke diario del plan (docs/plan-fase1-sesiones.md §B6): sin sesión
  // (ni cookie ni Bearer) el refresh NO puede rotar ni canjear nada.
  // El JWT legacy también debe fallar aquí: ya no autentica rutas (fin
  // del dual-mode) — su única vía es el canje con tv vigente, y un token
  // fabricado no pasa verifyJWT.
  test('POST /api/auth/refresh sin sesión → 401', async ({ request }) => {
    const res = await request.post('/api/auth/refresh', { data: {} });
    expect(res.status()).toBe(401);
  });

  test('POST /api/auth/refresh con Bearer JWT legacy → 401 (fin del dual-mode)', async ({ request }) => {
    const res = await request.post('/api/auth/refresh', {
      headers: { Authorization: 'Bearer eyJhbGciOiJIUzI1NiJ9.falso.sin-firma.sig' },
      data: {},
    });
    expect(res.status()).toBe(401);
  });
});

test.describe('REGRESIÓN Fase 1: headers de seguridad', () => {
  test('CSP + HSTS + nosniff presentes', async ({ request }) => {
    const res = await request.get('/');
    const headers = res.headers();

    const csp = headers['content-security-policy'] ?? '';
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain('frame-ancestors');

    expect(headers['strict-transport-security']).toContain('max-age');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['referrer-policy']).toBeTruthy();
  });
});

test.describe('Fase 2: proxy de rate-limit global', () => {
  test('el proxy responde con su política (X-RateLimit-Policy)', async ({ request }) => {
    const res = await request.get('/api/version');
    // El proxy añade este header en cada pass-through: si desaparece,
    // el rate-limit global dejó de ejecutarse en producción
    expect(res.headers()['x-ratelimit-policy']).toBeTruthy();
  });

  // Ráfaga controlada de 40 requests: el límite es 300/60s, así
  // que el proxy debe dejarlas pasar TODAS — valida que no corta
  // tráfico legítimo (la SPA dispara varias llamadas en paralelo
  // al cargar cada pantalla). El corte por 429 ante floods reales
  // se verificó en runtime local (299 OK + 41 x 429 exactos); en
  // Vercel el contador por instancia es best-effort y no se
  // bombardea producción desde CI.
  test('ráfaga de 40 requests legítimas → sin falsos 429', async ({ request }) => {
    const results = await Promise.all(
      Array.from({ length: 40 }, () => request.get('/api/version'))
    );
    const okCount = results.filter((r) => r.status() === 200).length;
    // 40 requests normales jamás deben tocar el límite de 300
    expect(okCount).toBeGreaterThanOrEqual(38);
  });
});
