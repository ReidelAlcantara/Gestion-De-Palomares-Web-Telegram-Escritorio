  // ============================================
  // AUTH PROVIDER - PalomaGest
  // Proveedor de autenticación unificado multiplataforma.
  // - Telegram (B3, plan fase 1): al arrancar, UN canje initData →
  //   sesión propia (cookie HttpOnly); la initData deja de viajar en
  //   cada request y queda como fallback legacy (B6 lo retira). El
  //   logout explícito ('logged-out') NUNCA se canjea en automático.
  // - Telegram (legacy, durante la migración): initData del
  //   TelegramProvider en cada petición.
  // - Web/PWA/mini-app QvaPay (B2, plan fase 1): sesión propia opaca en
  //   cookie '__Host-' HttpOnly — el token NUNCA está al alcance del JS
  //   (PG-05). El JWT en localStorage queda como legacy/migración y el
  //   arranque promueve legacy→cookie al validarlo.
  // - APK (Capacitor) y webview de la APK: JWT en localStorage (legacy
  //   hasta B5, que lo muda a almacenamiento seguro con token opaco).
  // - Browser: sin autenticación (modo desarrollo)
  // ============================================
'use client';

import {
  apiFetch,
  buildAuthCompleteUrl,
  clearWebSession,
  exchangeLinkCode,
  exchangeTelegramInitData,
  getOrCreateShellNonce,
  markCookieSession,
  probeCookieSession,
  readShellNonceFromUrl,
  refreshSession,
  requestLinkCode,
  revokeSessionOnServer,
  WEB_USER_KEY,
} from '@/lib/api';
import {
  initNativeToken,
  getNativeTokenSync,
  migrateLegacyToSecureStorage,
  setNativeToken,
} from '@/lib/native-token';
import { createContext, useContext, useEffect, useState, ReactNode, useCallback, useRef } from 'react';
import { detectPlatform, type Platform } from '@/lib/platform';
import { useTelegram } from './TelegramProvider';
import { useAppStore } from '@/store/app-store';
import { clearUserScopedGlobalCache } from '@/lib/sync/global-cache';
import { clearOnboardingFlags } from '@/lib/flow';
import {
  setTelegramIdentityChoice,
  clearTelegramIdentityChoice,
  getTelegramIdentityChoice,
  isTelegramAuthenticated,
} from '@/lib/telegram-identity';
import { useTelegramIdentityChoice } from '@/components/hooks/useTelegramIdentity';

export interface AuthUser {
  id: string;
  // v5.0 (plan QvaPay §6): null en cuentas nacidas en la mini-app
  // QvaPay; las Google conservan el tag "google-{sub}" y las
  // Telegram su ID real.
  telegramId: string | null;
  username: string;
  loftName: string | null;
  loftPhoto: string | null;
  location: string | null;
  tipsCompleted: boolean;
}

interface AuthContextType {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  platform: Platform;
  token: string | null;
  /**
   * B2 (plan fase 1): transporte de la sesión activa.
   * - 'cookie': sesión opaca en cookie HttpOnly — el token NO existe
   *   para el JS (token queda null); web/PWA/QvaPay con cookies operativas.
   * - 'bearer': JWT legacy u opaco en localStorage — APK, webview de
   *   la APK y fallback (cookies bloqueadas / webview de QvaPay).
   * - null: sin sesión.
   */
  sessionMode: 'cookie' | 'bearer' | null;
  login: (token: string | null, user: AuthUser) => void;
  /**
   * F2-fix (2026-11-11): reason distingue el logout EXPLÍCITO del
   * usuario ('user' — botón «Cerrar sesión») del automático ('auto' —
   * sesión caducada/revocada, 401). Solo el explícito despacha
   * `palomagest:auth-logout` (que cierra la mini-app de QvaPay con
   * Q.close()): una sesión caducada NO debe cerrar el contenedor —
   * el usuario va a la tarjeta de login de QvaPay dentro de la
   * mini-app (antes: cualquier 401 cerraba la mini-app al instante
   * y, al reabrirla, volvía a cerrarse en bucle — «abre y cierra
   * al momento» del informe del simulador).
   */
  logout: (reason?: 'user' | 'auto') => void;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  isAuthenticated: false,
  isLoading: true,
  platform: 'browser',
  token: null,
  sessionMode: null,
  login: () => {},
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

const WEB_TOKEN_KEY = 'palomagest-web-token';
const HASH_TOKEN_PARAM = 'palomagest-token';
const HASH_ERROR_PARAM = 'palomagest-auth-error';
export const GOOGLE_ERROR_KEY = 'palomagest-google-error';

/** ¿Estamos en el shell nativo de la APK (puente Capacitor presente)? */
function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta el bridge solo en el shell nativo
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

/**
 * ¿Estamos en el WebView de Android del ORIGEN PÚBLICO (login Google de
 * la APK)? Se detecta por el UA «; wv» SIN puente Capacitor — la misma
 * heurística histórica de tryNativeReturn, ahora compartida.
 */
function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /;\s*wv\b/.test(navigator.userAgent);
}

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * Consume el token/error de autenticación que el callback de Google
 * (modo redirect) dejó en el fragment de la URL. B2: ya NO persiste el
 * token — en el navegador el callback fijó la cookie HttpOnly y el
 * fragment es mera compatibilidad; la decisión de persistir (solo
 * webview de la APK o fallback sin cookie) la toma el arranque según
 * el contexto. El hash SIEMPRE se limpia de la barra/historial.
 */
// ============================================
// v4.2.0 — bootstrap de sesión por hash (#palomagest-token=…):
// el login con Google en modo redirect vuelve del servidor con el
// JWT en el fragment de la URL. consumeAuthHash() lo consume al
// arrancar y limpia la URL; si el WebView es el de la APK (sin puente
// Capacitor en el origen público), la sesión se devuelve al shell
// nativo por deep link (tryNativeReturn).
// ============================================
function consumeAuthHash(): { token: string | null; error: string | null } {
  if (typeof window === 'undefined') return { token: null, error: null };
  const hash = window.location.hash;
  if (!hash || (!hash.includes(HASH_TOKEN_PARAM) && !hash.includes(HASH_ERROR_PARAM))) {
    return { token: null, error: null };
  }
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const token = params.get(HASH_TOKEN_PARAM);
  const error = params.get(HASH_ERROR_PARAM);
  // El token nunca debe quedar en la barra de direcciones/historial.
  // El query se CONSERVA (window.location.search): en el webview de la
  // APK puede viajar ?shell-nonce=… (B4 — lo entregó el shell al abrir
  // el login) y tryNativeReturn lo necesita para pedir el link-code.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return { token, error };
}

/** Extrae un token de un hash/URL tipo #palomagest-token=… */
function tokenFromUrlLike(url: string): string | null {
  const m = (url || '').match(/[#&]palomagest-token=([^&]+)/);
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]);
  } catch {
    return null;
  }
}

/**
 * Retorno al shell nativo de la APK tras el login con Google (modo
 * redirect): el WebView de la APK completa el flujo en el origen
 * público (sin puente Capacitor ahí) y la sesión debe volver al shell.
 *
 * B4 (plan fase 1, PG-10) — App Link verificado con link-code:
 *   1. Pide UN link-code con la sesión recién creada + el nonce que el
 *      shell entregó por la URL de entrada (POST /api/auth/link-code —
 *      la cookie de B2 autentica; el nonce NO viaja por localStorage
 *      porque el webview corre en el origen público).
 *   2. Navega al App Link https://gestiondepalomares.cu/auth/complete?code=…
 *      Android lo entrega a la APK SOLO si el origen publica nuestra
 *      huella en /.well-known/assetlinks.json; el shell canjea el code
 *      por una sesión NATIVA propia en /api/auth/exchange. Ni el JWT
 *      ni el token opaco viajan por URL: viaja un código de un solo
 *      uso de 60 s con eco de nonce.
 *   3. FALLBACK (2 versiones de APK, adopción de App Links): si el
 *      link-code falla (sin sesión, sin nonce, sin red, rate-limit),
 *      se conserva el deep link legacy palomagest://auth#palomagest-token=…
 *      con el JWT en el fragment. Se retira en B6.
 *
 * Si nadie atiende el link (p. ej. WebView de terceros), la página
 * permanece como sesión web normal: sin costo, sin bucles.
 */

/**
 * Nonce del shell disponible para el login en curso (B4): el shell de
 * la APK (puente Capacitor) lo guarda en localStorage y el botón de
 * Google lo anexa al login_uri (?shell-nonce=…) — la redirección de
 * vuelta de Google conserva el query, así el webview del origen
 * público puede leerlo para pedir el link-code (el webview NO comparte
 * localStorage con el shell: corre en el origen público). Fuera del
 * shell devuelve '' (sin nonce → retorno legacy).
 */
export function shellNonceForLogin(): string {
  if (typeof window === 'undefined') return '';
  if (!isCapacitorNative()) return ''; // solo el shell de la APK
  return getOrCreateShellNonce();
}

async function tryNativeReturn(token: string): Promise<void> {
  try {
    if (isCapacitorNative()) return; // ya estamos en el shell nativo
    if (!isAndroidWebView()) return; // navegador normal: sesión web

    // B4: intentar PRIMERO el App Link verificado (código, no token).
    // El nonce llega por la URL de entrada (?shell-nonce=…) — el shell
    // lo escribió al abrir el login y el webview corre en el origen
    // público (sin localStorage compartido con el shell).
    const shellNonce = readShellNonceFromUrl();
    const linkCode = shellNonce ? await requestLinkCode(shellNonce) : null;
    if (linkCode) {
      // Navegación al App Link: code + eco del nonce en el query — el
      // código es de un solo uso y de 60 s; el token NUNCA está aquí.
      window.location.href = buildAuthCompleteUrl(linkCode.code, shellNonce);
      return; // la navegación entrega la URL a la APK (assetlinks.json)
    }

    // Fallback legacy (se retira en B6): deep link custom con el JWT
    window.location.href = `palomagest://auth#${HASH_TOKEN_PARAM}=${encodeURIComponent(token)}`;
  } catch {
    /* heurística best-effort */
  }
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  // B2 (plan fase 1): transporte de la sesión activa ('cookie' | 'bearer').
  const [sessionMode, setSessionMode] = useState<'cookie' | 'bearer' | null>(null);
  const [platform, setPlatform] = useState<Platform>('browser');
  const telegram = useTelegram();

  // B2: secuencia de login/logout — invalida los fallbacks asíncronos
  // en vuelo (p. ej. el probe post-login de cookie no debe resucitar
  // una sesión si el usuario cerró sesión mientras se resolvía).
  const sessionSeqRef = useRef(0);

  // 2026-11-14 (auditoría): el token puede ser null — el canal Telegram
  // autentica por initData en cada petición (X-Telegram-Init-Data) y NO
  // emite JWT. Antes, AccountScreen llamaba login(data.token, …) con un
  // token inexistente y localStorage quedaba contaminado con el literal
  // "undefined" (restauraciones futuras de identidad QvaPay en el canal
  // fallaban al validar ese JWT fantasma).
  //
  // B2 (plan fase 1, PG-05): elección del transporte según contexto. Los
  // emisores ya fijan la cookie HttpOnly junto al token del body; el
  // cliente que PUEDE usar cookie deja de persistir el token en
  // localStorage (ilegible para XSS). El shell nativo de la APK
  // (origen https://localhost, cross-origin con la API), el webview de
  // la APK (retorno del Google-redirect) y el canal Telegram conservan
  // el comportamiento legacy (su migración es B3/B5).
  const login = useCallback((newToken: string | null, newUser: AuthUser) => {
    const seq = ++sessionSeqRef.current;
    setUser(newUser);
    try {
      localStorage.setItem(WEB_USER_KEY, JSON.stringify(newUser));
    } catch {
      /* localStorage bloqueado */
    }

    const capacitor = isCapacitorNative();
    const apkWebview = !capacitor && isAndroidWebView();
    const detected = detectPlatform();
    const cookieCapable =
      !capacitor &&
      !apkWebview &&
      (detected === 'web' || detected === 'qvapay' || detected === 'browser');

    if (!cookieCapable || !newToken) {
      // Legacy (APK/webview de la APK) o Telegram (token null): el
      // token se persiste como hasta ahora — la APK no puede usar la
      // cookie (cross-origin) y su migración a token opaco es B5.
      setSessionMode(newToken ? 'bearer' : null);
      setToken(newToken);
      if (newToken) {
        if (capacitor) {
          // B5 (plan fase 1): el shell de la APK escribe el token en el
          // ALMACENAMIENTO SEGURO (Keystore) — localStorage queda solo
          // para el usuario (no sensible) y el fallback legacy de la
          // migración. Best-effort async: la caché ya lo tiene para
          // apiFetch al instante.
          void setNativeToken(newToken);
          try {
            localStorage.removeItem(WEB_TOKEN_KEY);
          } catch {
            /* localStorage bloqueado */
          }
        } else {
          // Webview de la APK en el origen público (retorno Google) o
          // fallback sin cookie: localStorage transitorio (la sesión
          // del webview se devuelve al shell por link-code/deep link).
          try {
            localStorage.setItem(WEB_TOKEN_KEY, newToken);
          } catch {
            /* localStorage bloqueado */
          }
        }
      } else {
        localStorage.removeItem(WEB_TOKEN_KEY);
      }
      return;
    }

    // WEB/QvaPay con cookie: el emisor acaba de fijar la cookie
    // HttpOnly (B2). El token del body NO se persiste — el JS no debe
    // poder leer la credencial (PG-05). La marca no sensible deja
    // constancia para detectPlatform y la gestión de 401 en apiFetch.
    setToken(null);
    setSessionMode('cookie');
    markCookieSession();
    try {
      localStorage.removeItem(WEB_TOKEN_KEY);
    } catch {
      /* localStorage bloqueado */
    }

    // La cookie es HttpOnly: imposible confirmarla leyéndola. Se sondea
    // el servidor SIN Bearer: si no quedó almacenada (cookies bloqueadas
    // o webview de QvaPay sin persistencia — riesgo documentado en el
    // plan §5), se degrada con elegancia a Bearer con el token del body:
    // mejor sesión legacy que ninguna. En QvaPay este fallback es
    // permanente (se re-evalúa en cada arranque); en web es transicional
    // (el arranque promueve legacy→cookie al validar la sesión).
    const fallbackToken = newToken;
    void probeCookieSession().then((probe) => {
      if (seq !== sessionSeqRef.current) return; // otra sesión tomó el relevo
      if (probe === null) return; // sin red: se asume la cookie puesta
      if (probe.ok) return; // cookie operativa: sesión en modo cookie
      setSessionMode('bearer');
      setToken(fallbackToken);
      try {
        localStorage.setItem(WEB_TOKEN_KEY, fallbackToken);
      } catch {
        /* localStorage bloqueado */
      }
    });
  }, []);

  const logout = useCallback((reason: 'user' | 'auto' = 'auto') => {
    // Invalidar fallbacks asíncronos en vuelo (B2): el probe post-login
    // no puede resucitar una sesión que ya se cerró.
    sessionSeqRef.current++;
    // B2: revocar la sesión opaca en el SERVIDOR (cookie expirada + fila
    // revocada) ANTES de limpiar localStorage — el fetch necesita el
    // token que aún está guardado. Fire-and-forget: si falla (offline o
    // sesión legacy sin fila) la fila expira sola en el servidor.
    revokeSessionOnServer();
    // Limpiar cachés de usuario ANTES de borrar la identidad (los
    // limpiadores la necesitan para saber qué borrar)
    try {
      clearUserScopedGlobalCache();
    } catch {
      /* best-effort */
    }
    clearOnboardingFlags();
    setToken(null);
    setUser(null);
    clearWebSession();
    // v4.3.1: wipe del espejo local — dispositivo compartido: el
    // siguiente usuario no debe leer los datos del anterior
    void (async () => {
      try {
        const { getLocalDb } = await import('@/lib/sync/local-db');
        const db = getLocalDb();
        if (db) {
          await Promise.all([db.pigeons.clear(), db.breedings.clear(), db.captures.clear(), db.treatments.clear(), db.transactions.clear(), db.catalog.clear(), db.profile.clear(), db.outbox.clear(), db.meta.clear()]);
        }
      } catch { /* no romper el logout */ }
    })();
    // F6 (mini-app de Telegram): cerrar sesión marca la elección como
    // 'logged-out' — la initData del webview SIGUE presente, pero no
    // cuenta como sesión: la próxima entrada pasa por la pantalla de
    // elección de identidad (Telegram o QvaPay). En el resto de
    // plataformas la clave simplemente no se usa (se limpia por higiene).
    if (typeof window !== 'undefined') {
      if (detectPlatform() === 'telegram') {
        setTelegramIdentityChoice('logged-out');
      } else {
        clearTelegramIdentityChoice();
      }
      // F2-fix (2026-11-11): SOLO el logout explícito del usuario cierra
      // la mini-app de QvaPay (Q.close() → volver al catálogo). El logout
      // automático (401/revocación — el default 'auto' es fail-safe) deja
      // el contenedor abierto: el AppShell redirige a la tarjeta de login
      // de QvaPay y el usuario vuelve a entrar sin salir de QvaPay.
      if (reason === 'user') {
        window.dispatchEvent(new CustomEvent('palomagest:auth-logout'));
      }
    }
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      // B5 (plan fase 1, PG-05): en el SHELL de la APK, cargar el token
      // nativo del almacenamiento seguro (Keystore) a la caché en memoria
      // y correr la MIGRACIÓN transparente del legacy: JWT en
      // localStorage → canje /api/auth/refresh (kind native) → token
      // opaco en storage seguro + WIPE del localStorage. El usuario no
      // ve nada: la sesión sigue viva con el transporte nuevo. Fuera del
      // shell (web/PWA/Telegram/QvaPay) ambos son no-ops.
      await initNativeToken();
      await migrateLegacyToSecureStorage();

      // F7 (2026-11-09, hallazgo E2E "login Google redirect en navegador
      // limpio"): consumir el hash de retorno de Google ANTES de detectar
      // la plataforma. consumeAuthHash() guarda el JWT en localStorage, y
      // detectPlatform() cuenta la sesión del localStorage para decidir
      // 'web' vs 'browser'. Antes, en un navegador SIN sesión previa el
      // hash se consumía dentro de la rama 'web'… que nunca se ejecutaba
      // (plataforma 'browser'), así que el usuario volvía del pago/Google
      // al landing SIN sesión aunque traía un JWT válido en el fragment.
      const { token: hashToken, error: authError } = consumeAuthHash();
      if (authError) {
        try {
          sessionStorage.setItem(GOOGLE_ERROR_KEY, authError);
        } catch {
          /* sin sessionStorage */
        }
      }

      // B2 (plan fase 1, PG-05): un retorno del Google-redirect ES un
      // navegador web (o el webview de la APK, que va por su caso
      // legacy) — pero en el PRIMER login el dispositivo aún no tiene ni
      // token en localStorage ni marca de cookie, así que detectPlatform
      // devolvería 'browser' y la sesión nunca se aplicaría. Con hash
      // presente, la plataforma del arranque es 'web' por definición.
      const detectedPlatform = hashToken ? 'web' : detectPlatform();
      setPlatform(detectedPlatform);

      if (detectedPlatform === 'telegram') {
        // v4.6.0 (auth exclusiva por plataforma): la mini-app de
        // Telegram autentica SOLO con la identidad de Telegram — la
        // initData (validada con firma en cada request). Sin restauración
        // de JWT en este canal (la identidad QvaPay se retiró del canal).
        //
        // B3 (plan fase 1, PG-06): si NO hay sesión propia válida y la
        // elección de identidad NO es 'logged-out', se hace UN canje
        // automático initData→sesión: el servidor valida la initData UNA
        // vez y fija la cookie HttpOnly — a partir de ahí la webview viaja
        // con sesión propia y la initData deja de viajar en cada request.
        // El logout EXPLÍCITO se preserva: con 'logged-out' nunca se
        // canjea en automático (la initData sigue presente en el webview,
        // pero no cuenta como sesión hasta el tap en la pantalla de
        // elección). Sin red o rechazo: el fallback legacy initData
        // sigue autenticando (B6 lo retira).
        const choice = getTelegramIdentityChoice();
        if (choice === 'logged-out') {
          setIsLoading(false);
          return;
        }

        // ¿Ya hay sesión propia? Sondeo sin initData ni Bearer: solo la
        // cookie HttpOnly puede autenticar el sondeo.
        const probe = await probeCookieSession();
        if (probe && probe.ok) {
          setUser(probe.user ?? null);
          setToken(null);
          setSessionMode('cookie');
          markCookieSession();
          if (probe.user) {
            try {
              localStorage.setItem(WEB_USER_KEY, JSON.stringify(probe.user));
            } catch {
              /* localStorage bloqueado */
            }
          }
          setIsLoading(false);
          return;
        }

        const exchanged = await exchangeTelegramInitData();
        if (exchanged && exchanged.ok) {
          // Canje exitoso: la cookie quedó fijada por el Set-Cookie del
          // servidor (transporte 'web'). La sesión opaca rota en el
          // servidor; el token NO existe para el JS (PG-05).
          setUser(exchanged.user ?? null);
          setToken(null);
          setSessionMode('cookie');
          markCookieSession();
          if (exchanged.user) {
            try {
              localStorage.setItem(WEB_USER_KEY, JSON.stringify(exchanged.user));
            } catch {
              /* localStorage bloqueado */
            }
          }
        }
        // Canje rechazado (initData inválida/expirada), sin red o sin
        // sesión previa: el canal sigue operando con el fallback legacy
        // (initData en cada request) — la pantalla de elección volverá
        // a guiar al usuario si hace falta. isAuthenticated sigue
        // dependiendo de la initData presente (comportamiento histórico).
        setIsLoading(false);
        return;
      }

      // Mini-app QvaPay y Web/PWA comparten la MISMA sesión (B2: cookie
      // HttpOnly '__Host-' de sesión opaca; localStorage queda como
      // legacy/migración y fallback del webview de QvaPay).
      if (detectedPlatform === 'web' || detectedPlatform === 'qvapay') {
        // v4.2.0: sesión entregada por el callback de Google (redirect);
        // F7: ya consumida arriba (antes de detectar plataforma).
        const savedToken = localStorage.getItem(WEB_TOKEN_KEY);
        const savedUser = localStorage.getItem(WEB_USER_KEY);
        const capacitor = isCapacitorNative();
        const apkWebview = !capacitor && isAndroidWebView();

        // ---- Caso A (legacy, intacto): webview de la APK volviendo del
        // Google-redirect. La cookie de ESTE origen no le sirve al shell
        // nativo (cross-origin): se persiste el token del fragment, se
        // valida y se devuelve la sesión al shell por link-code/App Link
        // (B4) con deep link legacy como fallback. La APK ya tiene
        // sesión propia nativa (B5) — este flujo NO se toca aquí.
        if (hashToken && apkWebview) {
          try {
            localStorage.setItem(WEB_TOKEN_KEY, hashToken);
          } catch {
            /* localStorage bloqueado */
          }
          try {
            const res = await apiFetch('/api/auth/desktop/session');
            if (res.ok) {
              const data = await res.json();
              setSessionMode('bearer');
              setToken(hashToken);
              setUser(data.user);
              if (!savedUser) {
                try {
                  localStorage.setItem(WEB_USER_KEY, JSON.stringify(data.user));
                } catch {
                  /* localStorage bloqueado */
                }
              }
              const store = useAppStore.getState();
              store.setRegistered(true);
              store.setTipsCompleted(Boolean(data.user?.tipsCompleted));
              store.setUserData({
                username: data.user?.username ?? '',
                loftName: data.user?.loftName ?? null,
                loftPhoto: data.user?.loftPhoto ?? null,
                location: data.user?.location ?? null,
              });
              // APK: devolver la sesión al shell nativo. B4: App Link
              // verificado con link-code (el código viaja, no el token);
              // si el link-code falla → fallback legacy palomagest://auth.
              await tryNativeReturn(hashToken);
            } else {
              logout();
            }
          } catch {
            /* offline: el token queda guardado para el próximo arranque */
          }
          setIsLoading(false);
          return;
        }

        // ---- Caso B (B2): PRIORIDAD COOKIE. Sondeo del servidor SIN
        // Bearer: solo la cookie HttpOnly (si existe) viaja en la
        // petición — es la única forma de saber si está operativa, porque
        // el JS no puede leerla por diseño.
        const probe = await probeCookieSession();

        if (probe && probe.ok) {
          // Cookie operativa: sesión en modo cookie. El token NO existe
          // para el JS; la marca no sensible mantiene detectPlatform.
          setUser(probe.user ?? null);
          setToken(null);
          setSessionMode('cookie');
          markCookieSession();
          if (probe.user) {
            try {
              localStorage.setItem(WEB_USER_KEY, JSON.stringify(probe.user));
            } catch {
              /* localStorage bloqueado */
            }
          }
          // Promoción: si quedaba un token legacy (sesión pre-B2 o
          // fallback de QvaPay), la cookie demostró estar operativa —
          // el token se retira: la cookie es la credencial única.
          if (savedToken) {
            try {
              localStorage.removeItem(WEB_TOKEN_KEY);
            } catch {
              /* localStorage bloqueado */
            }
          }
          if (hashToken) {
            // Login completo vía Google-redirect: reflejar los flags
            // del store igual que los handlers interactivos
            const store = useAppStore.getState();
            store.setRegistered(true);
            store.setTipsCompleted(Boolean(probe.user?.tipsCompleted));
            store.setUserData({
              username: probe.user?.username ?? '',
              loftName: probe.user?.loftName ?? null,
              loftPhoto: probe.user?.loftPhoto ?? null,
              location: probe.user?.location ?? null,
            });
          }
          setIsLoading(false);
          return;
        }

        // ---- Caso C: sin cookie utilizable (no existe, expiró o el
        // navegador la bloqueó). ¿Hay token legacy? (hash del redirect
        // o sesión pre-B2 en localStorage). F7: un retorno de Google
        // puede llegar SIN usuario guardado (primera sesión del
        // dispositivo) — el token se valida igual y el usuario que
        // responde se persiste como copia local.
        // B5: el SHELL de la APK ya tiene su token en el storage seguro
        // (caché, cargado al arrancar — la migración legacy→opaco ya
        // corrió o no había legacy). Con token nativo NO hay caso
        // "cookie": el Bearer nativo es EL transporte del shell.
        const nativeToken = capacitor ? getNativeTokenSync() : null;
        const legacyToken = hashToken || savedToken || nativeToken;
        if (!legacyToken) {
          // Sin sesión de ningún tipo: pantalla de acceso (histórico).
          setIsLoading(false);
          return;
        }

        // Persistir como fallback: la cookie no está disponible, así que
        // el Bearer es el transporte de esta sesión (qvapay sin cookies:
        // permanente; web: transicional hasta el próximo login).
        // B5: en el SHELL no se escribe localStorage — el token ya vive
        // en el storage seguro (setNativeToken lo escribió al migrar, o
        // el canje App Link lo hará); localStorage queda sin token.
        if (capacitor) {
          try {
            localStorage.removeItem(WEB_TOKEN_KEY);
          } catch {
            /* localStorage bloqueado */
          }
        } else {
          try {
            localStorage.setItem(WEB_TOKEN_KEY, legacyToken);
          } catch {
            /* localStorage bloqueado */
          }
        }

        try {
          // Validar el legacy CONTRA EL SERVIDOR con Bearer (apiFetch lo
          // adjunta solo; el endpoint acepta legacy-jwt y opaco).
          const res = await apiFetch('/api/auth/session');

          if (res.ok) {
            const data = await res.json();
            setSessionMode('bearer');
            setToken(legacyToken);
            setUser(data.user);
            if (!savedUser) {
              // Copia local del usuario recién autenticado (fallback
              // offline de arranques futuros, igual que login())
              try {
                localStorage.setItem(WEB_USER_KEY, JSON.stringify(data.user));
              } catch {
                /* localStorage bloqueado */
              }
            }
            if (hashToken) {
              // Login completo vía Google-redirect: reflejar los flags
              // del store igual que los handlers interactivos
              const store = useAppStore.getState();
              store.setRegistered(true);
              store.setTipsCompleted(Boolean(data.user?.tipsCompleted));
              store.setUserData({
                username: data.user?.username ?? '',
                loftName: data.user?.loftName ?? null,
                loftPhoto: data.user?.loftPhoto ?? null,
                location: data.user?.location ?? null,
              });
            }

            // Promoción legacy→cookie (solo web: navegador estándar con
            // cookies fiables; en QvaPay se deja para el reintento lazy
            // de apiFetch al 401 — así un webview sin persistencia de
            // cookies no crea filas huérfanas en cada arranque). El
            // refresh migra el JWT a sesión opaca y fija la cookie; el
            // segundo sondeo confirma que el navegador la guardó antes
            // de retirar el token legacy.
            if (detectedPlatform === 'web') {
              const migrated = await refreshSession('cookie');
              if (migrated) {
                const confirm = await probeCookieSession();
                if (confirm && confirm.ok) {
                  try {
                    localStorage.removeItem(WEB_TOKEN_KEY);
                  } catch {
                    /* localStorage bloqueado */
                  }
                  setToken(null);
                  setSessionMode('cookie');
                  markCookieSession();
                }
              }
            }
          } else {
            logout();
          }
        } catch {
          // Sin red: usar la copia local (fallback offline).
          // F7: si venimos del hash de Google sin copia previa, NO se
          // hace logout — el token recién obtenido se conserva para que
          // el próximo arranque con red lo valide (hacer logout aquí
          // tiraría el login que el usuario acaba de completar).
          if (savedUser) {
            try {
              const parsedUser = JSON.parse(savedUser);
              setSessionMode('bearer');
              setToken(legacyToken);
              setUser(parsedUser);
            } catch {
              logout();
            }
          } else if (!hashToken) {
            logout();
          }
        }
        setIsLoading(false);
        return;
      }

      setIsLoading(false);
    };

    if (telegram.isReady) {
      initAuth();
    }
  }, [telegram.isReady, logout]);

  // ============================================
  // F6: espejo reactivo de la elección de identidad de Telegram —
  // useSyncExternalStore sobre localStorage + TELEGRAM_IDENTITY_EVENT:
  // los taps de la pantalla de elección re-evalúan la sesión al vuelo
  // (p. ej. «Continuar con Telegram» autentica con initData al instante).
  const telegramIdentityChoice = useTelegramIdentityChoice();

  // v4.2.0 — Deep link palomagest://auth#palomagest-token=…
  // La APK recibe aquí la sesión que la web obtuvo tras el flujo
  // Google redirect (el WebView nativo no puede recibirla por
  // postMessage). Solo en el shell nativo (bridge presente).
  //
  // B4 (plan fase 1, PG-10) — App Link verificado: el retorno nuevo
  // navega a https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
  // (verificado contra assetlinks.json): MainActivity lo recibe como
  // appUrlOpen y AQUÍ el shell canjea code+nonce en /api/auth/exchange
  // por una sesión NATIVA propia (token opaco rotatorio — el JWT ya no
  // viaja por deep link). El esquema custom palomagest://auth queda
  // como fallback legacy (2 versiones de APK; se retira en B6).
  // ============================================
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // @ts-ignore - Capacitor inyecta el bridge solo en el shell nativo
    const hasBridge = !!(window as any).Capacitor?.isNativePlatform?.();
    if (!hasBridge) return;

    // B4: el nonce del shell vive en localStorage del origen https://localhost
    // (compartido con el webview que abre el login del origen público —
    // getOrCreateShellNonce es idempotente y lo crea si no existe).
    getOrCreateShellNonce();

    let disposed = false;
    import('@capacitor/app')
      .then(({ App }) => {
        if (disposed) return;
        // El addListener es async en el puente nativo: un rechazo (p. ej.
        // plugin App ausente en un shell incompleto) NO debe quedar como
        // unhandledRejection rompiendo la cola de microtareas del
        // arranque — se captura y el deep link simplemente no atiende.
        App.addListener('appUrlOpen', ({ url }: { url: string }) => {
          // ============================================
          // B4: App Link https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
          // ============================================
          let appLinkCode: string | null = null;
          let appLinkNonce: string | null = null;
          try {
            const parsed = new URL(url);
            if (
              parsed.protocol === 'https:' &&
              parsed.pathname === '/auth/complete'
            ) {
              appLinkCode = parsed.searchParams.get('code');
              appLinkNonce = parsed.searchParams.get('nonce');
            }
          } catch {
            /* URL malformada: cae al caso legacy */
          }

          if (appLinkCode && appLinkNonce) {
            // Canje del código por la sesión NATIVA (el eco del nonce se
            // verifica en el servidor, timing-safe sobre los hashes).
            (async () => {
              const exchanged = await exchangeLinkCode(appLinkCode as string, appLinkNonce as string);
              if (!exchanged) {
                // Código inválido/consumido/expirado o nonce incorrecto:
                // sin sesión nueva — el login completo se reintenta.
                return;
              }
              // B5: el token NATIVO se escribe al almacenamiento seguro
              // (Keystore) — nunca a localStorage. La caché en memoria
              // queda lista para apiFetch al instante.
              await setNativeToken(exchanged.token);
              // Validar la sesión opaca contra el servidor y fijar usuario
              try {
                const res = await apiFetch('/api/auth/session');
                if (res.ok) {
                  const data = await res.json();
                  setToken(exchanged.token);
                  setUser(data.user);
                  const store = useAppStore.getState();
                  store.setRegistered(true);
                  store.setTipsCompleted(Boolean(data.user?.tipsCompleted));
                  store.setUserData({
                    username: data.user?.username ?? '',
                    loftName: data.user?.loftName ?? null,
                    loftPhoto: data.user?.loftPhoto ?? null,
                    location: data.user?.location ?? null,
                  });
                } else {
                  clearWebSession();
                  setToken(null);
                  setUser(null);
                }
              } catch {
                /* offline: el token queda para el próximo arranque */
              }
            })();
            return; // App Link atendido: NO continuar al caso legacy
          }

          // ============================================
          // Legacy: palomagest://auth#palomagest-token=… (fallback, B6 lo retira)
          // ============================================
          const deepToken = tokenFromUrlLike(url);
          if (!deepToken) return;
          // B5: el shell escribe el JWT legacy al storage seguro como
          // paso intermedio — la MIGRACIÓN transparente del próximo
          // arranque lo canjea por opaco (o apiFetch lo autentica tal
          // cual mientras viva). localStorage NO recibe el token.
          void setNativeToken(deepToken);
          // Validar la sesión contra el servidor y fijar el usuario
          (async () => {
            try {
              const res = await apiFetch('/api/auth/desktop/session');
              if (res.ok) {
                const data = await res.json();
                setToken(deepToken);
                setUser(data.user);
                const store = useAppStore.getState();
                store.setRegistered(true);
                store.setTipsCompleted(Boolean(data.user?.tipsCompleted));
                store.setUserData({
                  username: data.user?.username ?? '',
                  loftName: data.user?.loftName ?? null,
                  loftPhoto: data.user?.loftPhoto ?? null,
                  location: data.user?.location ?? null,
                });
              } else {
                clearWebSession();
                setToken(null);
                setUser(null);
              }
            } catch {
              /* offline: el token queda para el próximo arranque */
            }
          })();
        }).catch(() => {
          /* addListener no disponible (shell sin plugin App): sin deep
             link — NO dejar la excepción romper el arranque. */
        });
      })
      .catch(() => {
        /* @capacitor/app no disponible: sin deep link */
      });

    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
    };
    window.addEventListener('palomagest-unauthorized', handleUnauthorized);
    return () => window.removeEventListener('palomagest-unauthorized', handleUnauthorized);
  }, [logout]);

  // v4.6.0: en Telegram la sesión es SIEMPRE la initData (elección
  // 'logged-out' → ninguna; resto → comportamiento histórico).
  // B2: fuera de Telegram, autenticado = sesión por cookie operativa
  // (el token es null por diseño) O Bearer presente (APK/fallback).
  // B3: en Telegram, una sesión propia por cookie tras el canje
  // también cuenta como autenticado (la initData queda como fallback).
  const isAuthenticated = platform === 'telegram'
    ? sessionMode === 'cookie' ||
      isTelegramAuthenticated({
        choice: telegramIdentityChoice,
        hasTelegramUser: !!telegram.user,
      })
    : sessionMode === 'cookie' || !!token;

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoading,
      platform,
      token,
      sessionMode,
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
