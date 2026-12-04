'use client';

// ============================================
// LOGOUT PROTEGIDO (v4.25.0 — OFF-01, informe offline 4.24.0, P0)
// ============================================
// ANTES el botón "Cerrar Sesión" borraba el espejo local, el outbox y
// (olvidando la DLQ) en silencio: un usuario que trabajó sin conexión
// perdía su ÚNICA copia de los cambios pendientes al salir. El informe
// exige: «antes del logout, consultar el outbox. Si hay pendientes,
// ofrecer "sincronizar y cerrar", "mantener datos de esta cuenta en el
// dispositivo" o "descartar explícitamente". Nunca borrar silenciosamente».
//
// Este hook + diálogo implementa las tres opciones. La navegación y el
// toast post-logout replican EXACTAMENTE el flujo previo de los tres
// puntos de salida (Drawer, BottomNav, WebShellRail) — solo se
// interpone la protección cuando hay pendientes.
// ============================================

import { useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CloudUpload, Loader2, LogOut, ShieldAlert, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/providers/AuthProvider';
import { useAppStore } from '@/store/app-store';
import { haptic } from '@/lib/haptics';
import { toast } from 'sonner';
import {
  fullSync,
  getOfflinePendingSummary,
  purgeLocalAccountData,
} from '@/lib/sync/engine';

export function useLogoutGuard(): {
  /** Llama en el botón de cerrar sesión (en lugar de logout('user')). */
  confirmLogout: () => void;
  /** Render del diálogo (inclúyelo una vez en el JSX del componente). */
  dialog: React.ReactNode;
} {
  const { logout, platform } = useAuth();
  const navigate = useAppStore((s) => s.navigate);

  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState({ pendingOps: 0, activeConflicts: 0 });
  const [syncing, setSyncing] = useState(false);

  /** El flujo de logout de siempre: cerrar + toast + destino por plataforma. */
  const doLogout = useCallback(() => {
    logout('user');
    toast.success('Sesión cerrada');
    navigate(platform === 'telegram' ? 'desktop-login' : platform === 'qvapay' ? 'register' : 'landing');
  }, [logout, navigate, platform]);

  const confirmLogout = useCallback(() => {
    haptic.medium();
    void (async () => {
      try {
        const summary = await getOfflinePendingSummary();
        if (summary.pendingOps === 0 && summary.activeConflicts === 0) {
          // Sin pendientes: el flujo directo de siempre (nada que proteger)
          doLogout();
          return;
        }
        setPending(summary);
        setOpen(true);
      } catch {
        // Sin acceso al almacenamiento local no hay pendientes que
        // proteger: cerrar como siempre (la sesión es la única puerta)
        doLogout();
      }
    })();
  }, [doLogout]);

  /** Opción 1: sincronizar y cerrar — intenta vaciar el outbox ANTES de salir. */
  const handleSyncAndClose = useCallback(() => {
    setSyncing(true);
    void (async () => {
      try {
        await fullSync();
        const summary = await getOfflinePendingSummary();
        if (summary.pendingOps === 0) {
          // Conflicto activo ≠ dato pendiente de enviar: la decisión del
          // conflicto vive en Configuración → Sincronización y SOBREVIVE
          // al logout (quedará en cuarentena con el resto).
          doLogout();
          setOpen(false);
        } else {
          toast.error(
            `No se pudieron sincronizar ${summary.pendingOps} cambio(s). Revisa tu conexión o conserva los datos en el dispositivo.`
          );
        }
      } catch {
        toast.error('No se pudo completar la sincronización. Conserva los datos e inténtalo más tarde.');
      } finally {
        setSyncing(false);
      }
    })();
  }, [doLogout]);

  /** Opción 2: conservar en el dispositivo — cierra sin tocar los datos. */
  const handleKeepAndClose = useCallback(() => {
    setOpen(false);
    doLogout();
    toast.info('Tus cambios sin sincronizar quedan guardados en este dispositivo');
  }, [doLogout]);

  /** Opción 3: descartar explícitamente — la ÚNICA vía que destruye pendientes. */
  const handleDiscardAndClose = useCallback(() => {
    setOpen(false);
    void (async () => {
      try {
        await purgeLocalAccountData();
      } catch {
        /* la purga es best-effort: el cierre sigue (la cuarentena de
           otra cuenta también aísla los datos del saliente) */
      }
      doLogout();
      toast.info('Cambios locales descartados');
    })();
  }, [doLogout]);

  const dialog = (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[100] bg-black/80 flex items-center justify-center p-6 backdrop-blur-md"
          onClick={() => {
            if (!syncing) setOpen(false);
          }}
        >
          <motion.div
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.9, opacity: 0 }}
            className="w-full max-w-sm glass-card p-8 rounded-[3rem] space-y-6 text-center border-white/10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="size-16 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-500 mx-auto">
              <ShieldAlert className="size-8" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl font-black uppercase tracking-tight">Cambios sin sincronizar</h3>
              <p className="text-xs text-muted-foreground font-bold leading-relaxed">
                Tienes{' '}
                <span className="text-foreground font-black">
                  {pending.pendingOps} {pending.pendingOps === 1 ? 'cambio' : 'cambios'}
                </span>{' '}
                guardado(s) solo en este dispositivo
                {pending.activeConflicts > 0
                  ? ` y ${pending.activeConflicts} ${pending.activeConflicts === 1 ? 'conflicto' : 'conflictos'} por resolver`
                  : ''}
                . Si cierras ahora sin sincronizar, puedes conservarlos aquí o descartarlos — pero no se enviarán al servidor hoy.
              </p>
            </div>
            <div className="space-y-3">
              <Button
                className="w-full h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-primary/20"
                disabled={syncing}
                onClick={handleSyncAndClose}
              >
                {syncing ? <Loader2 className="size-4 animate-spin mr-2" /> : <CloudUpload className="size-4 mr-2" />}
                {syncing ? 'Sincronizando…' : 'Sincronizar y cerrar'}
              </Button>
              <Button
                variant="outline"
                className="w-full h-14 rounded-2xl font-black uppercase text-[10px]"
                disabled={syncing}
                onClick={handleKeepAndClose}
              >
                <LogOut className="size-4 mr-2" />
                Cerrar y conservarlos aquí
              </Button>
              <Button
                variant="destructive"
                className="w-full h-14 rounded-2xl font-black uppercase text-[10px] shadow-xl shadow-destructive/20"
                disabled={syncing}
                onClick={handleDiscardAndClose}
              >
                <Trash2 className="size-4 mr-2" />
                Descartar cambios y cerrar
              </Button>
            </div>
            <p className="text-[10px] text-muted-foreground/70 font-bold leading-relaxed bg-muted/30 rounded-xl p-3">
              Los cambios conservados se sincronizan solo cuando vuelvas a entrar con tu cuenta. En un dispositivo compartido, otra cuenta nunca los verá.
            </p>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  return { confirmLogout, dialog };
}
