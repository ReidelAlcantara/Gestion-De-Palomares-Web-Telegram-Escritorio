  // ============================================
  // AUTH PROVIDER - PalomaGest
  // Proveedor de autenticación unificado multiplataforma.
  // - Telegram (B3, plan fase 1): al arrancar, UN canje initData →
  //   sesión propia (cookie HttpOnly); la initData ya no autentica por
  //   header (B6: solo importa en el canje, ventana 24 h). El logout
  //   explícito ('logged-out') NUNCA se canjea en automático.
  // - Web/PWA/mini-app QvaPay (B2, plan fase 1): sesión propia opaca en
  //   cookie '__Host-' HttpOnly — el token NUNCA está al alcance del JS
  //   (PG-05). El Bearer opaco de localStorage queda como transporte
  //   alternativo (webview de QvaPay sin cookies / transicional en web).
  // - APK (Capacitor): token opaco rotatorio en el ALMACENAMIENTO SEGURO
  //   (Keystore — B5). El retorno del login con Google llega por App
  //   Link verificado (B4: link-code + nonce) — el esquema custom
  //   palomagest:// y el JWT por URL se RETIRARON en B6 (PG-10).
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
   * - 'bearer': token opaco en Bearer — APK (storage seguro), webview de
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
 * heurística histórica del retorno al shell, ahora compartida.
 */
function isAndroidWebView(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /;\s*wv\b/.test(navigator.userAgent);
}

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * Consume el marcador de retorno del login con Google (modo redirect) y
 * los errores que el callback dejó en el fragment de la URL.
 *
 * B6 (teardown, PG-05/PG-10): el JWT YA NO viaja por la URL — el
 * callback de Google fija la cookie HttpOnly de la sesión opaca y deja
 * solo un marcador NO sensible (#auth-return=google) que fuerza la
 * plataforma 'web' del arranque (la cookie es ilegible para
 * detectPlatform y sin sesión previa el arranque caería en 'browser',
 * saltándose la restauración del primer login).
 *
 * El hash SIEMPRE se limpia de la barra/historial; el query se
 * CONSERVA (window.location.search): en el webview de la APK viaja el
 * ?shell-nonce=… (B4 — lo entregó el shell al abrir el login) que el
 * arranque necesita para pedir el link-code del retorno por App Link.
 */
function consumeAuthHash(): { googleReturn: boolean; error: string | null } {
  if (typeof window === 'undefined') return { googleReturn: false, error: null };
  const hash = window.location.hash;
  if (!hash) return { googleReturn: false, error: null };
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const googleReturn = params.get('auth-return') === 'google';
  const error = params.get(HASH_ERROR_PARAM);
  if (!googleReturn && !error) return { googleReturn: false, error: null };
  // El marcador/error nunca debe quedar en la barra de direcciones/historial.
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return { googleReturn, error };
}

/**
 * Retorno de la sesión del webview de la APK al SHELL tras el login con
 * Google (modo redirect) — B4/B6 (PG-10):
 *
 *   1. El webview completa el flujo en el ORIGEN PÚBLICO (sin puente
 *      Capacitor ahí): el callback fijó la cookie HttpOnly de la sesión
 *      opaca y dejó el eco del ?shell-nonce=… que el shell entregó al
 *      abrir el login (el webview NO comparte localStorage con el shell).
 *   2. Con la sesión web ya activa (cookie), se pide UN link-code
 *      (POST /api/auth/link-code {nonce}) y se navega al App Link
 *      https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
 *      Android lo entrega a la APK SOLO si el origen publica nuestra
 *      huella en /.well-known/assetlinks.json; el shell canjea el code
 *      por una sesión NATIVA propia en /api/auth/exchange. Ni el JWT ni
 *      el token opaco viajan por URL: viaja un código de un solo uso de
 *      60 s con eco de nonce.
 *
 * B6: el esquema custom palomagest:// se RETIRÓ — si el link-code falla
 * (sin nonce — APK vieja que no lo anexa —, sin red, rate-limit), la
 * sesión queda como web normal en el webview y el usuario reintenta el
 * login desde el shell. Ninguna credencial viaja por deep link nunca.
 */
async function returnSessionToShell(nonce: string): Promise<boolean> {
  try {
    const linkCode = await requestLinkCode(nonce);
    if (!linkCode) return false;
    // Navegación al App Link: code + eco del nonce en el query — el
    // código es de un solo uso y de 60 s; el token NUNCA está aquí.
    window.location.href = buildAuthCompleteUrl(linkCode.code, nonce);
    return true;
  } catch {
    return false; // la sesión queda como web en el webview
  }
}

/**
 * Nonce del shell disponible para el login en curso (B4): el shell de
 * la APK (puente Capacitor) lo guarda en localStorage y el botón de
 * Google lo anexa al login_uri (?shell-nonce=…) — la redirección de
 * vuelta de Google conserva el query, así el webview del origen
 * público puede leerlo para pedir el link-code (el webview NO comparte
 * localStorage con el shell: corre en el origen público). Fuera del
 * shell devuelve '' (sin nonce la sesión queda como web).
 */
export function shellNonceForLogin(): string {
  if (typeof window === 'undefined') return '';
  if (!isCapacitorNative()) return ''; // solo el shell de la APK
  return getOrCreateShellNonce();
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
  // viaja con su sesión propia (cookie del canje B3) y NO persiste token.
  // Antes, AccountScreen llamaba login(data.token, …) con un token
  // inexistente y localStorage quedaba contaminado con el literal
  // "undefined" (restauraciones futuras de identidad QvaPay en el canal
  // fallaban al validar ese JWT fantasma).
  //
  // B2 (plan fase 1, PG-05): elección del transporte según contexto. Los
  // emisores fijan la cookie HttpOnly junto al token opaco del body (B6:
  // ya NO emiten JWT — el body lleva el MISMO token de la cookie como
  // transporte alternativo); el cliente que PUEDE usar cookie deja de
  // persistir el token en localStorage (ilegible para XSS). El shell
  // nativo de la APK (origen https://localhost, cross-origin con la API),
  // el webview de la APK (retorno del Google-redirect) y el canal
  // Telegram conservan el Bearer (el shell con storage seguro: B5).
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
      // APK (Bearer con token opaco en el storage seguro: B5), webview de
      // la APK o Telegram (token null): el token se persiste como hasta
      // ahora — la APK no puede usar la cookie (cross-origin).
      setSessionMode(newToken ? 'bearer' : null);
      setToken(newToken);
      if (newToken) {
        if (capacitor) {
          // B5 (plan fase 1): el shell de la APK escribe el token en el
          // ALMACENAMIENTO SEGURO (Keystore) — localStorage queda solo
          // para el usuario (no sensible). Best-effort async: la caché
          // ya lo tiene para apiFetch al instante.
          void setNativeToken(newToken);
          try {
            localStorage.removeItem(WEB_TOKEN_KEY);
          } catch {
            /* localStorage bloqueado */
          }
        } else {
          // Webview de la APK en el origen público (retorno Google) o
          // fallback sin cookie: localStorage transitorio (la sesión
          // del webview se devuelve al shell por link-code/App Link).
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
    // plan §5), se degrada con elegancia a Bearer con el token del body
    // (B6: opaco — el servidor lo acepta como transporte alternativo):
    // mejor sesión que ninguna. En QvaPay este fallback es permanente
    // (se re-evalúa en cada arranque); en web es transicional.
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
    // token que aún está guardado. Fire-and-forget: si falla (offline)
    // la fila expira sola en el servidor.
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
    // v4.25.0 (OFF-01, informe offline 4.24.0 — P0): el logout YA NO
    // borra el espejo/outbox/DLQ en silencio. ANTES el wipe destruía la
    // ÚNICA copia de operaciones offline pendientes (y ni siquiera
    // limpiaba la DLQ). AHORA:
    //   - La sesión muere (token/user/cookie) y la app redirige a
    //     login: sin sesión, NADA del usuario saliente es visible.
    //   - Sus datos locales quedan en el dispositivo hasta el próximo
    //     fullSync de OTRA cuenta (que los pone en cuarentena y limpia
    //     el espejo: aislamiento OF-16) o de la SUYA (que continúa
    //     donde los dejó: preservación OF-15).
    //   - La destrucción explícita es una decisión del usuario:
    //     LogoutPendingGuard (logout con pendientes) o
    //     Configuración → Sincronización.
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

      // F7 (2026-11-09): el marcador/errores del retorno de Google se
      // consumen ANTES de detectar la plataforma. B6: el retorno ya no
      // trae token en el fragment — solo el marcador #auth-return=google
      // (que fuerza 'web' en el primer login de un dispositivo limpio)
      // o el error legible del callback.
      const { googleReturn, error: authError } = consumeAuthHash();
      if (authError) {
        try {
          sessionStorage.setItem(GOOGLE_ERROR_KEY, authError);
        } catch {
          /* sin sessionStorage */
        }
      }

      // B6: un retorno del Google-redirect ES un contexto web — el
      // callback fijó la cookie HttpOnly (ilegible para detectPlatform)
      // y sin sesión previa el arranque se detectaría 'browser',
      // saltándose la restauración del primer login. Con el marcador,
      // la plataforma del arranque es 'web' por definición.
      const detectedPlatform = googleReturn ? 'web' : detectPlatform();
      setPlatform(detectedPlatform);

      if (detectedPlatform === 'telegram') {
        // v4.6.0 (auth exclusiva por plataforma): la mini-app de
        // Telegram viaja con su SESIÓN PROPIA (cookie del canje B3).
        //
        // B3 (plan fase 1, PG-06): si NO hay sesión propia válida y la
        // elección de identidad NO es 'logged-out', se hace UN canje
        // automático initData→sesión: el servidor valida la initData UNA
        // vez (ventana 24 h desde B6) y fija la cookie HttpOnly — a
        // partir de ahí la webview viaja con sesión propia y la initData
        // deja de viajar en cada request. El logout EXPLÍCITO se
        // preserva: con 'logged-out' nunca se canjea en automático (la
        // initData sigue presente en el webview, pero no cuenta como
        // sesión hasta el tap en la pantalla de elección).
        //
        // B6: el fallback legacy por header (X-Telegram-Init-Data) se
        // RETIRÓ — un canje fallido (sin red, initData de más de 24 h)
        // deja el canal en la pantalla de identidad; el usuario re-canjea
        // al reabrir desde el bot, que trae initData fresca.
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
        // Canje rechazado (initData inválida/expirada) o sin red: sin
        // sesión — la pantalla de elección guía al usuario (y el próximo
        // arranque reintenta el canje con initData fresca del bot).
        setIsLoading(false);
        return;
      }

      // Mini-app QvaPay y Web/PWA comparten la MISMA sesión (B2: cookie
      // HttpOnly '__Host-' de sesión opaca; localStorage queda como
      // transporte alternativo del webview de QvaPay / transicional en
      // web: el token persistido es el OPACO de la sesión, B6).
      if (detectedPlatform === 'web' || detectedPlatform === 'qvapay') {
        const savedToken = localStorage.getItem(WEB_TOKEN_KEY);
        const savedUser = localStorage.getItem(WEB_USER_KEY);
        const capacitor = isCapacitorNative();
        const apkWebview = !capacitor && isAndroidWebView();
        // B4/B6: el nonce solo existe en la URL si el login lo trajo del
        // shell de la APK (el webview corre en el origen público y no
        // comparte localStorage con el shell).
        const shellNonce = apkWebview ? readShellNonceFromUrl() : '';

        // ---- Caso A (B2/B6): PRIORIDAD COOKIE. Sondeo del servidor SIN
        // Bearer: solo la cookie HttpOnly (si existe) viaja en la
        // petición — es la única forma de saber si está operativa, porque
        // el JS no puede leerla por diseño. El webview de la APK vuelve
        // del Google-redirect con la cookie recién fijada por el
        // callback (B6: sin token en la URL).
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
          // Un Bearer alternativo que hubiera quedado es redundante: la
          // cookie demostró estar operativa — se retira.
          if (savedToken) {
            try {
              localStorage.removeItem(WEB_TOKEN_KEY);
            } catch {
              /* localStorage bloqueado */
            }
          }
          if (googleReturn) {
            // Login completo vía Google-redirect: reflejar los flags del
            // store igual que los handlers interactivos.
            const store = useAppStore.getState();
            store.setRegistered(true);
            store.setTipsCompleted(Boolean(probe.user?.tipsCompleted));
            store.setUserData({
              username: probe.user?.username ?? '',
              loftName: probe.user?.loftName ?? null,
              loftPhoto: probe.user?.loftPhoto ?? null,
              location: probe.user?.location ?? null,
            });
            // Webview de la APK volviendo del Google-redirect: devolver
            // la sesión al SHELL por App Link verificado (link-code +
            // nonce — B4). Navega a /auth/complete?code=…&nonce=… SIN
            // token en la URL (B6: sin deep link legacy).
            if (apkWebview && shellNonce) {
              await returnSessionToShell(shellNonce);
              // Si el link-code falló, la sesión queda como web normal
              // en el webview (el usuario reintenta desde el shell).
            }
          }
          setIsLoading(false);
          return;
        }

        // ---- Caso B: sin cookie utilizable (no existe, expiró o el
        // navegador la bloqueó). ¿Hay token alternativo? (sesión previa
        // en localStorage — opaco — o el token nativo del shell).
        // B5: el SHELL de la APK ya tiene su token en el storage seguro
        // (caché, cargado al arrancar — la migración legacy→opaco ya
        // corrió o no había legacy). Con token nativo NO hay caso
        // "cookie": el Bearer nativo es EL transporte del shell.
        const nativeToken = capacitor ? getNativeTokenSync() : null;
        const fallbackToken = savedToken || nativeToken;
        if (!fallbackToken) {
          // Sin sesión de ningún tipo: pantalla de acceso (histórico).
          setIsLoading(false);
          return;
        }

        // Persistir como transporte alternativo: la cookie no está
        // disponible, así que el Bearer sostiene esta sesión (qvapay sin
        // cookies: permanente; web: transicional hasta el próximo login).
        // B5: en el SHELL no se escribe localStorage — el token ya vive
        // en el storage seguro; localStorage queda sin token.
        if (capacitor) {
          try {
            localStorage.removeItem(WEB_TOKEN_KEY);
          } catch {
            /* localStorage bloqueado */
          }
        } else {
          try {
            localStorage.setItem(WEB_TOKEN_KEY, fallbackToken);
          } catch {
            /* localStorage bloqueado */
          }
        }

        try {
          // Validar la sesión CONTRA EL SERVIDOR con Bearer (apiFetch lo
          // adjunta solo; el endpoint acepta el token opaco — B6).
          const res = await apiFetch('/api/auth/session');

          if (res.ok) {
            const data = await res.json();
            setSessionMode('bearer');
            setToken(fallbackToken);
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
          } else {
            logout();
          }
        } catch {
          // Sin red: usar la copia local (fallback offline).
          if (savedUser) {
            try {
              const parsedUser = JSON.parse(savedUser);
              setSessionMode('bearer');
              setToken(fallbackToken);
              setUser(parsedUser);
            } catch {
              logout();
            }
          } else {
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

  // B4/B6 (plan fase 1, PG-10) — App Link verificado: el retorno del
  // login navega a https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
  // (verificado contra assetlinks.json): MainActivity lo recibe como
  // appUrlOpen y AQUÍ el shell canjea code+nonce en /api/auth/exchange
  // por una sesión NATIVA propia (token opaco rotatorio). El esquema
  // custom palomagest:// se RETIRÓ en B6 — el JWT ya no vuelve a viajar
  // por deep link (tras 2 versiones de APK con dual soporte).
  // Solo en el shell nativo (bridge presente).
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
          // B4/B6: App Link https://gestiondepalomares.cu/auth/complete?code=…&nonce=…
          // (único retorno atendido: el esquema custom palomagest:// se
          // retiró del manifest y del cliente en B6)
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
            /* URL malformada: se ignora */
          }

          if (!appLinkCode || !appLinkNonce) return;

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
  // también cuenta como autenticado.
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
