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
  // v4.16.0 (plan fase 2 §4): desde C1/C2 la web puede IR POR DELANTE de
  // la APK (bloques sin cambios en el shell nativo → sin release APK). El
  // endpoint es fail-closed por diseño (PG-15): si no hay release de GitHub
  // verificable para la versión desplegada, responde available:false con
  // reason — JAMÁS un apkUrl sin digest. El smoke valida el CONTRATO en
  // ambos estados (release publicado o no), no un estado concreto.
  test('GET /api/release → 200 con estructura de versión (fail-closed)', async ({ request }) => {
    const res = await request.get('/api/release');
    expect(res.status()).toBe(200);
    const body = await res.json();

    expect(body).toHaveProperty('available');
    expect(String(body.version)).toMatch(/^v?\d+\.\d+\.\d+$/);
    expect(body.currentVersion).toBeTruthy();

    if (body.available === true) {
      // Release de GitHub publicado y VERIFICABLE: URL del asset + digest
      expect(body.apkUrl).toContain('releases/download/');
      expect(body.apkSha256).toMatch(/^[0-9a-f]{64}$/);
    } else {
      // Fail-closed (PG-15): sin digest verificable no se ofrece NADA — ni
      // URL (los clientes antiguos tampoco pueden descargarlo sin verificar)
      expect(['digest-unavailable', 'digest-missing']).toContain(body.reason);
      expect(body.apkUrl).toBeNull();
      expect(body.apkSha256).toBeNull();
    }
  });

  test('GET /api/version → 200 con la versión actual', async ({ request }) => {
    const res = await request.get('/api/version');
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(String(body.version)).toMatch(/^\d+\.\d+\.\d+$/);
  });

  // v4.22.0 (plan fase 4 §B2, ítem 5): NO existe endpoint genérico en la
  // raíz de /api (no hay src/app/api/route.ts — decisión explícita del
  // informe: la superficie operativa son los endpoints nombrados). Un 404
  // aquí es el contrato correcto; un listado/redirect sería la fuga que el
  // informe pide evitar. (La compuerta estática equivalente que impide que
  // el archivo vuelva a crecer: no-generic-api-endpoint.test.ts.)
  test('GET /api raíz → 404 (no existe endpoint genérico, ítem 5)', async ({ request }) => {
    const res = await request.get('/api');
    expect(res.status()).toBe(404);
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

// ============================================
// REGRESIÓN Fase 2 (PG-12, plan fase 2 §3.4.2):
// CSP con nonce por respuesta. El rollout tiene dos fases (§3.3):
//   - report-only: la estricta (nonce + strict-dynamic) viaja como
//     Content-Security-Policy-Report-Only y la legacy sigue aplicada.
//   - enforce: la estricta es la aplicada y la legacy desaparece.
// El smoke es consciente del modo: observa (log) en report-only,
// exige en enforce.
// ============================================
test.describe('REGRESIÓN Fase 2 (PG-12): CSP con nonce', () => {
  test('la política estricta (nonce + strict-dynamic) viaja SIEMPRE en alguno de los headers', async ({ request }) => {
    const res = await request.get('/');
    const headers = res.headers();
    const applied = headers['content-security-policy'] ?? '';
    const reportOnly = headers['content-security-policy-report-only'] ?? '';

    // Siempre hay UNA política aplicada (legacy o estricta)
    expect(applied).toContain("default-src 'self'");
    expect(applied).toContain('frame-ancestors');

    // La estricta viaja en el header que corresponde al modo vigente:
    // report-only → Content-Security-Policy-Report-Only · enforce → aplicada
    const strict = reportOnly || applied;
    expect(strict).toMatch(/'nonce-[^']+'/);
    expect(strict).toContain("'strict-dynamic'");
  });

  test('en enforce: script-src SIN unsafe-inline ni orígenes de terceros (la deuda PG-12 cerrada)', async ({ request }) => {
    const res = await request.get('/');
    const headers = res.headers();
    const reportOnly = headers['content-security-policy-report-only'];

    if (reportOnly) {
      // Fase report-only del rollout (§3.3.1): la legacy sigue aplicada por
      // diseño (unsafe-inline incluido) mientras se observan violaciones.
      // El smoke NO exige aún: solo confirma que el modo es el esperado.
      test.skip(true, 'producción en fase report-only (observación §3.3.1)');
    }

    const applied = headers['content-security-policy'] ?? '';
    const scriptSrc = applied.match(/script-src ([^;]+)/)?.[1] ?? '';
    expect(scriptSrc, 'script-src sin unsafe-inline en enforce').not.toContain("'unsafe-inline'");
    expect(scriptSrc).toMatch(/'nonce-[^']+'/);
    expect(scriptSrc).toContain("'strict-dynamic'");
  });

  test('cero violaciones CSP relevantes en la ruta de humo (consola observada en ambos modos)', async ({ page }) => {
    // Los eventos securitypolicyviolation se disparan IGUAL en report-only
    // y en enforce (el navegador reporta en ambos): es la evidencia de la
    // observación (§3.3.2) y la compuerta del flip.
    const violations: string[] = [];
    await page.addInitScript(() => {
      window.addEventListener('securitypolicyviolation', (e) => {
        console.error(`CSP-VIOLATION blocked=${e.blockedURI} sample=${(e.sample || '').slice(0, 40)}`);
      });
    });
    page.on('console', (msg) => {
      if (msg.type() === 'error' && msg.text().includes('CSP-VIOLATION')) {
        violations.push(msg.text());
      }
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    // Hidratación + scripts diferidos (GIS/telegram/anti-flash ya evaluados)
    await page.waitForTimeout(4000);

    // Excepción DOCUMENTADA (§3.2, v4.16.0): el script inline de next-themes
    // (tema) queda bloqueado en enforce — el ThemeProvider es client-side y
    // no puede leer el nonce del request sin romper el export estático de la
    // APK; su lógica anti-flash se replicó en /anti-flash.js (externo, con
    // nonce, beforeInteractive): la pérdida funcional es NULA. La excepción
    // es EXACTAMENTE UNA violación inline: una segunda (script inyectado
    // real) o cualquier otra directiva (eval, dominios) sigue siendo relevante
    // y ROMPE el smoke.
    const inlineViolations = violations.filter((v) => v.includes('blocked=inline'));
    const otherViolations = violations.filter((v) => !v.includes('blocked=inline'));

    const res = await page.request.get('/');
    const isEnforce = !res.headers()['content-security-policy-report-only'];
    if (isEnforce) {
      // §3.4.2: cero violaciones relevantes con la estricta aplicada
      expect(otherViolations, `violaciones relevantes: ${otherViolations.join(' | ')}`).toEqual([]);
      expect(inlineViolations.length, `violaciones inline (next-themes documentado): ${inlineViolations.join(' | ')}`)
        .toBeLessThanOrEqual(1);
    } else {
      // Fase report-only: las violaciones se OBSERVAN (evidencia del flip) —
      // se registran en el reporte del run, sin romper el smoke diario
      console.log(
        `[CSP report-only] violaciones observadas en /: ${violations.length} total · ${inlineViolations.length} inline (next-themes) · ${otherViolations.length} relevantes`
      );
    }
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

// ============================================
// REGRESIÓN Fase 3 (PG-30): ninguna respuesta de /api/** cacheada
// por el Service Worker (la regla "apis" del default del plugin, que
// cacheaba respuestas AUTENTICADAS en Cache API, eliminada en B5)
// ============================================
test.describe('REGRESIÓN Fase 3 (PG-30): SW sin caché de /api', () => {
  test('el sw.js servido NO contiene la regla "apis" (runtime cache de /api)', async ({ request }) => {
    const res = await request.get('/sw.js');
    expect(res.status()).toBe(200);
    const sw = await res.text();

    // La regla eliminada: NetworkFirst con cacheName "apis" para TODAS
    // las GET same-origin /api/** — cacheaba respuestas autenticadas
    // que sobrevivían al logout. Su regresión sería crítica.
    // (OJO: las reglas "pages" seguras usan la NEGACIÓN
    // !pathname.startsWith("/api/") — legal, no se toca)
    expect(sw, 'cacheName "apis" regresó al sw.js').not.toMatch(/cacheName\s*:\s*["']apis["']/);
    expect(sw, 'la cláusula /api/auth/callback regresó al sw.js').not.toContain('/api/auth/callback');
    expect(sw, 'matcher POSITIVO de /api/ regresó al sw.js').not.toMatch(/!!\w+\.startsWith\(\s*["']\/api\/["']\s*\)/);

    // Las reglas seguras siguen presentes (el array explícito intacto)
    expect(sw).toContain('"pages"');
    expect(sw).toContain('"static-image-assets"');
  });
});
