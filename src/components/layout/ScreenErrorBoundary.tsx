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
// ============================================
'use client';

import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw, Home } from 'lucide-react';
import type { Screen } from '@/store/app-store';

interface ScreenErrorBoundaryProps {
  children: ReactNode;
  /** Pantalla que se está renderizando (para el reporte). */
  screen: Screen;
  /** Navegar al dashboard ("Volver al inicio"). */
  onNavigateDashboard: () => void;
}

interface ScreenErrorBoundaryState {
  hasError: boolean;
  message: string | null;
}

export class ScreenErrorBoundary extends Component<
  ScreenErrorBoundaryProps,
  ScreenErrorBoundaryState
> {
  constructor(props: ScreenErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: null };
  }

  static getDerivedStateFromError(error: Error): ScreenErrorBoundaryState {
    return { hasError: true, message: error?.message || null };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // Consola siempre (depuración en device/debug)
    console.error(
      `[ScreenErrorBoundary] Error renderizando "${this.props.screen}":`,
      error,
      info.componentStack
    );
    // Sentry si está configurado (mismo patrón de carga perezosa
    // que src/instrumentation-client.ts — sin DSN es un no-op)
    import('@sentry/nextjs')
      .then((Sentry) => {
        Sentry.captureException(error, {
          tags: { screen: this.props.screen, origin: 'screen-error-boundary' },
          extra: { componentStack: info.componentStack },
        });
      })
      .catch(() => {
        /* sin DSN el SDK no se inicializa: silencio */
      });
  }

  private reset = () => this.setState({ hasError: false, message: null });

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;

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
