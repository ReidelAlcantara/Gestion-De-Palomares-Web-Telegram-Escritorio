// ============================================
// TOKEN NATIVO EN ALMACENAMIENTO SEGURO (B5, plan fase 1 — PG-05)
// ============================================
// El shell de la APK deja de guardar el token de sesión en
// localStorage (ilegible para XSS, pero legible para cualquier otro
// código con acceso al WebView y sobrevive en backups de apps):
// a partir de B5 el token opaco rotatorio vive en el almacenamiento
// seguro respaldado por el Keystore de Android
// (capacitor-secure-storage-plugin: cifrado con clave del
// AndroidKeyStore, exclusiva de la app y no exportable).
//
// Contraste con lo que había: JWT de 30 días en localStorage (legible
// por XSS, no revocable por dispositivo). Ahora: token opaco
// rotatorio (7 d deslizantes / 30 de tope, revocable) cifrado en
// Keystore.
//
// Diseño (un solo token a la vez):
//   - Caché EN MEMORIA: apiFetch es síncrono al construir headers —
//     el token se lee una vez al arrancar (initNativeToken) y queda
//     en una variable del módulo; las escrituras actualizan caché y
//     storage en paralelo.
//   - FUERA de línea: la escritura al storage seguro es async y
//     best-effort — la caché ya tiene el token y el usuario sigue
//     trabajando; el storage se reconcilia al próximo arranque.
//   - La MIGRACIÓN transparente (legacy → opaco) vive en
//     migrateLegacyToSecureStorage(): el JWT de localStorage se
//     canjea por una sesión nativa en /api/auth/refresh y el
//     localStorage se limpia por completo (wipe).
//
// NOTA API del plugin: get/remove RECHAZAN si la clave no existe —
// se tratan como «sin token», no como error.
// ============================================

/** Clave del token nativo dentro del storage seguro. */
const NATIVE_TOKEN_KEY = 'palomagest-native-session';

/** Marca no sensible de migración completada (localStorage, B5). */
export const MIGRATION_DONE_KEY = 'palomagest-native-migrated';

/** Caché en memoria del token nativo (se llena al arrancar). */
let nativeTokenCache: string | null = null;
let nativeTokenLoaded = false;

/** ¿Estamos en el shell nativo de la APK (puente Capacitor)? */
function isCapacitorNative(): boolean {
  if (typeof window === 'undefined') return false;
  return !!(window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } })
    .Capacitor?.isNativePlatform?.();
}

/**
 * Lee el token del storage seguro → caché (idempotente).
 * Se llama una vez al arrancar el shell (antes del primer apiFetch);
 * en web es un no-op (la sesión viaja por cookie/Bearer de localStorage).
 */
export async function initNativeToken(): Promise<string | null> {
  if (!isCapacitorNative()) return null;
  if (nativeTokenLoaded) return nativeTokenCache;
  nativeTokenLoaded = true;
  try {
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    const { value } = await SecureStoragePlugin.get({ key: NATIVE_TOKEN_KEY });
    nativeTokenCache = value || null;
  } catch {
    // Clave inexistente (primer arranque) o storage bloqueado:
    // sin token — la migración/login lo escribirán.
    nativeTokenCache = null;
  }
  return nativeTokenCache;
}

/**
 * Token nativo sincrono (caché en memoria). Lo usa apiFetch al
 * construir headers: null = no hay token nativo (cae al Bearer legacy
 * de localStorage durante la migración, o anónimo).
 */
export function getNativeTokenSync(): string | null {
  return nativeTokenCache;
}

/**
 * Escribe el token nativo: caché en memoria + storage seguro
 * (best-effort, async). Devuelve el propio token para encadenar.
 */
export async function setNativeToken(token: string): Promise<string> {
  nativeTokenCache = token;
  if (!isCapacitorNative()) return token; // web: solo caché (tests)
  try {
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    await SecureStoragePlugin.set({ key: NATIVE_TOKEN_KEY, value: token });
  } catch {
    /* storage no disponible: la caché sostiene la sesión */
  }
  return token;
}

/**
 * Limpia el token nativo (logout): caché + storage seguro.
 * Best-effort — el logout local nunca falla por el storage.
 */
export async function clearNativeToken(): Promise<void> {
  nativeTokenCache = null;
  if (!isCapacitorNative()) return;
  try {
    const { SecureStoragePlugin } = await import('capacitor-secure-storage-plugin');
    await SecureStoragePlugin.remove({ key: NATIVE_TOKEN_KEY }).catch(() => {
      // Clave inexistente (nunca se escribió) — ya está limpia.
    });
  } catch {
    /* plugin no disponible: sin storage que limpiar */
  }
}

// ============================================
// MIGRACIÓN TRANSPARENTE LEGACY → SEGURO (B5, plan fase 1)
// ============================================
/**
 * Canje silencioso del token LEGACY (JWT en localStorage) por una
 * sesión NATIVA opaca en el storage seguro:
 *
 *   POST /api/auth/refresh  (Authorization: Bearer <legacy>)
 *   body { kind: 'native', platform: 'android' }
 *   → { token, expiresAt }  (nunca Set-Cookie: kind native)
 *
 * Después: WIPE del localStorage del token (y del legado del
 * escritorio) y marca no sensible de migración completada. El
 * usuario no ve nada: el mismo arranque sigue con la sesión viva.
 *
 * - null: no había legacy que migrar (primer arranque limpio o ya
 *   migrado) — el caller sigue su flujo normal.
 * - { ok: true, token }: migrado; el token ya está en caché+storage.
 * - { ok: false }: había legacy pero el canje falló (JWT muerto,
 *   offline) — se conserva el legacy en localStorage (se reintenta
 *   al próximo arranque; el Bearer legacy sigue autenticando).
 */
export async function migrateLegacyToSecureStorage(): Promise<
  { ok: true; token: string } | { ok: false } | null
> {
  if (!isCapacitorNative()) return null; // solo el shell de la APK
  if (typeof window === 'undefined') return null;

  // ¿Ya migrado? (marca no sensible — el token NUNCA vuelve a
  // localStorage, la marca solo evita reintentos inútiles con el
  // localStorage ya limpio)
  if (localStorage.getItem(MIGRATION_DONE_KEY) === '1') return null;

  // ¿Legacy que migrar? (JWT u opaco pre-B5 en localStorage)
  const WEB_TOKEN_KEY = 'palomagest-web-token';
  const LEGACY_DESKTOP_TOKEN_KEY = 'palomagest-desktop-token';
  const legacy =
    localStorage.getItem(WEB_TOKEN_KEY) ?? localStorage.getItem(LEGACY_DESKTOP_TOKEN_KEY);
  if (!legacy) return null;

  // Ya hay token nativo en el storage seguro (migración de un arranque
  // previo que no llegó a marcar done — p. ej. offline en el set):
  // el legacy que quedó en localStorage es un residuo — se limpia.
  if (getNativeTokenSync()) {
    localStorage.removeItem(WEB_TOKEN_KEY);
    localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
    try {
      localStorage.setItem(MIGRATION_DONE_KEY, '1');
    } catch {
      /* localStorage bloqueado */
    }
    return null;
  }

  // Canje legacy → sesión nativa (el endpoint B1 acepta JWT legacy y
  // también opaco pre-B5: cualquier Bearer viejo rota a opaco).
  try {
    const res = await fetch(buildApiUrlForRefresh(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${legacy}`,
      },
      body: JSON.stringify({ kind: 'native', platform: 'android' }),
    });
    if (!res.ok) {
      // 401: JWT muerto → limpiar el residuo (no volverá a funcionar);
      // otros errores (429/5xx/sin red): conservar y reintentar luego.
      if (res.status === 401) {
        localStorage.removeItem(WEB_TOKEN_KEY);
        localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
        try {
          localStorage.setItem(MIGRATION_DONE_KEY, '1');
        } catch {
          /* localStorage bloqueado */
        }
      }
      return { ok: false };
    }
    const data = await res.json().catch(() => null);
    if (data?.success && typeof data.token === 'string') {
      await setNativeToken(data.token); // caché + storage seguro
      // WIPE del localStorage: el token ya no vive ahí
      localStorage.removeItem(WEB_TOKEN_KEY);
      localStorage.removeItem(LEGACY_DESKTOP_TOKEN_KEY);
      try {
        localStorage.setItem(MIGRATION_DONE_KEY, '1');
      } catch {
        /* localStorage bloqueado */
      }
      return { ok: true, token: data.token };
    }
    return { ok: false };
  } catch {
    // Sin red: conservar el legacy — se reintenta al próximo arranque
    // (el Bearer legacy sigue autenticando mientras tanto).
    return { ok: false };
  }
}

/** URL del refresh: misma regla que apiFetch (en el shell de la APK,
 * NEXT_PUBLIC_APP_URL horneada apunta al backend público; en web el
 * mismo origen). NUNCA una URL absoluta hardcodeada — el CSP del
 * propio origen la bloquearía en el dev server y otros despliegues. */
function buildApiUrlForRefresh(): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || '';
  return base ? `${base}/api/auth/refresh` : '/api/auth/refresh';
}
