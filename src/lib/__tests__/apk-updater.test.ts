// ============================================
// APK UPDATER — pruebas unitarias 5.0.1
// ============================================
// Auditoría pedida por el dueño (2026-12-26): la actualización in-app
// de la APK debe quedar cubierta por pruebas. Contratos puros sin
// montar nada: comparación de versiones, compuerta de digest
// (PG-15: sin SHA-256 no hay actualización) y orquestación con el
// plugin mockeado (permiso → descarga → instalación).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/lib/api', () => ({
  apiFetch: vi.fn(),
}));

// Mock del PLUGIN a la RAÍZ: interceptar registerPlugin de Capacitor
// para que el MÓDULO REAL de apk-updater construya ApkUpdater con la
// superficie mockeada (runNativeUpdate cierra sobre esa referencia).
vi.mock('@capacitor/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@capacitor/core')>();
  const plugin = {
    checkInstallPermission: vi.fn(),
    requestInstallPermission: vi.fn(),
    download: vi.fn(),
    install: vi.fn(),
    cancel: vi.fn(),
    addListener: vi.fn(async () => ({ remove: () => {} })),
    removeAllListeners: vi.fn(),
  };
  return {
    ...actual,
    registerPlugin: () => plugin,
    // Capacitor.isPluginAvailable no se usa en runNativeUpdate, pero
    // por coherencia del entorno mockeado:
    Capacitor: { ...(actual as { Capacitor?: object }).Capacitor, isPluginAvailable: () => true },
  };
});

import {
  isNewerVersion,
  checkForUpdate,
  runNativeUpdate,
  fetchLatestRelease,
  ApkUpdater,
} from '@/lib/apk-updater';

// ── Utilidad: release de prueba con digest válido ──
const VALID_SHA = 'a'.repeat(64);
const releaseFixture = (over: Record<string, unknown> = {}) => ({
  available: true,
  version: '5.0.2',
  tag: 'v5.0.2',
  name: 'PalomaGest 5.0.1',
  notes: 'Correcciones',
  apkUrl: 'https://github.com/ReidelAlcantara/PalomaGest-APK/releases/download/v5.0.2/PalomaGest-v5.0.2.apk',
  apkSize: 7_648_431,
  apkSha256: `sha256:${VALID_SHA}`,
  publishedAt: '2026-12-26T00:00:00Z',
  changelog: null,
  currentVersion: '5.0.0',
  ...over,
});

const { apiFetch } = await import('@/lib/api');
// Vista tipada del plugin mockeado (fns de vi)
const pluginMock = ApkUpdater as unknown as {
  checkInstallPermission: ReturnType<typeof vi.fn>;
  requestInstallPermission: ReturnType<typeof vi.fn>;
  download: ReturnType<typeof vi.fn>;
  install: ReturnType<typeof vi.fn>;
  cancel: ReturnType<typeof vi.fn>;
};

describe('isNewerVersion — comparación semántica del actualizador', () => {
  it('detecta mayor/minor/patch superiores', () => {
    expect(isNewerVersion('5.0.1', '5.0.0')).toBe(true);
    expect(isNewerVersion('5.1.0', '5.0.9')).toBe(true);
    expect(isNewerVersion('6.0.0', '5.9.9')).toBe(true);
  });

  it('misma versión, inferior o prefijo v: NO hay actualización', () => {
    expect(isNewerVersion('5.0.0', '5.0.0')).toBe(false);
    expect(isNewerVersion('v5.0.0', '5.0.0')).toBe(false);
    expect(isNewerVersion('4.99.9', '5.0.0')).toBe(false);
  });
});

describe('checkForUpdate — compuerta de integridad PG-15', () => {
  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
  });

  it('release NUEVO con digest válido → se ofrece la actualización', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: true,
      json: async () => releaseFixture(),
    } as unknown as Response);
    const rel = await checkForUpdate();
    expect(rel?.version).toBe('5.0.2');
    expect(rel?.apkSha256).toBe(`sha256:${VALID_SHA}`);
  });

  it('SIN digest (null) → NO se ofrece (nunca se instala artefacto inverificable)', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: true,
      json: async () => releaseFixture({ apkSha256: null }),
    } as unknown as Response);
    expect(await checkForUpdate()).toBeNull();
  });

  it('sin apkUrl o versión no superior → NO se ofrece', async () => {
    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: true,
      json: async () => releaseFixture({ apkUrl: null }),
    } as unknown as Response);
    expect(await checkForUpdate()).toBeNull();

    vi.mocked(apiFetch).mockResolvedValueOnce({
      ok: true,
      json: async () => releaseFixture({ version: '5.0.0' }),
    } as unknown as Response);
    expect(await checkForUpdate()).toBeNull();
  });

  it('API caída (fetch rechazado o !ok) → null silencioso', async () => {
    vi.mocked(apiFetch).mockRejectedValueOnce(new Error('red caída'));
    expect(await fetchLatestRelease()).toBeNull();
    vi.mocked(apiFetch).mockResolvedValueOnce({ ok: false } as unknown as Response);
    expect(await fetchLatestRelease()).toBeNull();
  });
});

describe('runNativeUpdate — orquestación permiso → descarga → instalación', () => {
  beforeEach(() => {
    pluginMock.checkInstallPermission.mockReset();
    pluginMock.requestInstallPermission.mockReset();
    pluginMock.download.mockReset();
    pluginMock.install.mockReset();
    vi.mocked(apiFetch).mockReset();
  });

  it('SIN digest válido → error ANTES de tocar el plugin', async () => {
    const onError = vi.fn();
    const ok = await runNativeUpdate('https://github.com/x.apk', '5.0.1', { onError }, null);
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('SHA-256'));
  });

  it('flujo completo con permiso concedido: download recibe digest hex y install recibe fileUri', async () => {
    pluginMock.checkInstallPermission.mockResolvedValueOnce({ canInstall: true });
    pluginMock.download.mockResolvedValueOnce({ fileUri: 'file:///x.apk' });
    pluginMock.install.mockResolvedValueOnce(undefined);

    const onStep = vi.fn();
    const ok = await runNativeUpdate(
      'https://github.com/ReidelAlcantara/PalomaGest-APK/releases/download/v5.0.1/x.apk',
      '5.0.1',
      { onStep },
      `sha256:${VALID_SHA}`,
    );

    expect(ok).toBe(true);
    // Pasos del contrato visible para el diálogo
    expect(onStep.mock.calls.flat()).toEqual(
      expect.arrayContaining(['permission', 'downloading', 'ready', 'installing']),
    );
    // El digest llega al plugin NORMALIZADO (hex minúsculas sin prefijo)
    expect(pluginMock.download).toHaveBeenCalledWith(
      expect.objectContaining({ sha256: VALID_SHA }),
    );
    expect(pluginMock.install).toHaveBeenCalledWith(
      expect.objectContaining({ fileUri: 'file:///x.apk' }),
    );
  });

  it('permiso denegado tras abrir Ajustes → corte con mensaje claro, sin descarga', async () => {
    pluginMock.checkInstallPermission.mockResolvedValueOnce({ canInstall: false });
    pluginMock.requestInstallPermission.mockResolvedValueOnce({ granted: false });

    const onError = vi.fn();
    const ok = await runNativeUpdate('https://github.com/x.apk', '5.0.1', { onError }, `sha256:${VALID_SHA}`);
    expect(ok).toBe(false);
    expect(onError).toHaveBeenCalledWith(expect.stringContaining('Instalar apps desconocidas'));
    expect(pluginMock.download).not.toHaveBeenCalled();
  });
});

describe('plugin nativo (ApkUpdaterPlugin.java) — revisión de código 5.0.1', () => {
  // Revisión estática del contrato de seguridad documentada (el .java
  // no corre en vitest): se afirma sobre el archivo para que cualquier
  // regresión futura de estas invariantes rompa el test y se vea.
  it('mantiene las invariantes P0-A2/PG-15 en el fuente', async () => {
    const fs = await import('node:fs');
    const java = fs.readFileSync(
      'android/app/src/main/java/com/ada/palomagest/com/ApkUpdaterPlugin.java',
      'utf-8',
    );
    // 1) digest OBLIGATORIO en la descarga
    expect(java).toContain('Falta el SHA-256 de integridad');
    // 2) verificación del digest antes de exponer al instalador
    expect(java).toContain('sha256OfFile');
    // 3) allowlist de hosts (github + dominio propio)
    expect(java).toContain('ALLOWED_DOWNLOAD_HOSTS');
    expect(java).toContain('gestiondepalomares.cu');
    // 4) instalación confinada al directorio privado
    expect(java).toContain('Ruta de instalación fuera del almacenamiento privado');
    // 5) solo HTTPS
    expect(java).toContain('Solo se permiten descargas HTTPS');
  });
});
