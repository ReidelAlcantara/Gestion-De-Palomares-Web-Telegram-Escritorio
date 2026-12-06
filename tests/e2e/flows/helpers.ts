// ============================================
// HELPERS E2E DE FLUJOS - PalomaGest (F7)
// ============================================
// Mocks de navegador para los tests de flujo completos
// (login Google, código QvaPay, puerta de licencia, pago,
// regresión offline) contra un servidor Next LOCAL:
//
//   npm run dev                # terminal 1
//   npm run test:e2e:flows     # terminal 2
//
// Todos los endpoints /api/* se interceptan con page.route:
// el navegador JAMÁS toca las rutas reales (ni la BD Neon),
// y los asserts verifican el comportamiento del frontend real.
//
// REGLA: estos tests solo corren contra localhost (proyecto
// 'flows' de playwright.config.ts). Contra producción corre
// únicamente el proyecto 'smoke' (humo + regresión HTTP).
// ============================================
import type { Page, Route } from '@playwright/test';

/** Base URL del servidor local de flujos (independiente de BASE_URL del humo). */
export const FLOWS_BASE_URL = process.env.FLOWS_BASE_URL ?? 'http://localhost:3000';

/** Guard: aborta si alguien intenta correr los flujos fuera de local. */
export function requireLocalFlowsServer(): void {
  if (!/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(FLOWS_BASE_URL)) {
    throw new Error(
      `Los tests de FLUJOS solo pueden correr contra un servidor local (FLOWS_BASE_URL=${FLOWS_BASE_URL}). ` +
      'Contra producción/dominio público usa el proyecto "smoke".'
    );
  }
}

/** Token JWT legacy de prueba (solo representa un residuo pre-B6 en localStorage). */
export const E2E_TOKEN = 'e2e.jwt.sesion-de-prueba';

/** Credencial falsa que el stub de GIS entrega al callback de la app. */
export const E2E_GOOGLE_CREDENTIAL = 'e2e-fake-google-id-token';

/** Usuario fixture con la forma exacta de /api/auth/desktop/session. */
export interface E2EUser {
  id: string;
  telegramId: string | null;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  tipsCompleted: boolean;
}

export const E2E_USERS: Record<'existing' | 'fresh', E2EUser> = {
  /** Cuenta existente con palomar configurado → post-login va al dashboard. */
  existing: {
    id: 'e2e-user-existing',
    telegramId: 'google-e2e-sub-1',
    username: 'ReidelE2E',
    loftName: 'Palomar E2E',
    loftPhoto: null,
    location: 'La Habana',
    tipsCompleted: true,
  },
  /** Cuenta recién creada sin palomar → post-login va a Configurar Palomar. */
  fresh: {
    id: 'e2e-user-fresh',
    telegramId: null,
    username: 'NuevoE2E',
    loftName: null,
    loftPhoto: null,
    location: null,
    tipsCompleted: false,
  },
};

// ============================================
// RESPUESTAS DE /api/license/status
// ============================================
const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString();

// v4.7.0 (freemium real): escenarios del plan. 'trial'/'expired' se
// mantienen como alias de 'free' (los specs antiguos los usan; con el
// modelo sin trial ambos son simplemente el plan Free).
export type LicenseScenario = 'free' | 'trial' | 'expired' | 'premium';

/** Límites del plan Free (paridad con src/lib/freemium.ts). */
const FREE_LIMITS = {
  pigeon: 8,
  breeding: 2,
  treatment: 2,
  capture: 2,
  transaction: 2,
  marketListing: 2,
};

function licensePayload(scenario: LicenseScenario) {
  if (scenario === 'premium') {
    return {
      isPremium: true,
      plan: 'pro',
      limits: FREE_LIMITS,
      usage: { pigeon: 20, breeding: 5, treatment: 4, capture: 9, transaction: 3, marketListing: 1 },
      license: { type: 'QVAPAY', activatedAt: iso(-1), expiresAt: iso(364) },
      pendingRequest: null,
      telegramId: null,
    };
  }
  // Plan Free (incluye los alias 'trial'/'expired' del modelo antiguo):
  // gratis para siempre, registros limitados, sin trial.
  return {
    isPremium: false,
    plan: 'free',
    limits: FREE_LIMITS,
    usage: { pigeon: 3, breeding: 1, treatment: 0, capture: 1, transaction: 0, marketListing: 0 },
    license: null,
    pendingRequest: null,
    telegramId: null,
  };
}

// ============================================
// INSTALADOR DE MOCKS POR DEFECTO
// ============================================
export interface FlowsMockOptions {
  /** Respuesta de GET /api/auth/desktop/session. */
  session?: { status: number; user?: E2EUser };
  /** Escenario de GET /api/license/status. */
  license?: LicenseScenario;
  /**
   * v4.26.0: sembrar el flag «tour ya visto» para que el tour de
   * bienvenida no tape la UI (default: true, igual que un usuario
   * real que ya lo cerró). El flow propio del tour (onboarding-tour)
   * lo pone en false para probar la primera vez real — opt-out en
   * vez de borrar la clave con addInitScript, que es persistente y
   * la borraría también en las recargas de verificación.
   */
  tourSeen?: boolean;
}

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({
    status,
    contentType: 'application/json; charset=utf-8',
    body: JSON.stringify(body),
  });
}

/** Datos capturados por los mocks (para asserts de los tests). */
export interface CapturedRequests {
  authHeaders: string[];
  /** Modo de auth de cada petición capturada: 'cookie' (solo cookie de
   *  sesión, sin Bearer — modo B2), 'bearer' (Authorization) o 'none'. */
  authModes: Array<'cookie' | 'bearer' | 'none'>;
  bodies: Record<string, unknown[]>;
}

/** Cookie de sesión opaca simulada (B2): el valor nunca pasa por JS. */
export const E2E_SESSION_COOKIE = '__Host-palomagest-session';
export const E2E_OPAQUE_TOKEN = 'e2e.opaque-token-de-sesion';

/** Clasifica el modo de auth de una petición capturada (cookie vs Bearer). */
function authModeOf(headers: Record<string, string>): 'cookie' | 'bearer' | 'none' {
  const auth = headers['authorization'] ?? '';
  if (auth) return 'bearer';
  if ((headers['cookie'] ?? '').includes(`${E2E_SESSION_COOKIE}=`)) return 'cookie';
  return 'none';
}

/** ¿La petición está autenticada por cookie de sesión o Bearer? (B2) */
function hasSessionAuth(headers: Record<string, string>): boolean {
  return authModeOf(headers) !== 'none';
}

/**
 * Instala el set base de mocks /api/* de la app. Los tests registran
 * DESPUÉS rutas más específicas (qvapay-link, google, payment…) y
 * Playwright las evalúa primero (LIFO).
 */
export async function installFlowsMocks(
  page: Page,
  opts: FlowsMockOptions = {}
): Promise<CapturedRequests> {
  const captured: CapturedRequests = { authHeaders: [], authModes: [], bodies: {} };
  const session = opts.session ?? { status: 200, user: E2E_USERS.existing };
  const license = opts.license ?? 'trial';

  // El UpdateDialog muestra "Novedades de la versión" la primera vez
  // que ve la versión del servidor: se marca como vista para que no
  // tape la UI en los tests (mismo mecanismo que un usuario real que
  // ya cerró el diálogo).
  await page.addInitScript(
    () => localStorage.setItem('palomagest-version-seen', '4.2.0')
  );

  // v4.26.0: el tour de bienvenida (overlay tras la presentación) no
  // debe tapar la UI de los flows existentes — se marca como visto
  // (mismo mecanismo que un usuario real que ya lo cerró). El flag
  // es por usuario: se siembran scoped (los dos usuarios de E2E) y
  // el genérico. Con opts.tourSeen=false se omite la siembra (el
  // flow del tour prueba la primera vez real).
  if (opts.tourSeen !== false) {
    await page.addInitScript(() => {
      localStorage.setItem('palomagest-tour-completed', 'true');
      localStorage.setItem('palomagest-tour-completed:e2e-user-existing', 'true');
      localStorage.setItem('palomagest-tour-completed:e2e-user-fresh', 'true');
    });
  }

  const record = (url: string, body: unknown) => {
    const key = new URL(url).pathname;
    (captured.bodies[key] ??= []).push(body);
  };

  /** Captura headers de auth de una petición del navegador. */
  const capture = (headers: Record<string, string>) => {
    captured.authHeaders.push(headers['authorization'] ?? '');
    captured.authModes.push(authModeOf(headers));
  };

  // --- Plataformas externas: hermético y rápido. En pestaña normal
  //     ambos puentes son no-ops (sdk-sim sale si window.parent ===
  //     window; telegram-web-app define initData vacío) — abortarlos
  //     evita depender de la red hacia telegram.org/qvapay.com y
  //     reproduce el mismo estado (sin puente = plataforma web).
  await page.route('**/telegram.org/js/**', (route) => route.abort());
  await page.route('**/www.qvapay.com/miniapps/sdk-sim.js', (route) => route.abort());

  // --- Red de seguridad: cualquier endpoint /api/* sin mock específico
  //     se ABORTE a nivel de red (como una caída). Registrado PRIMERO
  //     → LIFO → solo aplica si ningún mock posterior matchea: así
  //     ninguna llamada puede llegar al servidor real (hermetismo
  //     total: el dev server nunca toca rutas /api ni la BD).
  await page.route('**/api/**', (route) => route.abort());

  // --- Sesión web (revalidación del token legacy) ---
  await page.route('**/api/auth/desktop/session', (route) => {
    const req = route.request();
    record(req.url(), null);
    capture(req.headers());
    if (session.status !== 200) {
      return json(route, session.status, { error: 'Token inválido, expirado o revocado' });
    }
    return json(route, 200, { success: true, user: session.user });
  });

  // --- Sesión propia opaca (B2): cookie '__Host-' HttpOnly o Bearer.
  //     Refleja el contrato del servidor real (B6): cookie o Bearer
  //     OPACO → 200 sessionMode 'opaque'; el Bearer legacy y la initData
  //     por header YA NO autentican → 401. Con session.status 401 se
  //     simula una sesión muerta en ambos transportes (el test "token
  //     muerto" lo cubre igual que antes).
  //     B3 (canal Telegram): el sondeo del arranque va SIN initData y
  //     SIN Bearer — solo la cookie — así que la initData NO puede
  //     autenticar el sondeo (misma semántica que probeCookieSession:
  //     solo lo que el navegador adjunta solo cuenta).
  await page.route('**/api/auth/session', (route) => {
    const req = route.request();
    record(req.url(), null);
    capture(req.headers());
    const mode = authModeOf(req.headers());
    const initDataHeader = req.headers()['x-telegram-init-data'] ?? '';
    if (initDataHeader) {
      // El sondeo NUNCA debe llevar initData (B3): si llega, la initData
      // legacy autenticaría y el canje parecería innecesario — se
      // rechaza para reflejar el contrato del probe sin credenciales.
      return json(route, 401, { error: 'Token inválido, expirado o revocado' });
    }
    if (mode === 'none') {
      return json(route, 401, { error: 'Token inválido, expirado o revocado' });
    }
    if (session.status !== 200) {
      return json(route, session.status, { error: 'Token inválido, expirado o revocado' });
    }
    return json(route, 200, {
      success: true,
      user: session.user,
      // B6: cualquier transporte autenticado es la sesión propia opaca
      sessionMode: 'opaque',
    });
  });

  // --- Perfil (LoftSetupScreen hace prefill al montarse) ---
  await page.route('**/api/settings/profile', (route) => {
    capture(route.request().headers());
    if (!hasSessionAuth(route.request().headers())) {
      return json(route, 401, { error: 'No autorizado' });
    }
    const user = session.user ?? E2E_USERS.existing;
    return json(route, 200, {
      loftName: user.loftName,
      username: user.username,
      location: user.location,
      loftPhoto: user.loftPhoto,
    });
  });

  // --- Estado de licencia ---
  await page.route('**/api/license/status', (route) => {
    record(route.request().url(), null);
    return json(route, 200, licensePayload(license));
  });

  // --- Versiones / update dialog (misma versión → sin diálogo) ---
  await page.route('**/api/version', (route) => json(route, 200, { version: '4.2.0' }));
  await page.route('**/api/release', (route) =>
    json(route, 200, {
      available: false,
      version: 'v4.2.0',
      apkUrl: 'https://github.com/ReidelAlcantara/PalomaGest-APK/releases/download/v4.2.0/app.apk',
    })
  );

  // --- Notificaciones (Header) → array vacío ---
  await page.route('**/api/notifications**', (route) => json(route, 200, []));

  // --- Dashboard ---
  await page.route('**/api/dashboard/stats', (route) =>
    json(route, 200, {
      totalPigeons: 0,
      totalBreedings: 0,
      totalCaptures: 0,
      totalTransactions: 0,
    })
  );
  await page.route('**/api/pigeons?**', (route) => json(route, 200, []));
  await page.route('**/api/captures?**', (route) => json(route, 200, []));

  // --- Sync Dexie: pull/push solo con sesión (401 si no) ---
  const pullPayload = {
    cursor: new Date().toISOString(),
    epoch: 1,
    hasMore: false,
    entities: {},
  };
  await page.route('**/api/sync/pull**', (route) => {
    capture(route.request().headers());
    if (!hasSessionAuth(route.request().headers())) {
      return json(route, 401, { error: 'No autorizado' });
    }
    return json(route, 200, pullPayload);
  });
  await page.route('**/api/sync/push', (route) => {
    capture(route.request().headers());
    if (!hasSessionAuth(route.request().headers())) {
      return json(route, 401, { error: 'No autorizado' });
    }
    return json(route, 200, { results: [] });
  });

  return captured;
}

// ============================================
// SEMILLAS DE localStorage
// ============================================
/**
 * Siembra una sesión web completa (token + usuario) ANTES de cargar la app.
 */
export async function seedWebSession(page: Page, token: string, user: E2EUser) {
  await page.addInitScript(
    ([t, u]) => {
      localStorage.setItem('palomagest-web-token', t as string);
      localStorage.setItem('palomagest-web-user', JSON.stringify(u));
    },
    [token, user]
  );
}

/**
 * Siembra una sesión por COOKIE HttpOnly (B2): se visita una ruta mockeada
 * que fija la cookie con Set-Cookie real — mismo mecanismo que producción.
 * (context.addCookies no sirve para '__Host-': Playwright/CDP asigna
 * domain y el prefijo __Host- exige el atributo Domain AUSENTE; Chromium
 * sí acepta el Set-Cookie de una respuesta real sobre localhost.) Además
 * queda la marca no sensible en localStorage que detectPlatform usa para
 * reconocer la plataforma 'web'. El token de sesión NO existe para el JS.
 */
export async function seedCookieSession(page: Page, user: E2EUser) {
  await page.route('**/e2e/seed-cookie', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/html; charset=utf-8',
      headers: {
        'Set-Cookie': `${E2E_SESSION_COOKIE}=${E2E_OPAQUE_TOKEN}; Path=/; Secure; HttpOnly; SameSite=Lax`,
      },
      body: '<html><body></body></html>',
    })
  );
  await page.goto('/e2e/seed-cookie', { waitUntil: 'domcontentloaded' });
  await page.addInitScript(
    ([u]) => {
      localStorage.setItem('palomagest-web-session', 'cookie');
      localStorage.setItem('palomagest-web-user', JSON.stringify(u));
    },
    [user]
  );
}

/**
 * Siembra el store persistido de Zustand (palomagest-storage) con
 * isPremium/isRegistered/userData — lo que la app rehidrata offline.
 */
export async function seedZustandStorage(page: Page, state: Record<string, unknown>) {
  await page.addInitScript((s) => {
    localStorage.setItem('palomagest-storage', JSON.stringify({ state: s, version: 0 }));
  }, state);
}

/**
 * Siembra el store de un usuario YA registrado con sesión (lo que
 * queda en localStorage tras un login normal): isRegistered + userData.
 * Sin esto el splash aterriza en el landing y el dashboard saluda
 * con el placeholder en vez del nombre del usuario.
 */
export async function seedRegisteredUser(page: Page, user: E2EUser) {
  await seedZustandStorage(page, {
    isRegistered: true,
    tipsCompleted: Boolean(user.tipsCompleted),
    userData: {
      loftName: user.loftName,
      username: user.username,
      loftPhoto: user.loftPhoto,
      location: user.location,
    },
  });
}

// ============================================
// STUB DE GOOGLE IDENTITY SERVICES
// ============================================
/**
 * Sirve un script falso para https://accounts.google.com/gsi/client
 * que implementa el mínimo de window.google.accounts.id que usa
 * GoogleSignInButton: initialize(config) + renderButton(parent).
 * El botón renderizado dispara config.callback({credential}) al
 * click — exactamente el contrato del GIS real (camino popup/FedCM).
 */
export async function stubGoogleIdentityServices(page: Page) {
  await page.route('**/accounts.google.com/gsi/client', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/javascript; charset=utf-8',
      body: `
(() => {
  let config = null;
  window.google = {
    accounts: {
      id: {
        initialize(c) { config = c; },
        renderButton(parent) {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.setAttribute('data-testid', 'e2e-gsi-button');
          btn.textContent = 'Continuar con Google';
          btn.style.cssText = 'width:320px;height:44px;border-radius:9999px;';
          btn.addEventListener('click', () => {
            if (config && typeof config.callback === 'function') {
              config.callback({ credential: ${JSON.stringify(E2E_GOOGLE_CREDENTIAL)} });
            }
          });
          parent.appendChild(btn);
        },
      },
    },
  };
})();
`,
    })
  );
}

// ============================================
// COLA DE RESPUESTAS (para polling/secuencias)
// ============================================
/**
 * Registra una ruta que consume las respuestas en orden; cuando se
 * agota la cola repite la última. `body` puede ser un valor o una
 * FUNCIÓN (evaluada en cada respuesta — p. ej. expiraciones relativas
 * al momento del request, no al del registro del mock). Cada
 * respuesta puede inspeccionar la request (p. ej. grabar el body).
 */
export async function queueResponses(
  page: Page,
  url: string,
  responses: Array<{
    status: number;
    body: unknown | (() => unknown);
    onRequest?: (body: unknown, url: URL) => void;
  }>
) {
  let i = 0;
  await page.route(url, (route) => {
    const req = route.request();
    let body: unknown = null;
    try {
      body = req.postDataJSON();
    } catch {
      body = req.postData();
    }
    const next = responses[Math.min(i, responses.length - 1)];
    i += 1;
    next.onRequest?.(body, new URL(req.url()));
    const payload = typeof next.body === 'function' ? (next.body as () => unknown)() : next.body;
    return json(route, next.status, payload);
  });
}
