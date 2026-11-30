// ============================================
// TESTS B5 — ALMACENAMIENTO SEGURO + MIGRACIÓN LEGACY (plan fase 1)
// ============================================
// Cubre el bloque B5 (docs/plan-fase1-sesiones.md §B5) — PG-05:
//
//   1. native-token.ts (el módulo nuevo):
//      - setNativeToken/clearNativeToken/getNativeTokenSync: caché en
//        memoria + storage seguro (plugin mockeado) — el token NUNCA
//        toca localStorage.
//      - migrateLegacyToSecureStorage: JWT legacy en localStorage →
//        canje /api/auth/refresh (Bearer legacy + body {kind:'native',
//        platform:'android'}) → opaco en storage seguro + WIPE de
//        localStorage + marca de migración. Fallos: 401 limpia el
//        residuo muerto; 429/5xx/sin red conservan el legacy (se
//        reintenta al próximo arranque). Idempotente con la marca y sin
//        legacy (null).
//   2. Integración con api.ts:
//      - readWebToken: en el shell prefiere el token NATIVO (caché) al
//        legacy de localStorage.
//      - hasClientSession: cuenta el token nativo (F2-fix en APK).
//      - clearWebSession: limpia también el storage seguro + la marca
//        de migración (logout en el shell).
//      - revokeSessionOnServer: revoca con el token NATIVO del shell.
//   3. Fuera del shell (web/PWA/Telegram): todo es no-op — la sesión
//      de esos canales NO se toca (cookie/Bearer legacy intactos).
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// URL absoluta para fetch de Node (mismo convenio que session-b2/b3/b4).
process.env.NEXT_PUBLIC_APP_URL = 'https://palomagest.test';

// ============================================
// Entorno del SHELL simulado: puente Capacitor + plugin de storage
// ============================================
const storageBacking = new Map<string, string>();

vi.mock('capacitor-secure-storage-plugin', () => ({
  SecureStoragePlugin: {
    get: vi.fn(async ({ key }: { key: string }) => {
      if (!storageBacking.has(key)) {
        throw new Error('Item with given key does not exist');
      }
      return { value: storageBacking.get(key) };
    }),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      storageBacking.set(key, value);
      return { value: true };
    }),
    remove: vi.fn(async ({ key }: { key: string }) => {
      if (!storageBacking.has(key)) {
        throw new Error('Item with given key does not exist');
      }
      storageBacking.delete(key);
      return { value: true };
    }),
    clear: vi.fn(async () => {
      storageBacking.clear();
      return { value: true };
    }),
  },
}));

// Re-importar el módulo bajo test con el entorno de shell ya armado.
// (vi.resetModules en beforeEach para aislar la caché en memoria
// entre tests.)
async function importModules(capacitor: boolean) {
  vi.resetModules();
  vi.stubGlobal('window', {
    ...(globalThis as Record<string, unknown>),
    Capacitor: capacitor ? { isNativePlatform: () => true } : undefined,
    localStorage,
  });
  const nativeToken = await import('@/lib/native-token');
  const api = await import('@/lib/api');
  return { nativeToken, api };
}

const LEGACY_JWT = 'eyJhbGciOiJIUzI1NiJ9.payload-mock.sig';
const OPAQUE_NATIVE = 'token-opaco-nativo-rotado-48-chars';

describe('B5 · native-token.ts — storage seguro (Keystore)', () => {
  beforeEach(() => {
    localStorage.clear();
    storageBacking.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('setNativeToken: caché + storage seguro — localStorage JAMÁS recibe el token', async () => {
    const { nativeToken } = await importModules(true);
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    // Caché en memoria disponible al instante (apiFetch la lee)
    expect(nativeToken.getNativeTokenSync()).toBe(OPAQUE_NATIVE);
    // Storage seguro (Keystore) lo tiene…
    expect(storageBacking.get('palomagest-native-session')).toBe(OPAQUE_NATIVE);
    // …y localStorage NUNCA
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem('palomagest-desktop-token')).toBeNull();
  });

  it('initNativeToken: carga el token del storage seguro a la caché al arrancar', async () => {
    const { nativeToken } = await importModules(true);
    storageBacking.set('palomagest-native-session', OPAQUE_NATIVE);
    const loaded = await nativeToken.initNativeToken();
    expect(loaded).toBe(OPAQUE_NATIVE);
    expect(nativeToken.getNativeTokenSync()).toBe(OPAQUE_NATIVE);
    // Idempotente: segunda carga no rompe
    expect(await nativeToken.initNativeToken()).toBe(OPAQUE_NATIVE);
  });

  it('initNativeToken sin token (primer arranque): null sin error', async () => {
    const { nativeToken } = await importModules(true);
    expect(await nativeToken.initNativeToken()).toBeNull();
  });

  it('clearNativeToken: limpia caché + storage seguro', async () => {
    const { nativeToken } = await importModules(true);
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    await nativeToken.clearNativeToken();
    expect(nativeToken.getNativeTokenSync()).toBeNull();
    expect(storageBacking.has('palomagest-native-session')).toBe(false);
  });

  it('fuera del shell (web): init/clear son no-op y set solo toca la caché', async () => {
    const { nativeToken } = await importModules(false);
    expect(await nativeToken.initNativeToken()).toBeNull();
    // setNativeToken fuera del shell: caché sí (tests), storage NO
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    expect(storageBacking.size).toBe(0);
    await nativeToken.clearNativeToken();
    expect(nativeToken.getNativeTokenSync()).toBeNull();
  });
});

describe('B5 · migrateLegacyToSecureStorage (migración transparente)', () => {
  beforeEach(() => {
    localStorage.clear();
    storageBacking.clear();
    vi.clearAllMocks();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('JWT legacy en localStorage → canje refresh kind native → opaco en storage + WIPE + marca', async () => {
    const { nativeToken } = await importModules(true);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);

    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        return new Response(
          JSON.stringify({ success: true, sessionMode: 'opaque', token: OPAQUE_NATIVE, expiresAt: '2026-12-07T00:00:00.000Z' }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      })
    );

    const result = await nativeToken.migrateLegacyToSecureStorage();
    expect(result).toEqual({ ok: true, token: OPAQUE_NATIVE });

    // Canje con el contrato exacto del refresh (B1): Bearer legacy +
    // body {kind:'native', platform:'android'}
    const call = calls.find((c) => c.url.endsWith('/api/auth/refresh'));
    expect(call).toBeDefined();
    expect(new Headers(call!.init.headers).get('authorization')).toBe(`Bearer ${LEGACY_JWT}`);
    expect(JSON.parse(String(call!.init.body))).toEqual({ kind: 'native', platform: 'android' });

    // El opaco vive en el storage seguro y la caché — no en localStorage
    expect(storageBacking.get('palomagest-native-session')).toBe(OPAQUE_NATIVE);
    expect(nativeToken.getNativeTokenSync()).toBe(OPAQUE_NATIVE);
    // WIPE del localStorage del token + marca de migración
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem('palomagest-native-migrated')).toBe('1');

    // Idempotente: ya migrado (marca) → null sin canjear otra vez
    const calls2: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        calls2.push(String(url));
        return new Response('{}', { status: 200 });
      })
    );
    expect(await nativeToken.migrateLegacyToSecureStorage()).toBeNull();
    expect(calls2).toHaveLength(0);
  });

  it('sin legacy en localStorage (arranque limpio o ya migrado): null sin tocar la red', async () => {
    const { nativeToken } = await importModules(true);
    const spy = vi.fn();
    vi.stubGlobal('fetch', spy);
    expect(await nativeToken.migrateLegacyToSecureStorage()).toBeNull();
    expect(spy).not.toHaveBeenCalled();
  });

  it('canje falla con 401 (JWT muerto): residuo limpiado y NO reintentado', async () => {
    const { nativeToken } = await importModules(true);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'No autorizado' }), { status: 401 }))
    );
    expect(await nativeToken.migrateLegacyToSecureStorage()).toEqual({ ok: false });
    // El residuo muerto se limpia para no reintentar en cada arranque
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem('palomagest-native-migrated')).toBe('1');
  });

  it('canje falla sin red / 429: legacy CONSERVADO (reintento al próximo arranque)', async () => {
    const { nativeToken } = await importModules(true);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);

    // Sin red
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      })
    );
    expect(await nativeToken.migrateLegacyToSecureStorage()).toEqual({ ok: false });
    expect(localStorage.getItem('palomagest-web-token')).toBe(LEGACY_JWT);

    // 429 (rate limit): conservar también
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 429 }))
    );
    expect(await nativeToken.migrateLegacyToSecureStorage()).toEqual({ ok: false });
    expect(localStorage.getItem('palomagest-web-token')).toBe(LEGACY_JWT);
    // Sin marca: el próximo arranque reintenta
    expect(localStorage.getItem('palomagest-native-migrated')).toBeNull();
  });

  it('fuera del shell: null (la web no migra su sesión aquí)', async () => {
    const { nativeToken } = await importModules(false);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);
    expect(await nativeToken.migrateLegacyToSecureStorage()).toBeNull();
    // El legacy de la web queda intacto (su migración es la cookie B2)
    expect(localStorage.getItem('palomagest-web-token')).toBe(LEGACY_JWT);
  });

  it('token nativo ya presente + residuo legacy: limpia el residuo sin canjear', async () => {
    const { nativeToken } = await importModules(true);
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);

    const spy = vi.fn(async () => new Response('{}', { status: 200 }));
    vi.stubGlobal('fetch', spy);
    expect(await nativeToken.migrateLegacyToSecureStorage()).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(localStorage.getItem('palomagest-web-token')).toBeNull();
    expect(localStorage.getItem('palomagest-native-migrated')).toBe('1');
  });
});

describe('B5 · integración con api.ts (shell)', () => {
  beforeEach(() => {
    localStorage.clear();
    storageBacking.clear();
    vi.clearAllMocks();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('readWebToken: el token NATIVO tiene prioridad sobre el legacy de localStorage', async () => {
    const { nativeToken, api } = await importModules(true);
    localStorage.setItem('palomagest-web-token', LEGACY_JWT);
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    // hasClientSession/clearWebSession son las vías públicas que usan
    // readWebToken — la prueba de fuego: una petición autenticada lleva
    // el nativo, no el legacy (apiFetch interna). Se prueba vía el
    // helper expuesto indirectamente: el Bearer del revoke.
    expect(api.hasClientSession()).toBe(true);
    const calls: Array<{ url: string; init: RequestInit }> = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url: String(url), init });
        return new Response('{}', { status: 200 });
      })
    );
    api.revokeSessionOnServer();
    const logout = calls.find((c) => c.url.endsWith('/api/auth/logout'));
    expect(logout).toBeDefined();
    expect(new Headers(logout!.init.headers).get('authorization')).toBe(`Bearer ${OPAQUE_NATIVE}`);
  });

  it('clearWebSession: limpia el storage seguro y la marca de migración (logout del shell)', async () => {
    const { nativeToken, api } = await importModules(true);
    await nativeToken.setNativeToken(OPAQUE_NATIVE);
    localStorage.setItem('palomagest-native-migrated', '1');
    localStorage.setItem('palomagest-web-user', '{"username":"Reidel"}');

    api.clearWebSession();
    // clearNativeToken es best-effort async (void): flush de microtasks
    await new Promise((r) => setTimeout(r, 0));

    expect(nativeToken.getNativeTokenSync()).toBeNull();
    expect(storageBacking.has('palomagest-native-session')).toBe(false);
    expect(localStorage.getItem('palomagest-native-migrated')).toBeNull();
    expect(localStorage.getItem('palomagest-web-user')).toBeNull();
  });

  it('hasClientSession en web SIN token nativo: marca cookie y legacy intactos', async () => {
    const { api } = await importModules(false);
    localStorage.setItem('palomagest-web-session', 'cookie');
    expect(api.hasClientSession()).toBe(true);
  });
});
