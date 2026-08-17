// ============================================
// UPDATE DIALOG - PalomaGest
// ============================================
// Detecta si hay una nueva versión de la app disponible.
// Compara la versión del cliente (APP_VERSION compilada) con
// la versión del servidor (/api/version).
//
// Si el servidor tiene una versión más nueva, muestra un dialog
// modal con el changelog y un botón "Actualizar" que recarga la
// página para aplicar los cambios.
//
// Funciona en: Web, PWA, Telegram MiniApp, y APK (Capacitor).
// ============================================
'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles, X, RefreshCw, ChevronDown, ChevronUp, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { APP_VERSION, type ChangelogEntry } from '@/lib/version';
import { haptic } from '@/lib/haptics';

const STORAGE_KEY = 'palomagest-version-seen';
const CHECK_INTERVAL = 5 * 60 * 1000; // 5 minutos

export function UpdateDialog() {
  const [showDialog, setShowDialog] = useState(false);
  const [serverVersion, setServerVersion] = useState<string | null>(null);
  const [changelog, setChangelog] = useState<ChangelogEntry | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [updating, setUpdating] = useState(false);
  const checkTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Comparar versiones: devuelve true si server > client
  function isNewerVersion(server: string, client: string): boolean {
    const s = server.split('.').map(Number);
    const c = client.split('.').map(Number);
    for (let i = 0; i < Math.max(s.length, c.length); i++) {
      const sv = s[i] || 0;
      const cv = c[i] || 0;
      if (sv > cv) return true;
      if (sv < cv) return false;
    }
    return false;
  }

  // Verificar versión
  async function checkVersion() {
    try {
      const res = await fetch('/api/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();

      const serverVer = data.version;
      const clientVer = APP_VERSION;

      // Caso 1: el servidor tiene una versión más nueva → mostrar dialog de actualización
      if (isNewerVersion(serverVer, clientVer)) {
        const seenVersion = typeof window !== 'undefined'
          ? localStorage.getItem(STORAGE_KEY)
          : null;

        if (seenVersion !== serverVer) {
          setServerVersion(serverVer);
          const entry = data.changelog?.find((c: ChangelogEntry) => c.version === serverVer);
          setChangelog(entry || null);
          setShowDialog(true);
          haptic.medium();
        }
        return;
      }

      // Caso 2: las versiones son iguales → verificar si el usuario YA vio
      // el changelog de esta versión. Si no lo ha visto, mostrarlo
      // (útil cuando se lanza una nueva versión y los usuarios existentes
      //  nunca vieron el dialog porque tenían la misma versión compilada)
      if (serverVer === clientVer) {
        const seenVersion = typeof window !== 'undefined'
          ? localStorage.getItem(STORAGE_KEY)
          : null;

        if (seenVersion !== serverVer) {
          // El usuario no ha visto el changelog de esta versión
          setServerVersion(serverVer);
          const entry = data.changelog?.find((c: ChangelogEntry) => c.version === serverVer);
          setChangelog(entry || null);
          setShowDialog(true);
          haptic.medium();
        }
      }
    } catch {
      // Silencioso: si no se puede verificar, no molestar al usuario
    }
  }

  useEffect(() => {
    // Verificar al montar (después de 3s para no bloquear carga inicial)
    const initialTimer = setTimeout(checkVersion, 3000);

    // Verificar periódicamente
    checkTimer.current = setInterval(checkVersion, CHECK_INTERVAL);

    return () => {
      clearTimeout(initialTimer);
      if (checkTimer.current) clearInterval(checkTimer.current);
    };
  }, []);

  // Escuchar cuando la app vuelve a estar visible (tab change)
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkVersion();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  const handleUpdate = () => {
    setUpdating(true);
    haptic.success();

    // Marcar versión como vista
    if (typeof window !== 'undefined' && serverVersion) {
      localStorage.setItem(STORAGE_KEY, serverVersion);
    }

    // Recargar la página para aplicar cambios
    setTimeout(() => {
      window.location.reload();
    }, 800);
  };

  const handleDismiss = () => {
    setShowDialog(false);
    haptic.tick();

    // Marcar como vista para no volver a mostrar
    if (typeof window !== 'undefined' && serverVersion) {
      localStorage.setItem(STORAGE_KEY, serverVersion);
    }
  };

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
                <Sparkles className="size-8 text-white" style={{ filter: 'drop-shadow(0 0 4px rgba(255,255,255,0.5))' }} />
              </motion.div>

              <p className="text-[9px] font-black uppercase tracking-[0.3em] text-muted-foreground mb-1">
                {serverVersion !== APP_VERSION ? 'Nueva versión disponible' : 'Novedades de esta versión'}
              </p>
              <h2 className="text-xl font-black text-foreground tracking-tighter uppercase">
                {serverVersion !== APP_VERSION ? (
                  <>v{APP_VERSION} <span className="text-muted-foreground/40">→</span>{' '}
                  <span className="text-neon-magenta">v{serverVersion}</span></>
                ) : (
                  <span className="text-neon-magenta">v{serverVersion}</span>
                )}
              </h2>

              {changelog && (
                <p className="text-[10px] font-bold text-muted-foreground mt-1 mb-4">
                  {changelog.title}
                </p>
              )}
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

            {/* Footer con botones */}
            <div className="p-6 pt-4 relative z-10 space-y-2">
              <Button
                onClick={handleUpdate}
                disabled={updating}
                className="w-full btn-neon text-white font-black uppercase tracking-widest text-xs h-12 rounded-2xl"
              >
                {updating ? (
                  <motion.div
                    animate={{ rotate: 360 }}
                    transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
                  >
                    <RefreshCw className="size-4" />
                  </motion.div>
                ) : (
                  <>
                    <RefreshCw className="size-4 mr-2" />
                    Actualizar Ahora
                  </>
                )}
              </Button>

              <button
                onClick={handleDismiss}
                className="w-full text-[10px] font-bold uppercase tracking-widest text-muted-foreground hover:text-foreground transition-colors py-2"
              >
                Recordarme después
              </button>
            </div>

            {/* Cerrar */}
            <button
              onClick={handleDismiss}
              className="absolute top-4 right-4 size-8 rounded-xl glass-card flex items-center justify-center text-muted-foreground hover:text-foreground z-20"
            >
              <X className="size-4" />
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
