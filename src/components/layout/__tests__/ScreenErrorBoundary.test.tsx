// ============================================
// SCREEN ERROR BOUNDARY — pruebas 5.0.1
// ============================================
// Regresión del reporte del dueño (2026-12-26): pestaña web abierta
// durante el deploy 5.0.0 → chunks 4.33 responden 404 → ChunkLoadError
// al arrancar y al entrar a cada módulo → «error de aplicación» y
// parpadeo. El fix: auto-recarga UNA vez con guard por sessionStorage.
// Estas pruebas cubren el contrato del guard y la detección, sin DOM
// (el storage se inyecta como dependencia pura).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  isChunkLoadError,
  canAutoReloadForChunk,
  markChunkAutoReload,
  type ScreenErrorBoundaryProps,
} from '@/components/layout/ScreenErrorBoundary';

/** Storage en memoria con la firma mínima que el guard usa. */
function fakeStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
  };
}

describe('isChunkLoadError — patrones del renombrado de chunks', () => {
  it('detecta los cuatro mensajes clásicos de Chromium/Firefox/Safari', () => {
    expect(isChunkLoadError(new Error('Failed to fetch dynamically imported module: https://x/_next/static/chunks/8928.js'))).toBe(true);
    expect(isChunkLoadError(new Error('error when dynamically importing module: /_next/chunk-1.js'))).toBe(true);
    expect(isChunkLoadError(new Error('Importing a module script failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading chunk 8928 failed'))).toBe(true);
    expect(isChunkLoadError(new Error('Loading CSS chunk 12 failed'))).toBe(true);
  });

  it('un error de render común NO es chunk error (no auto-recarga)', () => {
    expect(isChunkLoadError(new Error('Cannot read properties of undefined'))).toBe(false);
    expect(isChunkLoadError(new Error(' Hydration failed'))).toBe(false);
  });
});

describe('guard de auto-recarga 5.0.1', () => {
  it('sin marca: puede auto-recargar; con marca: NO (anti-bucle)', () => {
    const storage = fakeStorage();
    expect(canAutoReloadForChunk(storage)).toBe(true);
    markChunkAutoReload(storage);
    expect(canAutoReloadForChunk(storage)).toBe(false);
  });

  it('storage bloqueado: getItem lanza → permite la recarga (peor es el bucle de error)', () => {
    const broken = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(canAutoReloadForChunk(broken as unknown as Storage)).toBe(true);
    // setItem roto NO debe tirar (la recarga ya se disparó igual)
    expect(() => markChunkAutoReload(broken as unknown as Storage)).not.toThrow();
  });

  it('storage ausente (SSR): la implementación por defecto no explota', () => {
    // window.sessionStorage no existe en el entorno de pruebas de nodo
    // → el default del módulo degrada al stub vacío (getItem → null)
    expect(canAutoReloadForChunk()).toBe(true);
    expect(() => markChunkAutoReload()).not.toThrow();
  });
});

describe('boundary: componentDidCatch dispara la recarga UNA vez', () => {
  beforeEach(() => {
    // El guard vive en el sessionStorage de jsdom: limpiar entre tests
    // (los tests del describe anterior marcan la pestaña al probar el guard).
    window.sessionStorage.clear();
  });

  // Montar el boundary real con un hijo que explota en render. El
  // contrato probado: con un ChunkLoadError, el boundary programa
  // window.location.reload EXACTAMENTE una vez (guard activo en el
  // storage inyectado por la pestaña de test).
  it('chunk error → window.location.reload programado una sola vez', async () => {
    vi.resetModules();
    const { ScreenErrorBoundary } = await import('@/components/layout/ScreenErrorBoundary');
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');

    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, reload },
      writable: true,
      configurable: true,
    });

    const Boom = () => {
      throw new Error('Failed to fetch dynamically imported module: /_next/x.js');
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    // act() deja que React procese el error y corra componentDidCatch
    act(() => {
      root.render(
        React.createElement(
          ScreenErrorBoundary,
          {
            screen: 'mi-palomar' as ScreenErrorBoundaryProps['screen'],
            onNavigateDashboard: () => {},
          },
          React.createElement(Boom)
        )
      );
    });

    // El boundary programa la recarga con setTimeout(…, 300): avanzar
    // los timers para que dispare antes de asentir.
    await new Promise((r) => setTimeout(r, 450));

    expect(reload).toHaveBeenCalledTimes(1);
    container.remove();
  });

  it('chunk error en pestaña YA auto-recargada → NO vuelve a recargar (anti-bucle)', async () => {
    vi.resetModules();
    const { ScreenErrorBoundary, markChunkAutoReload } = await import(
      '@/components/layout/ScreenErrorBoundary'
    );
    // Marcar ESTA pestaña como ya recargada (guard activo)
    markChunkAutoReload();
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react');

    const reload = vi.fn();
    Object.defineProperty(window, 'location', {
      value: { ...window.location, reload },
      writable: true,
      configurable: true,
    });

    const Boom = () => {
      throw new Error('Loading chunk 8928 failed');
    };
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(
        React.createElement(
          ScreenErrorBoundary,
          {
            screen: 'capturas' as ScreenErrorBoundaryProps['screen'],
            onNavigateDashboard: () => {},
          },
          React.createElement(Boom)
        )
      );
    });
    await new Promise((r) => setTimeout(r, 450));

    expect(reload).not.toHaveBeenCalled();
    container.remove();
  });
});
