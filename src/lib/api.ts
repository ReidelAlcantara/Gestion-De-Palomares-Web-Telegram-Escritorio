// ============================================
// API UTILS - PalomaGest
// Wrapper alrededor de fetch para manejar:
// - Headers de autenticación automáticos (JWT para Web/PWA/Capacitor/
//   mini-app QvaPay y Telegram con identidad QvaPay — F6)
// - Headers de Telegram (initData) cuando la identidad del canal es
//   la de Telegram (comportamiento histórico)
// - Detección de Capacitor (APK) para usar URL absoluta de Vercel
// ============================================

import { detectPlatform } from './platform';
import { clearOnboardingFlags } from './flow';
import { getTelegramIdentityChoice, telegramIdentityUsesJwt, getTelegramInitData } from './telegram-identity';

const WEB_TOKEN_KEY = 'palomagest-web-token';
const LEGACY_DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
const LEGACY_DESKTOP_USER_KEY = 'palomagest-desktop-user';
export const WEB_USER_KEY = 'palomagest-web-user';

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

// P0-I3: timeout por defecto de apiFetch (30 s). Los callers con
// operaciones largas (upload de imágenes, sync/push con lotes)
// pasan su propio AbortSignal y quedan fuera de este límite.
const DEFAULT_TIMEOUT_MS = 30_000;

type FetchOptions = RequestInit;

function readWebToken(): string | null {
  if (typeof window === 'undefined') return null;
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

export function clearWebSession(): void {
  if (typeof window === 'undefined') return;
  localStorage.removeItem(WEB_TOKEN_KEY);
  localStorage.removeItem(WEB_USER_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
  localStorage.removeItem(LEGACY_DESKTOP_USER_KEY);
  // v4.2.0 (auditoría B-1): la caché de catálogos de localStorage y los
  // flags de onboarding son datos de la SESIÓN — tras un logout/cambio de
  // cuenta no deben sobrevivir (el siguiente usuario vería el catálogo y
  // los flags de onboarding del anterior).
  localStorage.removeItem('palomagest-lists-cache');
  clearOnboardingFlags();
}

export async function apiFetch(url: string, options: FetchOptions = {}) {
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

  // En Capacitor (APK), Web/PWA o mini-app QvaPay: incluir JWT si existe.
  // (qvapay usa el mismo Bearer que web — plan §7-F3; sin headers de Telegram)
  if (platform === 'web' || platform === 'qvapay' || capacitor) {
    const token = readWebToken();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
      sentBearer = true;
    }
  }

  if (platform === 'telegram') {
    // F6 (plan v1.1 §7-F6): con identidad QvaPay elegida, la sesión del
    // canal es el JWT de 30 días (Bearer, igual que la web) y la initData
    // NO se envía — el usuario autentica con la cuenta que vinculó por
    // código, no con la de Telegram. Sin elección o con «telegram»,
    // initData como siempre (comportamiento histórico del canal).
    if (telegramIdentityUsesJwt(getTelegramIdentityChoice())) {
      const token = readWebToken();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
        sentBearer = true;
      }
      // v4.5.0 (flujo manual): la initData viaja como METADATO DE
      // CONTACTO en cabecera separada. La identidad sigue siendo
      // SOLO el JWT (extractUserId ignora esta cabecera) — pero el
      // backend la usa, con firma validada, para saber por qué chat
      // de Telegram puede contactar al usuario (tarjeta bancaria y
      // captura de pago del flujo manual). Sin ella, las cuentas
      // QvaPay/email generaban solicitudes "Telegram ID: null".
      const contactInitData = getTelegramInitData();
      if (contactInitData) {
        headers.set('X-Telegram-Contact-Data', contactInitData);
      }
    } else {
      // v4.3.7: helper robusto — puente nativo O tgWebAppData por URL
      // (webviews sin el script de telegram.org cargado)
      const initData = getTelegramInitData();
      if (initData) {
        headers.set('X-Telegram-Init-Data', initData);
      }
    }
  }

  // En Capacitor (APK), las API calls van a la URL de Vercel
  // porque los assets estáticos se cargan desde file:// o localhost
  let fullUrl = url;
  if (capacitor && !url.startsWith('http') && API_BASE_URL) {
    fullUrl = `${API_BASE_URL}${url}`;
  } else if (platform === 'web' && !url.startsWith('http') && API_BASE_URL) {
    fullUrl = `${API_BASE_URL}${url}`;
  }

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

  // 401 = sesión JWT muerta (revocada/expirada): limpiar y avisar.
  // Aplica a web/qvapay/APK y, desde F6, también al canal Telegram
  // cuando su identidad es la de QvaPay (la initData no produce 401s
  // de este tipo: se valida fresca en cada request).
  // F2-fix: SOLO cuando la petición llevó sesión (sentBearer). Un 401
  // sin token no invalida nada (no había sesión) y NO debe cerrar la
  // mini-app — p. ej. un login fallido de /api/auth/qvapay responde
  // 401 sin que eso signifique «sesión caducada».
  const telegramJwtSession = platform === 'telegram' && telegramIdentityUsesJwt(getTelegramIdentityChoice());
  if (response.status === 401 && sentBearer && (platform === 'web' || platform === 'qvapay' || capacitor || telegramJwtSession)) {
    clearWebSession();
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('palomagest-unauthorized'));
    }
  }

  return response;
}
