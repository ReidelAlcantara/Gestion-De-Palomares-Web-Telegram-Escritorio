// ============================================
// E2E: DAST — barrido dinámico de seguridad contra producción
// (B5, ítem 9 del informe §7, plan fase 4)
// ============================================
// Corre junto al monitoreo diario (proyecto `smoke`, job e2e del CI) y
// manual — NO en cada PR para no competir con el deploy. Cubre lo que
// el informe pedía como "pruebas dinámicas con la configuración
// equivalente a producción documentadas":
//
//   D1. Rutas sensibles no expuestas (/.env, /.git/config, prisma,
//       package.json…) → 404 SIN contenido sensible
//   D2. /api raíz → 404 (ítem 5 del informe, verificación dinámica)
//   D3. Matriz de métodos: OPTIONS/TRACE/PUT/DELETE sobre / y
//       /api/health sin comportamiento peligroso (TRACE no ecoa cuerpo)
//   D4. Cookies de sesión: los endpoints de auth en error NO setean
//       cookies; si algún set-cookie aparece, flags obligatorios
//   D5. Rate-limit (PG-14): ráfaga acotada sobre un endpoint sensible
//       → 401/429 SIN degenerar el servicio (health sigue 200)
//   D6. Headers de seguridad en TODAS las rutas públicas probadas
//       (regresión Fase 1 + CSP enforce de ítems 1-2)
//
// Pre-validado contra producción el 2026-12-02 (v4.22.2) con curl
// antes de escribir la suite: todos los contratos verificados abajo.
// ============================================
import { test, expect } from '@playwright/test';

// ============================================
// D1 — Rutas sensibles no expuestas
// ============================================
test.describe('DAST D1: rutas sensibles no expuestas', () => {
  // Cada entrada: [ruta, marcadores que NO deben aparecer en el cuerpo]
  const rutasSensibles: Array<[string, RegExp[]]> = [
    ['/.env', [/DATABASE_URL/, /AUTH_JWT_SECRET/]],
    ['/.env.local', [/DATABASE_URL/]],
    ['/.env.production', [/DATABASE_URL/]],
    ['/.git/config', [/\[core\]/, /repositoryformatversion/]],
    ['/.git/HEAD', [/ref:\s*refs\//]],
    ['/prisma/schema.prisma', [/datasource\s+db/, /generator\s+client/]],
    ['/package.json', [/"dependencies"/]],
    ['/package-lock.json', [/"lockfileVersion"/]],
    ['/server.js', [/require\(/]],
    ['/next.config.ts', [/runtimeCaching/]],
  ];

  for (const [ruta, marcadores] of rutasSensibles) {
    test(`GET ${ruta} → 404 sin contenido sensible`, async ({ request }) => {
      const res = await request.get(ruta);
      expect(res.status(), `la ruta ${ruta} no debe estar expuesta`).toBe(404);
      const cuerpo = await res.text();
      for (const marcador of marcadores) {
        expect(cuerpo, `${ruta}: el cuerpo no debe contener ${marcador}`).not.toMatch(marcador);
      }
    });
  }
});

// ============================================
// D2 — /api raíz: no existe endpoint genérico (ítem 5)
// ============================================
test.describe('DAST D2: sin endpoint genérico en /api', () => {
  test('GET /api raíz → 404 (decisión explícita del informe)', async ({ request }) => {
    const res = await request.get('/api');
    expect(res.status()).toBe(404);
  });
});

// ============================================
// D3 — Matriz de métodos sin comportamiento peligroso
// ============================================
test.describe('DAST D3: matriz de métodos sobre / y /api/health', () => {
  test('TRACE NO ecoa el cuerpo (vector de reflexión XST cerrado)', async ({ request }) => {
    const marcador = 'MARCADOR-TRACE-DAST-9f3a1';
    const res = await request.fetch('/', {
      method: 'TRACE',
      headers: { 'Content-Type': 'text/plain' },
      data: marcador,
    });
    // Next/Vercel responden 405 (Method not allowed): el verbo no se
    // procesa. Lo importante: el cuerpo del eco JAMÁS regresa.
    expect([405, 404]).toContain(res.status());
    const cuerpo = await res.text();
    expect(cuerpo, 'el cuerpo TRACE no debe ecoar el marcador').not.toContain(marcador);
  });

  test('OPTIONS responde sin exponer verbos peligrosos con cuerpo', async ({ request }) => {
    const raiz = await request.fetch('/', { method: 'OPTIONS' });
    expect([200, 204, 404, 405]).toContain(raiz.status());
    const health = await request.fetch('/api/health', { method: 'OPTIONS' });
    expect([200, 204, 404, 405]).toContain(health.status());
    // Ninguna respuesta OPTIONS debe ecoar un cuerpo arbitrario
    const marcador = 'MARCADOR-OPTIONS-DAST-7c2e';
    const eco = await request.fetch('/', {
      method: 'OPTIONS',
      headers: { 'Content-Type': 'text/plain' },
      data: marcador,
    });
    expect(await eco.text()).not.toContain(marcador);
  });

  test('PUT/DELETE no mutan nada ni revientan (respuestas acotadas)', async ({ request }) => {
    // PUT / sobre una página estática: Next renderiza (200) sin mutación
    // posible — lo que NO puede existir es un 5xx ni un cuerpo con datos.
    const put = await request.fetch('/', {
      method: 'PUT',
      headers: { 'Content-Type': 'text/plain' },
      data: 'payload-dast-put',
    });
    expect([200, 404, 405]).toContain(put.status());
    // DELETE sobre un endpoint operativo: 405 (no hay handler DELETE)
    const del = await request.fetch('/api/health', { method: 'DELETE' });
    expect([404, 405]).toContain(del.status());
    // Y el servicio sigue operando tras el barrido de verbos
    const health = await request.get('/api/health');
    expect(health.ok()).toBeTruthy();
  });
});

// ============================================
// D4 — Cookies de sesión: flags de seguridad (regresión Fase 1)
// ============================================
test.describe('DAST D4: cookies con flags de seguridad', () => {
  test('login fallido (initData inválida) → 401 SIN set-cookie', async ({ request }) => {
    const res = await request.post('/api/auth/telegram', {
      data: { initData: 'basura-dast-sin-firma' },
    });
    expect(res.status()).toBe(401);
    const setCookie = res.headers()['set-cookie'];
    expect(setCookie ?? '').toBe('');
  });

  test('si algún endpoint de auth setea cookie, lleva HttpOnly+Secure+SameSite', async ({ request }) => {
    // Sonda sobre los endpoints de sesión en estado de error: ninguno
    // debe setear cookies; si una futura regresión lo hace, los flags
    // son obligatorios (Fase 1: __Host- requiere Secure+path=/).
    const sondas = [
      () => request.post('/api/auth/refresh', { data: {} }),
      () => request.post('/api/auth/revoke-tokens', { data: {} }),
      () => request.post('/api/auth/telegram', { data: { initData: 'basura' } }),
      () => request.post('/api/auth/exchange', { data: { code: 'no-existe' } }),
    ];
    for (const sonda of sondas) {
      const res = await sonda();
      expect([401, 404, 400]).toContain(res.status());
      const setCookie = res.headers()['set-cookie'] ?? '';
      if (setCookie) {
        expect(setCookie).toContain('HttpOnly');
        expect(setCookie).toContain('Secure');
        expect(setCookie).toMatch(/SameSite=(Strict|Lax|None)/i);
      }
    }
  });
});

// ============================================
// D5 — Rate-limit: ráfaga acotada sin degenerar el servicio (PG-14)
// ============================================
test.describe('DAST D5: ráfaga de rate-limit', () => {
  test('6 POST a auth sensible → 401/429 y el servicio sigue vivo', async ({ request }) => {
    // Ráfaga acotada y corta (6): el objetivo es verificar que el
    // limitador ENCIERRA la respuesta (401 sin credenciales o 429 si
    // el presupuesto por IP corta) y que la ráfaga NO degenera nada
    // (health responde 200 después). Un taller de fuerza bruta NO
    // recibe aquí un canal utilizable.
    const codigos: number[] = [];
    for (let i = 0; i < 6; i++) {
      const res = await request.post('/api/auth/telegram', {
        data: { initData: `basura-dast-${i}` },
      });
      codigos.push(res.status());
      expect([401, 429]).toContain(res.status());
    }
    // La mayoría de la ráfaga quedó contenida en 401 (verificado contra
    // producción 2026-12-02: el presupuesto por IP de auth/telegram no
    // corta a 6 — el contrato es que JAMÁS abre un 200 con datos).
    expect(codigos.every((c) => c === 401 || c === 429)).toBeTruthy();
    // El servicio sigue operando tras la ráfaga
    const health = await request.get('/api/health');
    expect(health.status()).toBe(200);
    const body = await health.json();
    expect(body.status).toBe('ok');
  });
});

// ============================================
// D6 — Headers de seguridad en TODAS las rutas públicas
// (regresión Fase 1 + CSP enforce, ítems 1-2 del informe)
// ============================================
test.describe('DAST D6: headers de seguridad en rutas públicas', () => {
  const rutasPublicas = ['/', '/offline.html', '/manifest.json', '/api/health', '/api/version'];

  test('CSP+nonce, HSTS, nosniff y referrer-policy en cada ruta pública', async ({ request }) => {
    for (const ruta of rutasPublicas) {
      const res = await request.get(ruta);
      expect(res.status(), `la ruta pública ${ruta} debe estar operativa`).toBeLessThan(500);
      const headers = res.headers();
      const anotaciones = `ruta ${ruta}`;

      const csp = headers['content-security-policy'] ?? '';
      expect(csp, `${anotaciones}: CSP aplicada`).toContain("default-src 'self'");
      expect(csp, `${anotaciones}: CSP con nonce (PG-12 cerrado en fase 2)`).toMatch(/'nonce-[^']+'/);
      expect(csp, `${anotaciones}: CSP con strict-dynamic`).toContain("'strict-dynamic'");
      expect(csp, `${anotaciones}: script-src sin unsafe-inline`).not.toMatch(/script-src[^;]*'unsafe-inline'/);

      expect(headers['strict-transport-security'], `${anotaciones}: HSTS`).toContain('max-age');
      expect(headers['x-content-type-options'], `${anotaciones}: nosniff`).toBe('nosniff');
      expect(headers['referrer-policy'], `${anotaciones}: referrer-policy`).toBeTruthy();
    }
  });
});
