// ============================================
// TESTS DEL PROXY DE CSP CON NONCE
// PG-12 — plan fase 2 §3.4.1 — v4.16.0
// ============================================
// Matriz de aceptación del bloque:
//   1. Nonce ÚNICO por respuesta (dos requests → nonces distintos).
//   2. Modo report-only emite AMBOS headers: la estricta como
//      Content-Security-Policy-Report-Only y la legacy (con
//      unsafe-inline) como Content-Security-Policy.
//   3. Modo enforce emite SOLO la estricta: sin Report-Only, sin
//      unsafe-inline en script-src, con nonce- y 'strict-dynamic'.
//   4. El matcher excluye los assets estáticos (_next/static,
//      _next/image, favicon.ico, imágenes).
//   5. Default fail-safe: sin CSP_MODE configurado → report-only
//      (producción jamás queda con la estricta aplicada sin observación).
//   6. El nonce viaja al REQUEST (x-nonce + CSP del request): el
//      mecanismo documentado del App Router para que Next lo estampe
//      en sus propios scripts.
//   7. Regresión PG-11 (sdk-sim): qvapay.com fuera de script-src en
//      producción (solo dev), ausente de la estricta.
//   8. Regresión del proxy existente: rate-limit y CORS siguen
//      acotados a /api (los documentos no consumen cuota).
//
// NOTA: la CSP vive en el PROXY (src/proxy.ts), no en middleware.ts:
// Next 16 deprecó la convención middleware y NO PERMITE coexistir con
// proxy.ts (el dev server muere con "Both middleware file and proxy
// file are detected" — hallazgo de la ejecución de este bloque).
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest, NextResponse } from 'next/server';
import proxy, { config } from '@/proxy';

// El proxy importa checkRateLimit (memoria) — sin efecto en documentos
vi.mock('@/lib/rate-limit', () => ({
  checkRateLimit: vi.fn(() => ({ allowed: true, remaining: 299 })),
}));

function makeRequest(path = '/'): NextRequest {
  return new NextRequest(new URL(`https://gestiondepalomares.cu${path}`));
}

/** Extrae el nonce de una política CSP ('nonce-XXXX' → XXXX). */
function nonceOf(policy: string | null): string {
  const match = policy?.match(/'nonce-([^']+)'/);
  if (!match) throw new Error(`La política no trae nonce: ${policy}`);
  return match[1];
}

beforeEach(() => {
  vi.unstubAllEnvs();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('PG-12 §3.4.1: nonce por respuesta', () => {
  it('dos requests → nonces DISTINTOS (nonce único por respuesta)', () => {
    const res1 = proxy(makeRequest());
    const res2 = proxy(makeRequest());
    const n1 = nonceOf(res1.headers.get('content-security-policy-report-only'));
    const n2 = nonceOf(res2.headers.get('content-security-policy-report-only'));
    expect(n1).not.toBe(n2);
  });

  it('el nonce viaja al REQUEST (x-nonce + CSP del request) — mecanismo del App Router', () => {
    const spy = vi.spyOn(NextResponse, 'next');
    const res = proxy(makeRequest());
    const nonce = nonceOf(res.headers.get('content-security-policy-report-only'));

    // NextResponse.next({ request: { headers } }) recibió el nonce dos veces:
    // como x-nonce (para server components) y como CSP del request (la que
    // Next parsea para estampar el nonce en SUS scripts de hidratación y
    // en los next/script beforeInteractive).
    expect(spy).toHaveBeenCalledTimes(1);
    const arg = spy.mock.calls[0][0] as { request: { headers: Headers } };
    expect(arg.request.headers.get('x-nonce')).toBe(nonce);
    expect(nonceOf(arg.request.headers.get('content-security-policy'))).toBe(nonce);
    // El request ORIGINAL no se muta (headers nuevos por respuesta)
    spy.mockRestore();
  });
});

describe('PG-12 §3.4.1: modo report-only (default)', () => {
  it('emite AMBOS headers: estricta como Report-Only + legacy como CSP aplicada', () => {
    const res = proxy(makeRequest());
    const reportOnly = res.headers.get('content-security-policy-report-only');
    const applied = res.headers.get('content-security-policy');

    // Report-Only: la estricta (nonce + strict-dynamic)
    expect(reportOnly).toContain("'strict-dynamic'");
    expect(reportOnly).toMatch(/'nonce-[^']+'/);
    expect(reportOnly).not.toContain("script-src 'self' 'unsafe-inline'");

    // Aplicada: la LEGACY de siempre — producción ni rota ni queda
    // desprotegida mientras se observan violaciones (§3.3.1)
    expect(applied).toContain("script-src 'self' 'unsafe-inline' https://telegram.org https://accounts.google.com");
    expect(applied).toContain('frame-ancestors');
  });

  it('default fail-safe: SIN CSP_MODE configurado → report-only', () => {
    // Sin vi.stubEnv: CSP_MODE ausente → JAMÁS enforce sin decisión explícita
    const res = proxy(makeRequest());
    expect(res.headers.get('content-security-policy-report-only')).toContain("'strict-dynamic'");
    expect(res.headers.get('content-security-policy')).toContain("'unsafe-inline'");
  });

  it('CSP_MODE=report-only explícito: igual que el default', () => {
    vi.stubEnv('CSP_MODE', 'report-only');
    const res = proxy(makeRequest());
    expect(res.headers.get('content-security-policy-report-only')).toContain("'strict-dynamic'");
    expect(res.headers.get('content-security-policy')).toContain("'unsafe-inline'");
  });
});

describe('PG-12 §3.4.1: modo enforce', () => {
  it('CSP_MODE=enforce → SOLO la estricta aplicada (sin Report-Only, sin unsafe-inline)', () => {
    vi.stubEnv('CSP_MODE', 'enforce');
    const res = proxy(makeRequest());
    const applied = res.headers.get('content-security-policy');

    expect(applied).toContain("'strict-dynamic'");
    expect(applied).toMatch(/'nonce-[^']+'/);
    // El script-src de la estricta NO contiene unsafe-inline (la deuda PG-12)
    expect(applied).not.toContain("'unsafe-inline' https://telegram.org");
    // La legacy desaparece del todo
    expect(res.headers.get('content-security-policy-report-only')).toBeNull();
  });

  it('enforce: la estricta conserva lo que la app necesita (form-action/frame-src de GIS, frame-ancestors)', () => {
    vi.stubEnv('CSP_MODE', 'enforce');
    vi.stubEnv('NODE_ENV', 'production');
    const res = proxy(makeRequest());
    const applied = res.headers.get('content-security-policy') ?? '';

    // Migración 1:1 de lo que rompería si faltara (validado contra el repo):
    // GIS redirect POSTea un <form> a accounts.google.com y renderiza su
    // botón en un iframe de ese origen; las mini-apps van embebidas.
    expect(applied).toContain('form-action ' + "'self' https://accounts.google.com");
    expect(applied).toContain('frame-src https://accounts.google.com');
    expect(applied).toContain("frame-ancestors 'self' https://web.telegram.org https://*.telegram.org https://www.qvapay.com");
    // En producción: upgrade-insecure-requests (todo el sitio es https)
    expect(applied).toContain('upgrade-insecure-requests');
  });

  it('CSP_REPORT_URI opcional: añade report-uri a la política', () => {
    vi.stubEnv('CSP_MODE', 'enforce');
    vi.stubEnv('CSP_REPORT_URI', 'https://gestiondepalomares.cu/api/csp-report');
    const res = proxy(makeRequest());
    expect(res.headers.get('content-security-policy')).toContain(
      'report-uri https://gestiondepalomares.cu/api/csp-report'
    );
  });
});

describe('PG-12 §3.4.1: matcher (assets estáticos fuera)', () => {
  // El matcher de Next es sintaxis path-to-regexp; para este patrón la
  // forma regex equivalente permite verificar exclusiones sin levantar
  // servidor. Lo que NO matchea el matcher NO pasa por el proxy
  // (sin CSP con nonce en assets — irrelevante para documentos).
  const matcherRegex = new RegExp(`^${config.matcher[0]}$`);

  it('excluye los assets estáticos de _next y las imágenes', () => {
    expect(matcherRegex.test('/_next/static/chunks/abc123.js')).toBe(false);
    expect(matcherRegex.test('/_next/image?url=https%3A%2F%2Fx')).toBe(false);
    expect(matcherRegex.test('/favicon.ico')).toBe(false);
    expect(matcherRegex.test('/icons/icon-192.png')).toBe(false);
    expect(matcherRegex.test('/guide/dashboard.jpeg')).toBe(false);
  });

  it('cubre los DOCUMENTOS (HTML y rutas de API)', () => {
    expect(matcherRegex.test('/')).toBe(true);
    expect(matcherRegex.test('/?screen=configuracion')).toBe(true);
    expect(matcherRegex.test('/auth/complete?code=x&nonce=y')).toBe(true);
    expect(matcherRegex.test('/api/sync/push')).toBe(true);
    expect(matcherRegex.test('/manifest.json')).toBe(true);
    expect(matcherRegex.test('/p/token-compartido-abc')).toBe(true);
  });
});

describe('PG-12 §3.4.1: regresión sdk-sim (PG-11) — qvapay.com', () => {
  it('producción: qvapay.com FUERA de script-src en la legacy (solo dev) y ausente de la estricta', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const res = proxy(makeRequest());

    // Legacy (aplicada en report-only): el script-src de producción nunca
    // listó qvapay.com (PG-11, v4.9.0) — el sdk-sim solo se carga en dev
    const applied = res.headers.get('content-security-policy') ?? '';
    const scriptSrcLegacy = applied.match(/script-src ([^;]+)/)?.[1] ?? '';
    expect(scriptSrcLegacy).not.toContain('qvapay.com');

    // Estricta: sin orígenes concretos de terceros en script-src (solo
    // nonce + strict-dynamic + https: como fallback de navegadores viejos,
    // que con strict-dynamic se IGNORA en navegadores modernos)
    const reportOnly = res.headers.get('content-security-policy-report-only') ?? '';
    const scriptSrcStrict = reportOnly.match(/script-src ([^;]+)/)?.[1] ?? '';
    expect(scriptSrcStrict).not.toContain('qvapay.com');
    expect(scriptSrcStrict).not.toContain('telegram.org');
  });

  it('dev: la legacy lista qvapay.com en script-src (sdk-sim del simulador)', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const res = proxy(makeRequest());
    const applied = res.headers.get('content-security-policy') ?? '';
    expect(applied).toContain('https://www.qvapay.com');
    // Y el frame-ancestors local del harness del simulador
    expect(applied).toContain('http://localhost:3311');
  });

  it('dev: upgrade-insecure-requests NO se añade (el dev server es http://localhost)', () => {
    vi.stubEnv('NODE_ENV', 'development');
    const res = proxy(makeRequest());
    expect(res.headers.get('content-security-policy-report-only')).not.toContain('upgrade-insecure-requests');
  });
});

describe('PG-12: regresión del proxy existente (rate-limit/CORS acotados a /api)', () => {
  it('un DOCUMENTO no consume cuota (sin X-RateLimit-Policy ni CORS)', () => {
    const res = proxy(makeRequest('/'));
    expect(res.headers.get('x-ratelimit-policy')).toBeNull();
    expect(res.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('una ruta /api conserva la política de cuota documentada', () => {
    const res = proxy(makeRequest('/api/sync/push'));
    expect(res.headers.get('x-ratelimit-policy')).toBe('300/60s');
  });

  it('una ruta /api CON ORIGEN permitido recibe headers CORS (allowlist intacta)', () => {
    const req = new NextRequest(new URL('https://gestiondepalomares.cu/api/sync/push'), {
      headers: { origin: 'https://localhost' }, // APK Capacitor (allowlist)
    });
    const res = proxy(req);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    expect(res.headers.get('x-ratelimit-policy')).toBe('300/60s');
    // Y también lleva la CSP (el header en JSON es inofensivo)
    expect(res.headers.get('content-security-policy')).toContain('frame-ancestors');
  });

  it('preflight OPTIONS de origen NO permitido → 403 (sin cambios)', () => {
    const req = new NextRequest(new URL('https://gestiondepalomares.cu/api/pigeons'), {
      method: 'OPTIONS',
      headers: { origin: 'https://malicioso.example.com' },
    });
    const res = proxy(req);
    expect(res.status).toBe(403);
  });
});

describe('v4.25.1 — fix auth APK: preflight CORS del shell nativo (https://localhost)', () => {
  // El WebView de la APK llama a la API CROSS-ORIGIN (origen https://localhost
  // → gestiondepalomares.cu): cada apiFetch dispara un preflight OPTIONS y el
  // navegador exige que TODA cabecera del cliente figure en Allow-Headers.
  // X-Palomagest-Platform faltaba de la lista (v4.8.1..v4.25.0) → el WebView
  // rechazaba el preflight → login con Telegram (start/polling) y cierre del
  // login con Google (validación de sesión tras el App Link) rotos en la APK.

  it('preflight desde https://localhost: TODAS las cabeceras del cliente permitidas', () => {
    const req = new NextRequest(new URL('https://gestiondepalomares.cu/api/auth/telegram-link/start'), {
      method: 'OPTIONS',
      headers: {
        origin: 'https://localhost', // APK Capacitor
        'access-control-request-method': 'POST',
        // Lo EXACTO que pide el WebView al preflight de un apiFetch
        'access-control-request-headers': 'authorization, content-type, x-palomagest-platform',
      },
    });
    const res = proxy(req);
    expect(res.status).toBe(204);
    expect(res.headers.get('access-control-allow-origin')).toBe('https://localhost');
    const allowed = (res.headers.get('access-control-allow-headers') ?? '')
      .toLowerCase()
      .split(',')
      .map((h) => h.trim());
    // Regla CORS: cada cabecera solicitada debe estar en la lista (o *)
    for (const requested of ['authorization', 'content-type', 'x-palomagest-platform']) {
      expect(allowed).toContain(requested);
    }
  });

  it('PARIDAD cliente ↔ CORS: todo header que apiFetch envía está en Allow-Headers', async () => {
    // Contrato compartido: la lista de cabeceras que el cliente envía vive
    // exportada en el proxy (CLIENT_SENT_HEADERS). Si apiFetch gana una
    // cabecera nueva, este test obliga a ampliar CORS_HEADERS a la vez.
    const { CLIENT_SENT_HEADERS } = await import('@/proxy');
    const req = new NextRequest(new URL('https://gestiondepalomares.cu/api/sync/push'), {
      headers: { origin: 'https://localhost' }, // APK Capacitor (allowlist)
    });
    const res = proxy(req);
    const allowed = (res.headers.get('access-control-allow-headers') ?? '')
      .toLowerCase()
      .split(',')
      .map((h) => h.trim());
    for (const header of CLIENT_SENT_HEADERS) {
      expect(allowed).toContain(header.toLowerCase());
    }
  });
});
