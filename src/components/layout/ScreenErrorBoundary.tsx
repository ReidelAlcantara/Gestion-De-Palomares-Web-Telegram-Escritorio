// ============================================
// ERROR BOUNDARY POR PANTALLA (P0-W2) - PalomaGest
// ============================================
// Antes, cualquier excepción durante el render de una pantalla
// (dato inesperado de la BD, edge case de un formulario) tumbaba
// el árbol React ENTERO: pantalla en blanco y única salida =
// recargar la app. Con este boundary el fallo queda contenido en
// la pantalla activa: el header, el drawer y la navegación siguen
// vivos, y el usuario vuelve al dashboard o reintenta.
//
// - Se monta en AppShell envolviendo CADA pantalla (el motion.div
//   ya tiene key={currentScreen}, así que el boundary se reinicia
//   solo al cambiar de pantalla).
// - componentDidCatch reporta a Sentry (si hay DSN configurado;
//   carga perezosa — sin DSN es un no-op) y siempre a consola.
//
// Fase 3 (ítem 7 — PG-30): detección de CHUNK RENOMBRADO. Con
// skipWaiting+clientsClaim (lección W-4), una pestaña abierta durante
// un deploy sigue viva con su documento viejo: al navegar a una
// pantalla aún no visitada, su chunk (renombrado por el build nuevo)
// ya no existe → error de importación dinámica. "Reintentar" no sirve
// (el módulo seguirá sin existir): para ESE caso concreto el boundary
// ofrece "Recargar la app" — la recarga carga el documento nuevo con
// los chunks nuevos (el fallback de recarga segura del informe).
// ============================================
'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Home, RefreshCw } from 'lucide-react';
import type { Screen } from '@/store/app-store';

export interface ScreenErrorBoundaryProps {
  /** Contenido protegido por el boundary (opcional para montajes de
   * prueba con createElement de 3 argumentos: el boundary de error no
   * necesita hijos para reportar/recargar). */
  children?: ReactNode;
  /** Pantalla que se está renderizando (para el reporte). */
  screen: Screen;
  /** Navegar al dashboard ("Volver al inicio"). */
  onNavigateDashboard: () => void;
}

interface ScreenErrorBoundaryState {
  hasError: boolean;
  message: string | null;
  /** Fase 3 (PG-30): el error es un chunk renombrado por un deploy. */
  chunkError: boolean;
}

/**
 * Fase 3 (PG-30): patrones de "módulo dinámico ya no existe" en los
 * navegadores actuales (Chromium/Firefox/Safari). Un error así tras un
 * deploy NO se arregla reintentando: la página necesita recargarse
 * entera para cargar el documento nuevo.
 */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return (
    /Failed to fetch dynamically imported module/i.test(message) ||
    /error when dynamically importing module/i.test(message) ||
    /Importing a module script failed/i.test(message) ||
    /Loading chunk \d+ failed/i.test(message) ||
    /Loading CSS chunk \d+ failed/i.test(message)
  );
}

// ============================================
// Guard de la auto-recarga por chunk 5.0.1: la marca vive en
// sessionStorage (muere con la pestaña) y se pone ANTES de recargar;
// si el documento nuevo también tira un chunk error (deploy a medias,
// CDN intermitente) la marca evita el rebote de recargas en bucle y el
// boundary vuelve a su UI manual con botón «Recargar la app».
// Exportadas para las pruebas de regresión (puras respecto del storage
// que reciben por parámetro).
// ============================================
const CHUNK_AUTO_RELOAD_KEY = 'palomagest-chunk-auto-reloaded';

/** ¿Puede auto-recargar en esta pestaña? (aún sin marca en el storage) */
export function canAutoReloadForChunk(storage: Pick<Storage, 'getItem'> = safeSessionStorage()): boolean {
  try {
    return storage.getItem(CHUNK_AUTO_RELOAD_KEY) === null;
  } catch {
    // Storage bloqueado: no hay guard posible → permitir UNA recarga
    // (sin guard, peor es el bucle de «error de aplicación»).
    return true;
  }
}

/** Marca la pestaña como ya auto-recargada (guard para el futuro). */
export function markChunkAutoReload(storage: Pick<Storage, 'setItem'> = safeSessionStorage()): void {
  try {
    storage.setItem(CHUNK_AUTO_RELOAD_KEY, new Date().toISOString());
  } catch {
    /* storage bloqueado: la recarga ya disparó sin guard */
  }
}

/** sessionStorage con tolerancia a entornos sin él (SSR/tests). */
function safeSessionStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  if (typeof window === 'undefined' || !window.sessionStorage) {
    return {
      getItem: () => null,
      setItem: () => undefined,
    } as Pick<Storage, 'getItem' | 'setItem'>;
  }
  return window.sessionStorage;
}

export class ScreenErrorBoundary extends Component<
  ScreenErrorBoundaryProps,
  ScreenErrorBoundaryState
> {
  constructor(props: ScreenErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: null, chunkError: false };
  }

  static getDerivedStateFromError(error: Error): ScreenErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || null,
      chunkError: isChunkLoadError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Consola siempre (depuración en device/debug)
    console.error(
      `[ScreenErrorBoundary] Error renderizando "${this.props.screen}":`,
      error,
      info.componentStack
    );

    // ============================================
    // AUTO-RECUPERACIÓN 5.0.1 (fix del reporte del dueño, 2026-12-26):
    // tras un deploy, la pestaña web abierta con el documento VIEJO pide
    // chunks renombrados que ya no existen (404) → ChunkLoadError al
    // arrancar y al entrar a cada módulo → «error de aplicación» y
    // parpadeo de splash hasta recargar a mano. La UI del boundary pedía
    // un clic («Recargar la app») y el ciclo repetía por cada pantalla
    // nueva. Aquí se recarga UNA sola vez de forma automática (guard por
    // sessionStorage para no rebentar si el documento nuevo también
    // falla) — tras la recarga el documento NUEVO trae sus chunks
    // propios y el ciclo se corta. La PWA no pasa por aquí (su bundle
    // está precacheado) y la APK es binario: solo la pestaña web abierta
    // durante el deploy se beneficia.
    // ============================================
    if (isChunkLoadError(error) && canAutoReloadForChunk()) {
      markChunkAutoReload();
      setTimeout(() => window.location.reload(), 300);
      return;
    }

    // Sentry si está configurado (mismo patrón de carga perezosa
    // que src/instrumentation-client.ts — sin DSN es un no-op)
    import('@sentry/nextjs')
      .then((Sentry) => {
        Sentry.captureException(error, {
          tags: {
            screen: this.props.screen,
            origin: 'screen-error-boundary',
            chunkError: this.state.chunkError ? 'yes' : 'no',
          },
          extra: { componentStack: info.componentStack },
        });
      })
      .catch(() => {
        /* sin DSN el SDK no se inicializa: silencio */
      });
  }

  private reset = () => this.setState({ hasError: false, message: null, chunkError: false });

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

    // Fase 3 (PG-30): pestaña vieja tras un deploy — el chunk ya no
    // existe y reintentar no lo traerá de vuelta. La salida REAL es
    // recargar el documento (el nuevo trae sus chunks nuevos).
    if (this.state.chunkError) {
      return (
        <div className="min-h-[70vh] flex flex-col items-center justify-center gap-5 p-6 text-center">
          <div className="size-16 rounded-2xl bg-primary/15 flex items-center justify-center">
            <RefreshCw className="size-8 text-primary" />
          </div>

          <div className="space-y-2">
            <h2 className="text-lg font-bold">Hay una versión nueva de la app</h2>
            <p className="text-sm text-muted-foreground max-w-xs">
              Esta pantalla se quedó con archivos de la versión anterior y ya
              no está disponible. Recarga para continuar — tus datos están a salvo.
            </p>
          </div>

          <div className="flex flex-col gap-2 w-full max-w-xs">
            <button
              onClick={() => window.location.reload()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground font-bold text-sm px-4 py-3 active:scale-[0.98] transition-transform"
            >
              <RefreshCw className="size-4" />
              Recargar la app
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="min-h-[70vh] flex flex-col items-center justify-center gap-5 p-6 text-center">
        <div className="size-16 rounded-2xl bg-destructive/15 flex items-center justify-center">
          <AlertTriangle className="size-8 text-destructive" />
        </div>

        <div className="space-y-2">
          <h2 className="text-lg font-bold">Esta pantalla tuvo un problema</h2>
          <p className="text-sm text-muted-foreground max-w-xs">
            El error ya quedó registrado. Tus datos están a salvo y el resto
            de la app sigue funcionando.
          </p>
        </div>

        <div className="flex flex-col gap-2 w-full max-w-xs">
          <button
            onClick={() => {
              this.reset();
              this.props.onNavigateDashboard();
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-primary text-primary-foreground font-bold text-sm px-4 py-3 active:scale-[0.98] transition-transform"
          >
            <Home className="size-4" />
            Volver al inicio
          </button>
          <button
            onClick={this.reset}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-border bg-background font-semibold text-sm px-4 py-3 active:scale-[0.98] transition-transform"
          >
            <RotateCcw className="size-4" />
            Reintentar
          </button>
        </div>
      </div>
    );
  }
}
