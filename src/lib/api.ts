// ============================================
// API UTILS - PalomaGest
// Wrapper alrededor de fetch para manejar:
// - Headers de autenticación automáticos: cookie '__Host-' HttpOnly de
//   sesión propia (B2, plan fase 1 — web/PWA/QvaPay) y Bearer opaco
//   (token de la sesión propia) para el shell de la APK y el fallback
//   de webviews sin persistencia de cookies; Telegram canjea su
//   initData UNA vez por sesión propia (B3) y viaja con la cookie
// - Reintento único de 401 con /api/auth/refresh (rotación de la
//   cookie o migración legacy→opaco) — B2
// - Detección de Capacitor (APK) para usar URL absoluta de Vercel
//
// B6 (teardown, plan fase 1): el dual-mode terminó — el Bearer JWT
// legacy ya no autentica (solo se canjea en /api/auth/refresh) y el
// esquema custom palomagest:// se retiró.
// ============================================

import { detectPlatform } from './platform';
import { clearOnboardingFlags } from './flow';
import { getTelegramInitData } from './telegram-identity';
import { clearNativeToken, getNativeTokenSync, setNativeToken } from './native-token';

const WEB_TOKEN_KEY = 'palomagest-web-token';
const LEGACY_DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const LEGACY_DESKTOP_USER_KEY = 'palomagest-desktop-user';
export const WEB_USER_KEY = 'palomagest-web-user';

// B2 (plan fase 1): marca NO sensible de que existe una sesión por
// cookie HttpOnly. El token de esa sesión es ilegible por diseño
// (HttpOnly), pero el cliente necesita saber que HAY sesión para:
//   - detectPlatform(): distinguir 'web' de 'browser' en un navegador
//     limpio (antes contaba el token en localStorage)
//   - apiFetch(): decidir si un 401 es «sesión muerta» (reintentar con
//     refresh / limpiar) o una petición anónima sin sesión (no hacer
//     nada — F2-fix)
// El valor ('cookie') no permite autenticar nada: es solo un flag.
export const WEB_SESSION_FLAG_KEY = 'palomagest-web-session';

// ============================================
// Detección de Capacitor (APK Android)
// En Capacitor, los assets se cargan desde file:// o https://localhost
// pero las API calls deben ir a la URL de Vercel
// ============================================
function isCapacitor(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta Capacitor en window
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

// URL del backend en Vercel — se usa cuando estamos en Capacitor (APK)
// o cuando la app se sirve desde un origen distinto al backend
const API_BASE_URL = process.env.NEXT_PUBLIC_APP_URL || '';

/** Construye la URL completa de un endpoint relativo (misma regla que apiFetch). */
function buildApiUrl(url: string): string {
  const capacitor = isCapacitor();
  const platform = detectPlatform();
  if (capacitor && !url.startsWith('http') && API_BASE_URL) {
    return `${API_BASE_URL}${url}`;
  }
  if (platform === 'web' && !url.startsWith('http') && API_BASE_URL) {
    return `${API_BASE_URL}${url}`;
  }
  return url;
}

// P0-I3: timeout por defecto de apiFetch (30 s). Los callers con
// operaciones largas (upload de imágenes, sync/push con lotes)
// pasan su propio AbortSignal y quedan fuera de este límite.
const DEFAULT_TIMEOUT_MS = 30_000;

type FetchOptions = RequestInit;

function readWebToken(): string | null {
  if (typeof window === 'undefined') return null;
  // B5 (plan fase 1): en el shell de la APK el token opaco vive en el
  // almacenamiento seguro (Keystore) — la caché en memoria es lo
  // primero que se consulta; localStorage solo queda como fuente
  // legacy DURANTE la migración de un arranque con JWT viejo (B6: ese
  // JWT ya no autentica — el arranque del shell lo canjea primero).
  const native = getNativeTokenSync();
  if (native) return native;
  const token = localStorage.getItem(WEB_TOKEN_KEY);
  if (token) return token;
  const legacy = localStorage.getItem(LEGACY_DESKTOP_TOKEN_KEY);
  if (legacy) {
    localStorage.setItem(WEB_TOKEN_KEY, legacy);
    localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
    const legacyUser = localStorage.getItem(LEGACY_DESKTOP_USER_KEY);
    if (legacyUser) {
      localStorage.setItem(WEB_USER_KEY, legacyUser);
      localStorage.removeItem(LEGACY_DESKTOP_USER_KEY);
    }
    return legacy;
  }
  return null;
}

/** ¿El cliente cree tener una sesión (cookie HttpOnly o Bearer)? (B2) */
export function hasClientSession(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    // B5: el shell de la APK tiene la sesión en el storage seguro
    // (caché en memoria) — cuenta como «cliente con sesión» para el
    // manejo del 401 (F2-fix).
    !!getNativeTokenSync() ||
    !!localStorage.getItem(WEB_TOKEN_KEY) ||
    localStorage.getItem(WEB_SESSION_FLAG_KEY) === 'cookie'
  );
}

/** Marca la existencia de la sesión por cookie (flag no sensible, B2). */
export function markCookieSession(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(WEB_SESSION_FLAG_KEY, 'cookie');
  } catch {
    /* localStorage bloqueado */
  }
}

export function clearWebSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(WEB_TOKEN_KEY);
  localStorage.removeItem(WEB_USER_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_USER_KEY);
  // B2: también la marca de la sesión por cookie — tras logout/401 no
  // debe quedar ninguna huella de sesión (detectPlatform/apiFetch
  // volverían a creer que hay una).
  localStorage.removeItem(WEB_SESSION_FLAG_KEY);
  // B5 (plan fase 1): el token nativo del shell (storage seguro
  // Keystore) también se limpia en logout/401 — la caché se resetea al
  // instante y el storage seguro async best-effort (nunca bloquea el
  // logout local).
  localStorage.removeItem('palomagest-native-migrated');
  void clearNativeToken();
  // v4.2.0 (auditoría B-1): la caché de catálogos de localStorage y los
  // flags de onboarding son datos de la SESIÓN — tras un logout/cambio de
  // cuenta no deben sobrevivir (el siguiente usuario vería el catálogo y
  // los flags de onboarding del anterior).
  localStorage.removeItem('palomagest-lists-cache');
  clearOnboardingFlags();
}

// ============================================
// Sesión propia opaca (B2, plan fase 1)
// ============================================

/** Usuario tal como lo devuelven /api/auth/session y los emisores. */
export interface SessionUser {
  id: string;
  telegramId: string | null;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  tipsCompleted: boolean;
}

export interface CookieSessionProbe {
  /** ¿Hay una cookie HttpOnly de sesión válida? */
  ok: boolean;
  user?: SessionUser;
  /** Modo de sesión del servidor (B6: la cadena ya solo resuelve opaco). */
  sessionMode?: 'opaque';
}

/**
 * SONDEO de sesión por cookie (B2): GET /api/auth/session SIN Bearer y
 * SIN initData — solo lo que el navegador adjunte solo (la cookie). Es
 * la única forma que tiene el JS de saber si la cookie HttpOnly existe
 * y es válida: no se puede leer de document.cookie por diseño.
 *
 * Devuelve null en error de red (el caller decide el fallback offline);
 * { ok: false } cuando no hay cookie utilizable (401 del servidor).
 */
export async function probeCookieSession(): Promise<CookieSessionProbe | null> {
  try {
    const res = await fetch(buildApiUrl('/api/auth/session'), {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'X-Palomagest-Platform': detectPlatform() === 'qvapay' ? 'qvapay' : 'web' },
    });
    if (!res.ok) return { ok: false };
    const data = await res.json();
    return { ok: true, user: data.user, sessionMode: data.sessionMode };
  } catch {
    return null;
  }
}

/**
 * Rota/migra la sesión vía POST /api/auth/refresh (B2).
 *
 * - `transporte 'cookie'` (sin Bearer): rota la cookie actual — el
 *   servidor responde con Set-Cookie y el navegador la reemplaza.
 * - `transporte 'native'` (había Bearer): pide kind 'native' — el token
 *   opaco NUEVO llega en el body y se persiste como Bearer. Sirve para
 *   la migración legacy→opaco Y como transporte alternativo si las
 *   cookies del webview no persisten (riesgo documentado del plan §5:
 *   mismo backend, dos transportes).
 *
 * Devuelve true si la sesión quedó renovada (vale la pena reintentar
 * la petición original).
 */
export async function refreshSession(transport: 'cookie' | 'native'): Promise<boolean> {
  const init: RequestInit = {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'X-Palomagest-Platform': detectPlatform() === 'qvapay' ? 'qvapay' : 'web' },
  };
  if (transport === 'native') {
    init.headers = { ...init.headers, 'Content-Type': 'application/json' } as Record<string, string>;
    init.body = JSON.stringify({ kind: 'native' });
  }
  try {
    const res = await fetch(buildApiUrl('/api/auth/refresh'), init);
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    // Transporte nativo: el token rotado viaja en el body. En el SHELL
    // de la APK (B5) se persiste al ALMACENAMIENTO SEGURO (Keystore) —
    // localStorage ya no recibe tokens en el shell. En web/QvaPay se
    // persiste como Bearer de localStorage (comportamiento histórico:
    // fallback del webview de QvaPay / transicional en web).
    if (data?.token && typeof data.token === 'string') {
      if (isCapacitor()) {
        await setNativeToken(data.token);
      } else {
        localStorage.setItem(WEB_TOKEN_KEY, data.token);
      }
    }
    return true;
  } catch {
    return false;
  }
}

// ============================================
// CANJE INITDATA → SESIÓN (B3, plan fase 1 — PG-06)
// ============================================

/**
 * Canje de initData → sesión propia en el canal Telegram (B3).
 *
 * Al arrancar la mini-app, si no hay sesión válida y la elección de
 * identidad NO es 'logged-out', se presenta UNA vez la initData al
 * servidor (`POST /api/auth/telegram/exchange`, intent 'web') que la
 * valida y fija la cookie HttpOnly '__Host-palomagest-session' con
 * una sesión opaca rotatoria. A partir de ahí la webview viaja con
 * sesión propia: la initData deja de viajar en CADA petición y su
 * ventana (24 h desde B6) pasa a importar solo en el momento del canje.
 *
 * - Devuelve { ok: true, user } cuando el canje dejó sesión activa.
 * - { ok: false, reason } cuando la initData fue rechazada (401 del
 *   servidor con el `reason` sanitizado) — el caller decide la guía.
 * - null en error de red (offline: se reintenta en el próximo
 *   arranque; B6: ya NO hay fallback legacy por header — el usuario
 *   re-canjea al reabrir desde el bot, con initData fresca).
 */
export async function exchangeTelegramInitData(): Promise<
  { ok: true; user?: SessionUser } | { ok: false; reason?: string } | null
> {
  const initData = getTelegramInitData();
  if (!initData) return null;
  try {
    const res = await fetch(buildApiUrl('/api/auth/telegram/exchange'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        // Contexto de plataforma (mismo convenio que apiFetch): el
        // servidor lo usa para telemetría, no para autenticar.
        'X-Palomagest-Platform': 'telegram',
      },
      body: JSON.stringify({ initData, intent: 'web' }),
    });
    if (res.ok) {
      const data = await res.json().catch(() => null);
      return { ok: true, user: data?.user };
    }
    if (res.status === 401) {
      const data = await res.json().catch(() => null);
      return { ok: false, reason: data?.reason };
    }
    // 429/5xx: sin sesión nueva — el caller reintenta en el próximo
    // arranque; NO se interpreta como initData inválida.
    return null;
  } catch {
    return null; // sin red
  }
}

// ============================================
// CANJE WEB → APK POR CÓDIGO DE ENLACE (B4, plan fase 1 — PG-10)
// ============================================
//
// Flujo de retorno del login con Google al shell de la APK:
//   1. El SHELL genera un nonce aleatorio y lo guarda en su
//      localStorage (getOrCreateShellNonce — origen https://localhost).
//   2. El login con Google corre EN EL ORIGEN PÚBLICO: el webview de
//      la APK navega a accounts.google.com y vuelve al callback de
//      gestiondepalomares.cu (B6: cookie HttpOnly de B2 + eco del
//      ?shell-nonce=… + marcador #auth-return=google — SIN token en la
//      URL). El webview NO comparte localStorage con el shell: el nonce
//      le llega por la URL de ENTRADA al login (?shell-nonce=… —
//      parámetro público sin valor sensible; el servidor verifica su
//      eco con comparación timing-safe sobre los hashes).
//   3. El arranque del webview (AuthProvider, con la cookie ya válida)
//      pide UN link-code con su sesión + el nonce (POST /api/auth/link-code)
//      y navega al App Link verificado
//      https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
//      (ni el JWT ni el token opaco viajan por URL — viaja un código
//      de un solo uso de 60 s).
//   4. Android entrega la URL a la APK (assetlinks.json + autoVerify)
//      → appUrlOpen → el shell canjea code+nonce en /api/auth/exchange
//      → sesión NATIVA propia (token opaco rotatorio).
//
// B6 (teardown): el esquema custom palomagest:// se RETIRÓ (manifest y
// cliente) — tras 2 versiones de APK con dual soporte (v4.12/v4.13),
// si el link-code o el App Link fallan, la sesión queda como web en el
// webview y el usuario reintenta el login desde el shell. Ninguna
// credencial vuelve a viajar por deep link.

/** Clave del nonce del shell en localStorage (solo el shell lo escribe). */
export const SHELL_NONCE_KEY = 'palomagest-shell-nonce';

/** Parámetro de entrada que entrega el nonce al login del origen público. */
export const SHELL_NONCE_PARAM = 'shell-nonce';

/**
 * Nonce del shell de la APK (B4): lo genera/lee el SHELL (puente
 * Capacitor presente) y vive en localStorage del origen
 * https://localhost. El login del origen público lo recibe por URL
 * (param SHELL_NONCE_PARAM) para pedir el link-code; el shell lo
 * re-presenta en el canje (eco verificado por el servidor con
 * comparación timing-safe sobre los hashes).
 *
 * Base64url de 16 bytes (22 chars) — dentro del rango 8-256 de la ruta.
 */
export function getOrCreateShellNonce(): string {
  if (typeof window === 'undefined') return '';
  try {
    const existing = localStorage.getItem(SHELL_NONCE_KEY);
    if (existing) return existing;
    const bytes = new Uint8Array(16);
    (window.crypto || (window as unknown as { msCrypto?: Crypto }).msCrypto)?.getRandomValues(
      bytes
    );
    const nonce = btoa(String.fromCharCode(...bytes))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    localStorage.setItem(SHELL_NONCE_KEY, nonce);
    return nonce;
  } catch {
    return ''; // localStorage bloqueado: sin link-code
  }
}

/**
 * Lee el nonce que el shell entregó al login por la URL de entrada
 * (?shell-nonce=… — el webview de la APK NO comparte localStorage con
 * el shell). Devuelve '' si no viene (navegador normal, PWA, web):
 * sin nonce no hay link-code y la sesión queda como web.
 */
export function readShellNonceFromUrl(): string {
  if (typeof window === 'undefined') return '';
  try {
    const nonce = new URLSearchParams(window.location.search).get(SHELL_NONCE_PARAM);
    return nonce && nonce.length >= 8 && nonce.length <= 256 ? nonce : '';
  } catch {
    return '';
  }
}

/**
 * Pide un link-code con la sesión actual (cookie preferentemente) y el
 * nonce del shell (B4). Devuelve el code en claro o null (sin sesión,
 * sin nonce o error de red — la sesión queda como web en el webview).
 */
export async function requestLinkCode(nonce: string): Promise<{ code: string; expiresIn: number } | null> {
  if (!nonce) return null;
  // Bearer si existe (cookie preferida: viaja sola por credentials)
  const bearer = readWebToken();
  try {
    const res = await fetch(buildApiUrl('/api/auth/link-code'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify({ nonce }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.success && typeof data.code === 'string') {
      return { code: data.code, expiresIn: Number(data.expiresIn) || 60 };
    }
    return null;
  } catch {
    return null; // sin red: la sesión queda como web
  }
}

/**
 * Construye la URL del App Link de retorno (B4): el webview navega aquí
 * tras pedir el link-code; Android la entrega a la APK (verificada por
 * assetlinks.json) como appUrlOpen con el code (UN solo uso, 60 s) y el
 * eco del nonce. Sin token en la URL en NINGÚN caso.
 */
export function buildAuthCompleteUrl(code: string, nonce: string): string {
  // v4.22.2 (B4, hermeticidad de los flujos e2e): el origen ACTUAL del
  // webview manda cuando no hay env explícita — en producción el webview
  // corre en el propio dominio público (mismo resultado que la env), y en
  // los flujos e2e locales la navegación queda en localhost. ANTES el
  // fallback quemado a producción enviaba el CI contra
  // gestiondepalomares.cu DE VERDAD: el test competía en carrera con la
  // limpieza de query de la página real de producción (flake del job
  // e2e-flows verificado en el run del 2026-12-02).
  const base =
    process.env.NEXT_PUBLIC_APP_URL ||
    (typeof window !== 'undefined' ? window.location.origin : '') ||
    'https://gestiondepalomares.cu';
  const url = new URL('/auth/complete', base);
  url.searchParams.set('code', code);
  url.searchParams.set('nonce', nonce);
  return url.toString();
}

/**
 * Canje code+nonce → sesión NATIVA (B4, lado shell): el shell de la APK
 * llama esto al recibir el appUrlOpen con https://…/auth/complete.
 * Devuelve el token opaco (una sola vez) o null (código inválido,
 * consumido, expirado o nonce incorrecto).
 */
export async function exchangeLinkCode(
  code: string,
  nonce: string
): Promise<{ token: string; expiresAt: string } | null> {
  try {
    const res = await fetch(buildApiUrl('/api/auth/exchange'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code, nonce }),
    });
    if (!res.ok) return null;
    const data = await res.json().catch(() => null);
    if (data?.success && typeof data.token === 'string') {
      return { token: data.token, expiresAt: String(data.expiresAt) };
    }
    return null;
  } catch {
    return null; // sin red: se reintenta el login completo
  }
}

/**
 * Revoca la sesión actual en el servidor (logout, B2): la cookie se
 * expira (Set-Cookie Max-Age=0) y la fila de sesión se revoca. Fire
 * and forget: el estado local ya se limpia siempre; si esto falla
 * (offline) no hay consecuencia — la fila expira sola.
 *
 * El Bearer se lee AQUÍ, antes de que logout() limpie localStorage
 * (apiFetch es async y perdería la carrera con clearWebSession).
 */
export function revokeSessionOnServer(): void {
  if (typeof window === 'undefined') return;
  try {
    // B5: en el shell de la APK el token está en el storage seguro
    // (caché en memoria) — se lee AQUÍ antes de que clearWebSession
    // limpie también esa caché.
    const token = getNativeTokenSync() ?? localStorage.getItem(WEB_TOKEN_KEY);
    const hasCookieFlag = localStorage.getItem(WEB_SESSION_FLAG_KEY) === 'cookie';
    if (!token && !hasCookieFlag) return; // no había sesión que revocar
    void fetch(buildApiUrl('/api/auth/logout'), {
      method: 'POST',
      credentials: 'same-origin',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    }).catch(() => {
      /* offline: la fila expira sola en el servidor */
    });
  } catch {
    /* localStorage bloqueado: sin revocación remota */
  }
}

// ============================================
// Endpoints de AUTENTICACIÓN (login/emisión): su 401 NO significa
// «sesión muerta» — es credencial rechazada (F2-fix). Ninguno dispara
// el reintento con refresh ni la cascada de logout.
// ============================================
const AUTH_SESSION_ENDPOINTS = [
  '/api/auth/google',
  '/api/auth/qvapay',
  '/api/auth/telegram-link',
  '/api/auth/telegram',
  '/api/auth/telegram/exchange',
  '/api/auth/exchange',
  '/api/auth/link-code',
  '/api/auth/refresh',
  '/api/auth/logout',
  '/api/auth/revoke-tokens',
  '/api/auth/admin-check',
];

function isAuthSessionEndpoint(url: string): boolean {
  let path: string;
  try {
    path = new URL(url, 'http://local.invalid').pathname;
  } catch {
    return false;
  }
  return AUTH_SESSION_ENDPOINTS.some((p) => path === p || path.startsWith(`${p}/`));
}

export async function apiFetch(url: string, options: FetchOptions = {}) {
  // B2: el reintento con refresh se controla con este flag interno — la
  // firma pública no cambia y los callers no pueden reintentar a mano.
  return apiFetchInner(url, options, false);
}

async function apiFetchInner(url: string, options: FetchOptions, retriedAuth: boolean) {
  const platform = detectPlatform();
  const capacitor = isCapacitor();
  const headers = new Headers(options.headers || {});

  // F2-fix (2026-11-11, revisión del simulador): ¿se adjuntó sesión a
  // ESTA petición? El 401 de una llamada SIN Authorization no es
  // «tu sesión murió» — es simplemente una petición sin sesión (p. ej.
  // /api/license/status al abrir la mini-app sin login). Disparar el
  // evento palomagest-unauthorized ahí encadenaba logout() →
  // Q.close() y la mini-app se cerraba sola en cada apertura (bucle
  // cerrar↔reabrir diagnosticado en el harness del simulador).
  let sentBearer = false;

  // En Capacitor (APK), Web/PWA o mini-app QvaPay: adjuntar el token
  // de la sesión propia si existe (opaco en el shell: B5 storage
  // seguro; opaco en web/QvaPay como transporte alternativo: B6).
  // (qvapay usa el mismo Bearer que web — plan §7-F3; sin headers de Telegram)
  if (platform === 'web' || platform === 'qvapay' || capacitor) {
    const token = readWebToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
      sentBearer = true;
    }
  }

  if (platform === 'telegram') {
    // v4.6.0 (auth exclusiva por plataforma): la mini-app de Telegram
    // viaja con su SESIÓN PROPIA (cookie del canje B3). La initData se
    // sigue adjuntando como contexto del canal: desde B6 el servidor ya
    // NO la acepta para autenticar (PG-06: se canjea UNA vez en
    // /api/auth/telegram/exchange) — si la cookie no está, las llamadas
    // salen anónimas y la pantalla de identidad guía el re-canje.
    const initData = getTelegramInitData();
    if (initData) {
      headers.set('X-Telegram-Init-Data', initData);
    }
  }

  // En Capacitor (APK), las API calls van a la URL de Vercel
  // porque los assets estáticos se cargan desde file:// o localhost
  const fullUrl = buildApiUrl(url);

  // Contexto de plataforma para soporte/diagnóstico (2026-11-21, lo
  // consume /api/feedback): valor NO crítico — si un cliente viejo
  // no lo envía, el servidor asume 'web'. Capacitor se reporta como
  // 'android' porque la APK es el único shell nativo del proyecto.
  if (capacitor) {
    headers.set('X-Palomagest-Platform', 'android');
  } else {
    headers.set('X-Palomagest-Platform', platform === 'browser' ? 'web' : platform);
  }

  // P0-I3 (auditoría 2026-11-10): timeout por defecto de 30 s.
  // Antes un fetch colgado (red a medias, proxy muerto) dejaba la UI
  // esperando para siempre. Un AbortSignal.timeout corta y el caller
  // muestra su error de red habitual.
  //  - Si el caller trae su propio signal (p.ej. upload a 120 s o
  //    sync/push a 60 s), se respeta y NO se envuelve.
  //  - Con detección: navegadores viejos sin AbortSignal.timeout
  //    conservan el comportamiento histórico (sin timeout).
  let signal = options.signal ?? undefined;
  if (!signal && typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    signal = AbortSignal.timeout(DEFAULT_TIMEOUT_MS);
  }

  const response = await fetch(fullUrl, {
    ...options,
    headers,
    signal,
  });

  // ============================================
  // 401 — gestión de sesión (B2 + F2-fix + APK)
  // ============================================
  if (response.status === 401 && !isAuthSessionEndpoint(url)) {
    // ¿El cliente cree tener sesión? Con Bearer enviado, sí. Sin Bearer,
    // puede haber una cookie HttpOnly (ilegible): la marca no sensible
    // de WEB_SESSION_FLAG_KEY es lo único que permite distinguir «sesión
    // muerta» de «petición anónima» (F2-fix).
    const clientHasSession = sentBearer || hasClientSession();

    if (clientHasSession) {
      // B2: UN único reintento con rotación/migración. Solo web/qvapay
      // SIN Capacitor — el APK migra su transporte en B5 (su 401 sigue
      // siendo «sesión muerta» como hasta ahora).
      const webLike = (platform === 'web' || platform === 'qvapay') && !capacitor;
      if (webLike && !retriedAuth) {
        // Con Bearer muerto se pide 'native' (token opaco rotatorio en
        // el body: funciona aunque las cookies no persistan — webview
        // de QvaPay). Sin Bearer, la cookie rota en sitio (Set-Cookie).
        const refreshed = await refreshSession(sentBearer ? 'native' : 'cookie');
        if (refreshed) {
          return apiFetchInner(url, options, true);
        }
      }

      // Sin reintento posible (ya se reintento, falló el refresh, o es
      // APK): la sesión está muerta de verdad — limpiar y avisar.
      clearWebSession();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('palomagest-unauthorized'));
      }
    }
    // Sin sesión conocida (anónimo): el 401 no invalida nada — el
    // comportamiento F2-fix se conserva (p. ej. license/status al abrir
    // sin login, o un login fallido).
  }

  return response;
}
