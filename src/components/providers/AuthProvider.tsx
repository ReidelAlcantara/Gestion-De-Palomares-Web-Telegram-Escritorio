// ============================================
// AUTH PROVIDER - PalomaGest
// Proveedor de autenticación unificado multiplataforma.
// - Telegram: initData del TelegramProvider (automática) O sesión
//   JWT QvaPay a elección del usuario (F6, plan v1.1 §7-F6)
// - Web/PWA/APK/mini-app QvaPay: usa JWT token almacenado en localStorage
// - Browser: sin autenticación (modo desarrollo)
//
// v4.2.0 — bootstrap de sesión por hash (#palomagest-token=…):
//   el login con Google en modo redirect vuelve del servidor con el
//   JWT en el fragment de la URL. Aquí se consume al arrancar, se
//   persiste y se limpia la URL antes de continuar con el flujo
//   normal de validación de sesión. Si el WebView es el de la APK
//   (sin puente Capacitor en el origen público), se devuelve la
//   sesión al shell nativo por deep link palomagest://auth.
// ============================================
'use client';

import { apiFetch, clearWebSession, WEB_USER_KEY } from '@/lib/api';
import { createContext, useContext, useEffect, useState, ReactNode, useCallback } from 'react';
import { detectPlatform, type Platform } from '@/lib/platform';
import { useTelegram } from './TelegramProvider';
import { useAppStore } from '@/store/app-store';
import { clearUserScopedGlobalCache } from '@/lib/sync/global-cache';
import { clearOnboardingFlags } from '@/lib/flow';
import {
  getTelegramIdentityChoice,
  setTelegramIdentityChoice,
  clearTelegramIdentityChoice,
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
  login: () => {},
  logout: () => {},
});

export const useAuth = () => useContext(AuthContext);

const WEB_TOKEN_KEY = 'palomagest-web-token';
const HASH_TOKEN_PARAM = 'palomagest-token';
const HASH_ERROR_PARAM = 'palomagest-auth-error';
export const GOOGLE_ERROR_KEY = 'palomagest-google-error';

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * Consume el token/error de autenticación que el callback de Google
 * (modo redirect) dejó en el fragment de la URL. Persiste el token,
 * limpia el hash sin recargar y devuelve lo encontrado.
 */
function consumeAuthHash(): { token: string | null; error: string | null } {
  if (typeof window === 'undefined') return { token: null, error: null };
  const hash = window.location.hash;
  if (!hash || (!hash.includes(HASH_TOKEN_PARAM) && !hash.includes(HASH_ERROR_PARAM))) {
    return { token: null, error: null };
  }
  const params = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);
  const token = params.get(HASH_TOKEN_PARAM);
  const error = params.get(HASH_ERROR_PARAM);
  if (token) {
    try {
      localStorage.setItem(WEB_TOKEN_KEY, token);
    } catch {
      /* localStorage bloqueado */
    }
  }
  // El token nunca debe quedar en la barra de direcciones/historial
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
 * Retorno al shell nativo de la APK: al completar el flujo Google en
 * modo redirect, el WebView de la APK aterriza en la WEB (origen
 * público) sin puente Capacitor. Lo detectamos por heurística (UA con
 * "; wv" del WebView de Android y sin bridge) y disparamos el deep
 * link palomagest://auth#palomagest-token=… que MainActivity
 * (singleTask) recibe como appUrlOpen. Si nadie atiende el link
 * (p. ej. WebView de terceros), la página permanece como sesión web
 * normal: sin costo, sin bucles.
 */
function tryNativeReturn(token: string): void {
  try {
    // @ts-ignore - Capacitor inyecta el bridge solo en el origen local
    const hasBridge = !!(window as any).Capacitor?.isNativePlatform?.();
    if (hasBridge) return; // ya estamos en el shell nativo
    const isAndroidWebView = /;\s*wv\b/.test(navigator.userAgent);
    if (!isAndroidWebView) return; // navegador normal: sesión web
    window.location.href = `palomagest://auth#${HASH_TOKEN_PARAM}=${encodeURIComponent(token)}`;
  } catch {
    /* heurística best-effort */
  }
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [token, setToken] = useState<string | null>(null);
  const [platform, setPlatform] = useState<Platform>('browser');
  const telegram = useTelegram();

  // 2026-11-14 (auditoría): el token puede ser null — el canal Telegram
  // autentica por initData en cada petición (X-Telegram-Init-Data) y NO
  // emite JWT. Antes, AccountScreen llamaba login(data.token, …) con un
  // token inexistente y localStorage quedaba contaminado con el literal
  // "undefined" (restauraciones futuras de identidad QvaPay en el canal
  // fallaban al validar ese JWT fantasma).
  const login = useCallback((newToken: string | null, newUser: AuthUser) => {
    setToken(newToken);
    setUser(newUser);
    if (newToken) {
      localStorage.setItem(WEB_TOKEN_KEY, newToken);
    } else {
      localStorage.removeItem(WEB_TOKEN_KEY);
    }
    localStorage.setItem(WEB_USER_KEY, JSON.stringify(newUser));
  }, []);

  const logout = useCallback((reason: 'user' | 'auto' = 'auto') => {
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

      const detectedPlatform = detectPlatform();
      setPlatform(detectedPlatform);

      if (detectedPlatform === 'telegram') {
        // F6 (plan v1.1 §7-F6): el usuario del canal Telegram pudo elegir
        // QvaPay como identidad. Con esa elección, la sesión es el MISMO
        // JWT de 30 días que usa la web (obtenido con el código de F5 y
        // canjeado desde la mini-app de QvaPay) — se restaura igual.
        // Sin elección (usuarios existentes), initData sigue mandando.
        if (getTelegramIdentityChoice() === 'qvapay') {
          const savedToken = localStorage.getItem(WEB_TOKEN_KEY);
          const savedUser = localStorage.getItem(WEB_USER_KEY);
          if (savedToken && savedUser) {
            try {
              const res = await apiFetch('/api/auth/desktop/session');
              if (res.ok) {
                const data = await res.json();
                setToken(savedToken);
                setUser(data.user);
              } else {
                // JWT inválido/revocado: volver a la pantalla de elección
                logout();
              }
            } catch {
              // Sin red: usar la copia local (offline-first del canal)
              try {
                const parsedUser = JSON.parse(savedUser);
                setToken(savedToken);
                setUser(parsedUser);
              } catch {
                logout();
              }
            }
          }
        }
        setIsLoading(false);
        return;
      }

      // Mini-app QvaPay y Web/PWA comparten la MISMA sesión JWT
      // (localStorage del webview de QvaPay persiste entre aperturas;
      // el token lo emite /api/auth/qvapay en F3, con el mismo formato
      // que el de Google — plan §7-F3). Se restaura igual que en web.
      if (detectedPlatform === 'web' || detectedPlatform === 'qvapay') {
        // v4.2.0: sesión entregada por el callback de Google (redirect);
        // F7: ya consumida arriba (antes de detectar plataforma).
        const savedToken = localStorage.getItem(WEB_TOKEN_KEY);
        const savedUser = localStorage.getItem(WEB_USER_KEY);

        // F7: un retorno de Google-redirect puede llegar SIN usuario
        // guardado (primera sesión del dispositivo): el JWT del hash se
        // valida igual contra el servidor y el usuario que responde se
        // persiste como copia local. Antes se exigía savedUser y el
        // login recién estrenado se descartaba silenciosamente.
        if (savedToken && (savedUser || hashToken)) {
          try {
            const res = await apiFetch('/api/auth/desktop/session');

            if (res.ok) {
              const data = await res.json();
              setToken(savedToken);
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
                // APK: devolver la sesión al shell nativo por deep link
                tryNativeReturn(savedToken);
              }
            } else {
              logout();
            }
          } catch {
            // Sin red: usar la copia local (fallback offline).
            // F7: si venimos del hash de Google sin copia previa, NO se
            // hace logout — el JWT recién obtenido se conserva para que
            // el próximo arranque con red lo valide (hacer logout aquí
            // tiraría el login que el usuario acaba de completar).
            if (savedUser) {
              try {
                const parsedUser = JSON.parse(savedUser);
                setToken(savedToken);
                setUser(parsedUser);
              } catch {
                logout();
              }
            } else if (!hashToken) {
              logout();
            }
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
  // ============================================
  useEffect(() => {
    if (typeof window === 'undefined') return;
    // @ts-ignore - Capacitor inyecta el bridge solo en el shell nativo
    const hasBridge = !!(window as any).Capacitor?.isNativePlatform?.();
    if (!hasBridge) return;

    let disposed = false;
    import('@capacitor/app')
      .then(({ App }) => {
        if (disposed) return;
        App.addListener('appUrlOpen', ({ url }: { url: string }) => {
          const deepToken = tokenFromUrlLike(url);
          if (!deepToken) return;
          try {
            localStorage.setItem(WEB_TOKEN_KEY, deepToken);
          } catch {
            return;
          }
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

  // F6: en Telegram, la fuente de sesión depende de la elección:
  // 'qvapay' → JWT · 'logged-out' → ninguna · sin elección → initData
  // (comportamiento histórico; los usuarios existentes no se desloguean).
  const isAuthenticated = platform === 'telegram'
    ? isTelegramAuthenticated({
        choice: telegramIdentityChoice,
        hasTelegramUser: !!telegram.user,
        hasToken: !!token,
      })
    : !!token;

  return (
    <AuthContext.Provider value={{
      user,
      isAuthenticated,
      isLoading,
      platform,
      token,
      login,
      logout,
    }}>
      {children}
    </AuthContext.Provider>
  );
}
