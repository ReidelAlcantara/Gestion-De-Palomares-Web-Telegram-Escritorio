// ============================================
// APK UPDATER - PalomaGest
// ============================================
// Auto-actualización de la app Android (APK) desde GitHub Releases.
//
// Flujo completo (solo en APK nativa / Capacitor):
//   1. Al iniciar, la app llama a GET /api/release (proxy de
//      GitHub Releases desplegado en Vercel)
//   2. Si la versión del release > versión compilada en la APK
//      → el UpdateDialog muestra "Actualizar ahora" / "Después"
//   3. "Actualizar ahora" →
//        a. Comprueba el permiso de instalar apps (Android 8+)
//        b. Abre Ajustes si falta el permiso
//        c. Descarga el APK con DownloadManager (progreso visible)
//        d. Lanza el instalador nativo de Android
//
// El plugin nativo (ApkUpdaterPlugin.java) vive en android/app/src/main/java/
// y se registra en MainActivity. En web/PWA/Telegram este módulo es un no-op.
// ============================================
import { registerPlugin, Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { APP_VERSION } from '@/lib/version';

// --------------------------------------------
// Registro del plugin nativo (Android)
// --------------------------------------------
interface ApkUpdaterPlugin {
  /** ¿Tiene la app permiso para instalar paquetes? (Android 8+) */
  checkInstallPermission(): Promise<{ canInstall: boolean }>;
  /** Abre Ajustes → "Instalar apps desconocidas" y espera el retorno */
  requestInstallPermission(): Promise<{ granted: boolean }>;
  /** Descarga el APK con DownloadManager (emite eventos 'progress').
   *  P0-A2: sha256 opcional — el plugin nativo verifica el digest
   *  ANTES de exponer el archivo al instalador. */
  download(options: { url: string; fileName?: string; sha256?: string | null }): Promise<{ fileUri: string }>;
  /** Lanza el instalador de Android para el APK descargado */
  install(options: { fileUri?: string }): Promise<void>;
  /** Cancela la descarga en curso (si la hay) */
  cancel(): Promise<void>;
  /** Evento: progreso de descarga (0-100) */
  addListener(
    eventName: 'progress',
    listener: (data: { progress: number; bytesDownloaded?: number; bytesTotal?: number }) => void
  ): Promise<PluginListenerHandle>;
  /** Evento: la descarga terminó con éxito */
  addListener(eventName: 'downloadComplete', listener: () => void): Promise<PluginListenerHandle>;
  /** Elimina todos los listeners del plugin */
  removeAllListeners(): Promise<void>;
}

export const ApkUpdater = registerPlugin<ApkUpdaterPlugin>('ApkUpdater');

// --------------------------------------------
// Detección de plataforma nativa
// --------------------------------------------
export function isNativeApp(): boolean {
  if (typeof window === 'undefined') return false;
  // @ts-ignore - Capacitor inyecta window.Capacitor en la APK
  return !!(window as any).Capacitor?.isNativePlatform?.();
}

/** ¿El plugin nativo de actualización está disponible? */
export function updaterAvailable(): boolean {
  return isNativeApp() && Capacitor.isPluginAvailable('ApkUpdater');
}

// --------------------------------------------
// Comparación de versiones semánticas
// --------------------------------------------
export function isNewerVersion(remote: string, local: string): boolean {
  const r = remote.replace(/^v/i, '').split('.').map(Number);
  const l = local.replace(/^v/i, '').split('.').map(Number);
  for (let i = 0; i < Math.max(r.length, l.length); i++) {
    const rv = r[i] || 0;
    const lv = l[i] || 0;
    if (rv > lv) return true;
    if (rv < lv) return false;
  }
  return false;
}

// --------------------------------------------
// Información del último release (via /api/release)
// --------------------------------------------
export interface ReleaseInfo {
  available: boolean;
  version: string;
  tag: string;
  name: string;
  notes: string;
  apkUrl: string | null;
  apkSize: number | null;
  /** P0-A2: SHA-256 del asset según GitHub (formato "sha256:<hex>")
   *  o null cuando no está disponible (respaldo local). El plugin
   *  nativo lo verifica tras la descarga. */
  apkSha256: string | null;
  publishedAt: string | null;
  changelog: {
    version: string;
    date: string;
    title: string;
    changes: string[];
  } | null;
  currentVersion: string;
}

/**
 * Consulta el último release publicado en GitHub (a través del
 * backend en Vercel). Usa apiFetch para resolver la URL absoluta
 * cuando se ejecuta dentro de la APK.
 */
export async function fetchLatestRelease(): Promise<ReleaseInfo | null> {
  try {
    // Import dinámico para evitar ciclo con api.ts en SSR
    const { apiFetch } = await import('@/lib/api');
    const res = await apiFetch('/api/release', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = await res.json();
    return data as ReleaseInfo;
  } catch {
    // Silencioso: sin red no hay actualización posible
    return null;
  }
}

/**
 * ¿Hay una actualización disponible para esta instalación?
 * Solo significativo en APK nativa: compara la versión compilada
 * (APP_VERSION) con la del último release de GitHub.
 *
 * v4.9.0 (PG-15, auditoría 2026-11-28): SIN SHA-256 VERIFICABLE NO HAY
 * ACTUALIZACIÓN. Un release cuyo digest no esté disponible (API de
 * GitHub caída o asset sin digest) no se ofrece: nunca se descarga ni
 * instala un artefacto cuya integridad no se pueda comprobar.
 */
export async function checkForUpdate(): Promise<ReleaseInfo | null> {
  const release = await fetchLatestRelease();
  if (!release?.apkUrl) return null;
  if (!release.apkSha256) return null; // digest ausente → artefacto inverificable
  if (!isNewerVersion(release.version, APP_VERSION)) return null;
  return release;
}

// --------------------------------------------
// Progreso de descarga (eventos del plugin nativo)
// --------------------------------------------
export type ProgressListener = (progress: {
  progress: number; // 0-100
  bytesDownloaded?: number;
  bytesTotal?: number;
}) => void;

export function onDownloadProgress(listener: ProgressListener) {
  return ApkUpdater.addListener('progress', (data) => {
    listener({
      progress: Math.min(100, Math.max(0, data?.progress ?? 0)),
      bytesDownloaded: data?.bytesDownloaded,
      bytesTotal: data?.bytesTotal,
    });
  });
}

// --------------------------------------------
// Orquestación completa: permiso → descarga → instalación
// --------------------------------------------
export type UpdateStep = 'idle' | 'permission' | 'downloading' | 'ready' | 'installing' | 'error';

export interface UpdateFlowHandlers {
  onStep?: (step: UpdateStep) => void;
  onProgress?: (progress: number) => void;
  onError?: (message: string) => void;
}

/**
 * Ejecuta el flujo completo de actualización nativa.
 * Devuelve true si el instalador del sistema se lanzó con éxito.
 *
 * v4.9.0 (PG-15): el SHA-256 es OBLIGATORIO — sin digest válido no se
 * inicia la descarga (defensa en profundidad: /api/release ya no
 * ofrece releases sin digest y el plugin nativo también lo exige).
 */
export async function runNativeUpdate(
  apkUrl: string,
  version: string,
  handlers: UpdateFlowHandlers = {},
  apkSha256?: string | null
): Promise<boolean> {
  const { onStep, onProgress, onError } = handlers;

  const digest = (apkSha256 ?? '').replace(/^sha256:/i, '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(digest)) {
    onStep?.('error');
    onError?.(
      'La actualización no incluye la huella de integridad (SHA-256) del archivo. Por seguridad, no se puede instalar. Inténtalo más tarde.'
    );
    return false;
  }

  try {
    // 1) Permiso de instalación (Android 8+ exige "apps desconocidas")
    onStep?.('permission');
    const perm = await ApkUpdater.checkInstallPermission();
    if (!perm.canInstall) {
      // Abre Ajustes del sistema y espera a que el usuario vuelva
      const result = await ApkUpdater.requestInstallPermission();
      if (!result.granted) {
        onError?.(
          'Necesitas permitir "Instalar apps desconocidas" para PalomaGest en Ajustes para poder actualizar.'
        );
        return false;
      }
    }

    // 2) Descarga del APK con progreso
    onStep?.('downloading');
    const progressSub = await onDownloadProgress((p) => onProgress?.(p.progress));
    try {
      const fileName = `palomagest-v${version.replace(/^v/i, '')}.apk`;
      // P0-A2 + v4.9.0 (PG-15): sha256 OBLIGATORIO — el plugin nativo
      // verifica el digest antes de permitir la instalación
      const { fileUri } = await ApkUpdater.download({ url: apkUrl, fileName, sha256: digest });
      onProgress?.(100);
      onStep?.('ready');

      // 3) Lanzar el instalador nativo de Android
      onStep?.('installing');
      await ApkUpdater.install({ fileUri });
      return true;
    } finally {
      progressSub.remove();
    }
  } catch (err: any) {
    onStep?.('error');
    onError?.(err?.message || 'No se pudo completar la descarga. Comprueba tu conexión e inténtalo de nuevo.');
    return false;
  }
}
