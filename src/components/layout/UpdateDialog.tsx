// ============================================
// UPDATE DIALOG - PalomaGest
// ============================================
// Detecta si hay una nueva versión disponible y ofrece actualizar.
//
// Dos modos según plataforma:
//
// ▸ WEB / PWA / TELEGRAM
//   Compara la versión del cliente (APP_VERSION compilada) con la
//   del servidor (/api/version). Si el servidor es más nuevo muestra
//   el dialog con changelog y "Actualizar Ahora" recarga la página.
//
// ▸ APK ANDROID (Capacitor nativo)
//   Al iniciar consulta el último release de GitHub (/api/release,
//   proxy del repo PalomaGest-APK). Si el release es más nuevo que
//   la versión compilada en la APK muestra el dialog con:
//     "Actualizar ahora" → descarga el APK (progreso visible) y
//                          lanza el instalador nativo de Android
//     "Después"          → pospone (se vuelve a ofrecer al reiniciar)
// ============================================
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, X, RefreshCw, ChevronDown, ChevronUp, Check, Download, ShieldCheck, AlertTriangle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { APP_VERSION, type ChangelogEntry } from '@/lib/version';
import { haptic } from '@/lib/haptics';
import { isQvaPayMiniApp } from '@/lib/platform';
import {
  isNativeApp,
  updaterAvailable,
  checkForUpdate,
  runNativeUpdate,
  type ReleaseInfo,
  type UpdateStep,
} from '@/lib/apk-updater';

const STORAGE_KEY = 'palomagest-version-seen';
const NATIVE_DISMISS_KEY = 'palomagest-native-update-dismissed';
const CHECK_INTERVAL = 5 * 60 * 1000; // 5 minutos

// Formatear bytes a MB legible
function formatMB(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return '';
  return `· ${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function UpdateDialog() {
  // ----- Modo de plataforma -----
  // Init perezoso: la plataforma no cambia durante la vida del componente,
  //  así se evita el setState síncrono en el effect de montaje
  const [isNative] = useState(() => isNativeApp());
  const nativeSupported = useRef(false);

  // ----- Estado común -----
  const [showDialog, setShowDialog] = useState(false);
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [changelog, setChangelog] = useState<ChangelogEntry | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [updating, setUpdating] = useState(false);
  const checkTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // ----- Estado nativo (APK) -----
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [nativeStep, setNativeStep] = useState<UpdateStep>('idle');
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Se lee durante el render (etiqueta del botón / barra de progreso):
  //  debe ser estado, no ref (react-hooks/refs prohíbe leer refs en render)
  const [downloadStarted, setDownloadStarted] = useState(false);

  // Comparar versiones: devuelve true si server > client
  function isNewerVersion(server: string, client: string): boolean {
    // v4.2.0 (auditoría B7): tolerar el prefijo 'v' (la copia de
    // apk-updater lo quita; si algún día llega "v4.2.0" al modo web,
    // la comparación no debe romperse)
    const s = server.replace(/^v/i, '').split('.').map(Number);
    const c = client.replace(/^v/i, '').split('.').map(Number);
    for (let i = 0; i < Math.max(s.length, c.length); i++) {
      const sv = s[i] || 0;
      const cv = c[i] || 0;
      if (sv > cv) return true;
      if (sv < cv) return false;
    }
    return false;
  }

  // ============================================
  // MODO WEB: verificar versión contra /api/version
  // force=true ignora el estado "ya vista" (botón manual en Configuración)
  // Devuelve true si se mostró el dialog de actualización
  // ============================================
  async function checkVersion(force = false): Promise<boolean> {
    try {
      // apiFetch resuelve la URL absoluta del backend en cualquier entorno
      // (web, PWA, Telegram y APK) y adjunta credenciales si las hay
      const { apiFetch } = await import('@/lib/api');
      const res = await apiFetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();

      const serverVer = data.version;
      const clientVer = APP_VERSION;

      // Caso 1: el servidor tiene una versión más nueva → mostrar dialog de actualización
      if (isNewerVersion(serverVer, clientVer)) {
        const seenVersion = typeof window !== 'undefined'
          ? localStorage.getItem(STORAGE_KEY)
          : null;

        if (force || seenVersion !== serverVer) {
          setServerVersion(serverVer);
          const entry = data.changelog?.find((c: ChangelogEntry) => c.version === serverVer);
          setChangelog(entry || null);
          setShowDialog(true);
          haptic.medium();
          return true;
        }
        return false;
      }

      // Caso 2: las versiones son iguales → verificar si el usuario YA vio
      // el changelog de esta versión. Si no lo ha visto, mostrarlo
      // (útil cuando se lanza una nueva versión y los usuarios existentes
      //  nunca vieron el dialog porque tenían la misma versión compilada)
      if (serverVer === clientVer) {
        const seenVersion = typeof window !== 'undefined'
          ? localStorage.getItem(STORAGE_KEY)
          : null;

        if (force || seenVersion !== serverVer) {
          setServerVersion(serverVer);
          const entry = data.changelog?.find((c: ChangelogEntry) => c.version === serverVer);
          setChangelog(entry || null);
          setShowDialog(true);
          haptic.medium();
          return true;
        }
      }
      return false;
    } catch {
      // Silencioso: si no se puede verificar, no molestar al usuario
      return false;
    }
  }

  // ============================================
  // MODO NATIVO (APK): verificar contra GitHub Releases
  // force=true ignora la posposición de la sesión (botón manual)
  // Devuelve true si se mostró el dialog de actualización
  // ============================================
  async function checkNativeRelease(force = false): Promise<boolean> {
    const rel = await checkForUpdate();
    if (!rel) return false;

    // ¿El usuario ya pospuso esta versión en esta sesión de la app?
    let dismissed: string | null = null;
    try { dismissed = sessionStorage.getItem(NATIVE_DISMISS_KEY); } catch { /* noop */ }
    if (!force && dismissed === rel.version) return false;

    if (force) {
      try { sessionStorage.removeItem(NATIVE_DISMISS_KEY); } catch { /* noop */ }
    }

    setRelease(rel);
    setServerVersion(rel.version);
    setChangelog(rel.changelog);
    setNativeStep('idle');
    setProgress(0);
    setErrorMsg(null);
    setShowDialog(true);
    haptic.medium();
    return true;
  }

  // ============================================
  // Efecto inicial: detectar plataforma y programar checks
  // F2-fix (2026-11-11, revisión del simulador): en la mini-app de
  // QvaPay el dialog de novedades NO se muestra solo. (1) El webview
  // de QvaPay siempre sirve el último deploy de Vercel: no hay
  // «actualización» que ofrecer. (2) El modal (z-200, pantalla
  // completa) tapaba la tarjeta de login de QvaPay nada más abrir y
  // su changelog histórico habla de «SOLO Google y Telegram», lo que
  // indujo a error en la revisión de QvaPay («no veo la
  // autenticación con QvaPay, solo con Google»). (3) Directriz de
  // calidad: nada de overlays intrusivos sobre el contenedor. La
  // comprobación MANUAL desde Configuración se mantiene intacta.
  // ============================================
  useEffect(() => {
    if (isQvaPayMiniApp()) return; // sin auto-checks dentro de QvaPay

    const native = isNative;
    nativeSupported.current = native && updaterAvailable();

    // Verificar al montar (después de 3s para no bloquear carga inicial)
    const initialTimer = setTimeout(() => {
      if (native) {
        if (nativeSupported.current) checkNativeRelease();
      } else {
        checkVersion();
      }
    }, 3000);

    // Verificar periódicamente
    checkTimer.current = setInterval(() => {
      if (native) {
        if (nativeSupported.current) checkNativeRelease();
      } else {
        checkVersion();
      }
    }, CHECK_INTERVAL);

    return () => {
      clearTimeout(initialTimer);
      if (checkTimer.current) clearInterval(checkTimer.current);
    };
  }, []);

  // Escuchar cuando la app vuelve a estar visible (tab change / regreso del instalador)
  // F2-fix: en la mini-app de QvaPay tampoco al volver a primer plano
  // (mismo motivo que el auto-check inicial).
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (isQvaPayMiniApp()) return;
        if (isNative) {
          if (nativeSupported.current) checkNativeRelease();
        } else {
          checkVersion();
        }
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [isNative]);

  // ============================================
  // Comprobación MANUAL de actualizaciones
  // (botón "Comprobar actualizaciones" en Configuración)
  // Evento: palomagest-check-update
  // detail.onComplete({ update, version }) → feedback para el llamador
  // ============================================
  useEffect(() => {
    const handler = async (event: Event) => {
      const detail = (event as CustomEvent).detail as {
        onComplete?: (result: { update: boolean; version: string }) => void;
      } | undefined;

      // ----- APK nativa: comprobar contra GitHub Releases -----
      if (isNative && nativeSupported.current) {
        const rel = await checkForUpdate();
        if (rel?.apkUrl) {
          try { sessionStorage.removeItem(NATIVE_DISMISS_KEY); } catch { /* noop */ }
          setRelease(rel);
          setServerVersion(rel.version);
          setChangelog(rel.changelog);
          setNativeStep('idle');
          setProgress(0);
          setErrorMsg(null);
          setShowDialog(true);
          haptic.medium();
          detail?.onComplete?.({ update: true, version: rel.version });
        } else {
          detail?.onComplete?.({ update: false, version: APP_VERSION });
        }
        return;
      }

      // ----- Web / PWA / Telegram: comprobar contra /api/version -----
      try {
        // apiFetch: URL absoluta + credenciales en todos los entornos
        const { apiFetch } = await import('@/lib/api');
        const res = await apiFetch('/api/version', { cache: 'no-store' });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (isNewerVersion(data.version, APP_VERSION)) {
          setServerVersion(data.version);
          const entry = data.changelog?.find((c: ChangelogEntry) => c.version === data.version);
          setChangelog(entry || null);
          setShowDialog(true);
          haptic.medium();
          detail?.onComplete?.({ update: true, version: data.version });
        } else {
          detail?.onComplete?.({ update: false, version: data.version || APP_VERSION });
        }
      } catch {
        detail?.onComplete?.({ update: false, version: APP_VERSION });
      }
    };
    window.addEventListener('palomagest-check-update', handler as EventListener);
    return () => window.removeEventListener('palomagest-check-update', handler as EventListener);
  }, [isNative]);

  // ============================================
  // Handlers WEB: actualizar = recargar
  // W-4 (auditoría 2026-11-10): con skipWaiting el SW nuevo ya controla
  // la página al recargar. Si aún estuviera instalándose en el momento
  // del clic, el controllerchange dispara la recarga UNA sola vez
  // (guard) — antes el reload podía servir el precache viejo y el
  // usuario quedaba "actualizado" con código antiguo.
  // ============================================
  const handleUpdateWeb = () => {
    setUpdating(true);
    haptic.success();

    // Marcar versión como vista
    if (typeof window !== 'undefined' && serverVersion) {
      localStorage.setItem(STORAGE_KEY, serverVersion);
    }

    // Recargar cuando el nuevo SW tome el control (una sola vez)
    if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
      let reloadedByControllerChange = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloadedByControllerChange) return;
        reloadedByControllerChange = true;
        window.location.reload();
      });
    }

    // Recargar la página para aplicar cambios
    setTimeout(() => {
      window.location.reload();
    }, 800);
  };

  // ============================================
  // Handlers NATIVO: permiso → descarga → instalación
  // ============================================
  const handleUpdateNative = async () => {
    if (!release?.apkUrl) return;
    haptic.success();
    setErrorMsg(null);

    // Si ya se descargó, solo reintentar la instalación
    // (el plugin nativo recuerda el último APK descargado)
    if (downloadStarted && nativeStep === 'ready') {
      setNativeStep('installing');
      try {
        const { ApkUpdater } = await import('@/lib/apk-updater');
        await ApkUpdater.install({});
      } catch (err: any) {
        setErrorMsg(err?.message || 'No se pudo lanzar el instalador.');
        setNativeStep('ready');
      }
      return;
    }

    setDownloadStarted(true);
    // P0-A2: se pasa el SHA-256 del asset (si GitHub lo proveyó) para
    // que el plugin nativo verifique la APK antes de instalarla
    const ok = await runNativeUpdate(
      release.apkUrl,
      release.version,
      {
        onStep: (step) => setNativeStep(step),
        onProgress: (p) => setProgress(p),
        onError: (msg) => setErrorMsg(msg),
      },
      release.apkSha256 ?? null
    );

    if (ok) {
      // El instalador del sistema se lanzó: si el usuario vuelve sin instalar,
      // el dialog queda en estado "Reintentar instalación"
      setNativeStep('ready');
    }
  };

  const handleDismiss = () => {
    setShowDialog(false);
    haptic.tick();

    if (isNative && serverVersion) {
      // Pospuesto para esta sesión de la app: se volverá a ofrecer al reiniciar
      try { sessionStorage.setItem(NATIVE_DISMISS_KEY, serverVersion); } catch { /* noop */ }
      // Reset del flujo para la próxima vez
      setDownloadStarted(false);
      setNativeStep('idle');
      setProgress(0);
    } else if (typeof window !== 'undefined' && serverVersion) {
      // Web: marcar como vista para no volver a mostrar
      localStorage.setItem(STORAGE_KEY, serverVersion);
    }
  };

  // ============================================
  // Render: textos y botones según modo
  // ============================================
  const isUpdateAvailable = serverVersion !== null && serverVersion !== APP_VERSION;

  // Etiqueta del botón primario
  let primaryLabel = 'Actualizar Ahora';
  let primaryDisabled = updating;
  if (isNative) {
    if (nativeStep === 'permission') primaryLabel = 'Preparando...';
    else if (nativeStep === 'downloading') primaryLabel = `Descargando... ${Math.round(progress)}%`;
    else if (nativeStep === 'installing') primaryLabel = 'Abriendo instalador...';
    else if (nativeStep === 'ready' && downloadStarted) primaryLabel = 'Reintentar instalación';
    else primaryLabel = 'Descargar e instalar';
    primaryDisabled = updating || nativeStep === 'downloading' || nativeStep === 'installing';
  }

  return (
    <AnimatePresence>
      {showDialog && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[200] flex items-center justify-center p-4"
        >
          {/* Backdrop */}
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-md"
            style={{ background: 'radial-gradient(circle at center, oklch(0.13 0.025 280 / 0.9), oklch(0.10 0.03 280 / 0.95))' }}
            onClick={handleDismiss}
          />

          {/* Dialog */}
          <motion.div
            initial={{ scale: 0.9, y: 30, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, y: 30, opacity: 0 }}
            transition={{ type: 'spring' as const, stiffness: 300, damping: 25 }}
            className="relative w-full max-w-md glass-card-premium rounded-3xl overflow-hidden holo-border"
            style={{ boxShadow: '0 0 60px -10px oklch(0.65 0.29 350 / 0.4), 0 0 100px -20px oklch(0.78 0.18 200 / 0.3)' }}
          >
            {/* Barra superior neón */}
            <div
              className="absolute top-0 left-0 right-0 h-[3px]"
              style={{
                background: 'linear-gradient(90deg, oklch(0.65 0.29 350), oklch(0.78 0.18 200), oklch(0.55 0.25 295))',
                boxShadow: '0 0 12px oklch(0.65 0.29 350)',
              }}
            />

            {/* Header */}
            <div className="p-6 text-center relative z-10">
              <motion.div
                initial={{ scale: 0, rotate: -180 }}
                animate={{ scale: 1, rotate: 0 }}
                transition={{ type: 'spring' as const, stiffness: 200, damping: 15, delay: 0.1 }}
                className="size-16 rounded-3xl mx-auto mb-4 flex items-center justify-center holo-border"
                style={{
                  background: 'linear-gradient(135deg, oklch(0.65 0.29 350), oklch(0.55 0.25 295), oklch(0.78 0.18 200))',
                  boxShadow: '0 0 30px -5px oklch(0.65 0.29 350 / 0.6)',
                }}
              >
                {isNative && isUpdateAvailable ? (
                  <Download className="size-8 text-white" style={{ filter: 'drop-shadow(0 0 4px rgba(255,255,255,0.5))' }} />
                ) : (
                  <Sparkles className="size-8 text-white" style={{ filter: 'drop-shadow(0 0 4px rgba(255,255,255,0.5))' }} />
                )}
              </motion.div>

              <p className="text-[9px] font-black uppercase tracking-[0.3em] text-muted-foreground mb-1">
                {isUpdateAvailable ? 'Nueva versión disponible' : 'Novedades de esta versión'}
              </p>
              <h2 className="text-xl font-black text-foreground tracking-tighter uppercase">
                {isUpdateAvailable ? (
                  <>v{APP_VERSION} <span className="text-muted-foreground/40">→</span>{' '}
                  <span className="text-neon-magenta">v{serverVersion}</span></>
                ) : (
                  <span className="text-neon-magenta">v{serverVersion}</span>
                )}
              </h2>

              {changelog && (
                <p className="text-[10px] font-bold text-muted-foreground mt-1 mb-2">
                  {changelog.title}
                </p>
              )}

              {isNative && release?.apkSize ? (
                <p className="text-[9px] font-bold text-muted-foreground/60">
                  Descarga directa desde GitHub {formatMB(release.apkSize)}
                </p>
              ) : null}
            </div>

            {/* Changelog */}
            {changelog && changelog.changes.length > 0 && (
              <div className="px-6 pb-2 relative z-10">
                <div className={`space-y-2 ${expanded ? '' : 'max-h-[120px] overflow-hidden'}`}>
                  {changelog.changes.map((change, i) => (
                    <motion.div
                      key={i}
                      initial={{ opacity: 0, x: -10 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ delay: 0.2 + i * 0.05 }}
                      className="flex items-start gap-2 text-xs text-foreground/80"
                    >
                      <Check className="size-3.5 text-success shrink-0 mt-0.5" />
                      <span className="leading-snug">{change}</span>
                    </motion.div>
                  ))}
                </div>

                {changelog.changes.length > 4 && (
                  <button
                    onClick={() => { haptic.tick(); setExpanded(!expanded); }}
                    className="flex items-center gap-1 text-[10px] font-black uppercase tracking-widest text-primary mt-2 mx-auto"
                  >
                    {expanded ? (
                      <>Ver menos <ChevronUp className="size-3" /></>
                    ) : (
                      <>Ver más ({changelog.changes.length}) <ChevronDown className="size-3" /></>
                    )}
                  </button>
                )}
              </div>
            )}

            {/* Barra de progreso de descarga (solo APK) */}
            {isNative && (nativeStep === 'downloading' || nativeStep === 'ready') && downloadStarted && (
              <div className="px-6 pb-2 relative z-10">
                <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(2, progress)}%` }}
                    transition={{ ease: 'easeOut', duration: 0.3 }}
                    className="h-full rounded-full"
                    style={{
                      background: 'linear-gradient(90deg, oklch(0.65 0.29 350), oklch(0.78 0.18 200))',
                      boxShadow: '0 0 12px oklch(0.65 0.29 350 / 0.8)',
                    }}
                  />
                </div>
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground text-center mt-1.5">
                  {nativeStep === 'ready'
                    ? 'Descarga completada'
                    : `Descargando actualización · ${Math.round(progress)}%`}
                </p>
              </div>
            )}

            {/* Aviso de permiso / error (solo APK) */}
            {isNative && nativeStep === 'permission' && (
              <div className="px-6 pb-2 relative z-10">
                <div className="flex items-start gap-2 p-3 rounded-2xl bg-primary/10 border border-primary/20">
                  <ShieldCheck className="size-4 text-primary shrink-0 mt-0.5" />
                  <p className="text-[10px] font-bold text-foreground/80 leading-snug">
                    Android pedirá permiso para instalar apps de fuentes desconocidas la primera vez. Actívalo para PalomaGest y vuelve.
                  </p>
                </div>
              </div>
            )}
            {isNative && errorMsg && (
              <div className="px-6 pb-2 relative z-10">
                <div className="flex items-start gap-2 p-3 rounded-2xl bg-destructive/10 border border-destructive/20">
                  <AlertTriangle className="size-4 text-destructive shrink-0 mt-0.5" />
                  <p className="text-[10px] font-bold text-foreground/80 leading-snug">{errorMsg}</p>
                </div>
              </div>
            )}

            {/* Footer con botones */}
            <div className="p-6 pt-4 relative z-10 space-y-2">
              <Button
                onClick={isNative ? handleUpdateNative : handleUpdateWeb}
                disabled={primaryDisabled}
                className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl"
              >
                {primaryDisabled && nativeStep !== 'permission' ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                  >
                    <RefreshCw className="size-4" />
                  </motion.div>
                ) : (
                  <>
                    {isNative ? <Download className="size-4 mr-2" /> : <RefreshCw className="size-4 mr-2" />}
                    {primaryLabel}
                  </>
                )}
              </Button>

              <button
                onClick={handleDismiss}
                disabled={nativeStep === 'downloading'}
                className="w-full text-[10px] font-bold uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors py-2 disabled:opacity-40"
              >
                {isNative && isUpdateAvailable ? 'Después' : 'Recordarme después'}
              </button>
            </div>

            {/* Cerrar */}
            <button
              onClick={handleDismiss}
              disabled={nativeStep === 'downloading'}
              className="absolute top-4 right-4 size-8 rounded-xl glass-card flex items-center justify-center text-muted-foreground hover:text-foreground z-20 disabled:opacity-40"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
