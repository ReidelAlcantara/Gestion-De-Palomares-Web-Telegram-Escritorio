// ============================================
// TESTS: aviso de nueva versión del SW (Fase 3, ítem 7 — PG-30)
// ============================================
// Contrato de useSwUpdateToast:
//   - Pestaña nacida SIN controller: el PRIMER controllerchange es el
//     claim inicial → SILENCIO (no es una actualización). El segundo → toast.
//   - Pestaña nacida CON controller: cada controllerchange ES una
//     actualización en vivo → toast.
//   - Toast con acción "Recargar" (location.reload), UNA sola vez por
//     pestaña, no bloqueante (sin auto-recarga: PG-30 pide avisar).
//   - QvaPay: sin listener (F2-fix, misma directriz que UpdateDialog).
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const toastMock = vi.hoisted(() => vi.fn());
vi.mock('sonner', () => ({ toast: toastMock }));

const isQvaPayMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/platform', () => ({ isQvaPayMiniApp: isQvaPayMock }));

import { useSwUpdateToast, SW_UPDATE_TOAST_MESSAGE } from '@/hooks/useSwUpdateToast';

/** Stub de ServiceWorkerContainer que captura listeners de controllerchange. */
let controllerChange: (() => void) | null = null;
let removeListenerSpy: ReturnType<typeof vi.fn>;

function stubServiceWorker(initialController: object | null) {
  controllerChange = null;
  removeListenerSpy = vi.fn();
  const container = {
    controller: initialController,
    addEventListener: (_: string, listener: () => void) => {
      controllerChange = listener;
    },
    removeEventListener: removeListenerSpy,
  };
  Object.defineProperty(navigator, 'serviceWorker', {
    value: container,
    configurable: true,
  });
}

beforeEach(() => {
  toastMock.mockReset();
  isQvaPayMock.mockReturnValue(false);
});

afterEach(() => {
  // jsdom: restaurar la ausencia de serviceWorker del navegador
  // (los demás tests no deben ver el stub)
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
});

describe('useSwUpdateToast', () => {
  it('pestaña nacida SIN controller: el claim inicial NO avisa; la ACTUALIZACIÓN sí', () => {
    stubServiceWorker(null);
    renderHook(() => useSwUpdateToast());

    // Primer controllerchange = claim inicial del SW (primera visita)
    controllerChange?.();
    expect(toastMock).not.toHaveBeenCalled();

    // Segundo = SW nuevo tomó el control en vivo → aviso
    controllerChange?.();
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock).toHaveBeenCalledWith(SW_UPDATE_TOAST_MESSAGE, expect.objectContaining({
      action: expect.objectContaining({ label: 'Recargar' }),
    }));
  });

  it('pestaña nacida CON controller: el primer cambio YA es una actualización', () => {
    stubServiceWorker({ state: 'activated' });
    renderHook(() => useSwUpdateToast());

    controllerChange?.();
    expect(toastMock).toHaveBeenCalledTimes(1);
    expect(toastMock.mock.calls[0][0]).toBe(SW_UPDATE_TOAST_MESSAGE);
  });

  it('sin auto-recarga: el toast avisa, la acción la dispara el usuario', () => {
    stubServiceWorker({ state: 'activated' });
    renderHook(() => useSwUpdateToast());

    controllerChange?.();
    const options = toastMock.mock.calls[0][1];
    // Nada de location.reload automático: la pestaña sigue viva
    expect(options.action.label).toBe('Recargar');
    expect(typeof options.action.onClick).toBe('function');
    expect(options.duration).toBeGreaterThan(0); // no eterno, no instantáneo
  });

  it('una sola vez por pestaña aunque el SW vuelva a cambiar', () => {
    stubServiceWorker({ state: 'activated' });
    renderHook(() => useSwUpdateToast());

    controllerChange?.();
    controllerChange?.();
    controllerChange?.();
    expect(toastMock).toHaveBeenCalledTimes(1);
  });

  it('QvaPay (mini-app): ni se suscribe (F2-fix, sin overlays)', () => {
    isQvaPayMock.mockReturnValue(true);
    stubServiceWorker({ state: 'activated' });
    renderHook(() => useSwUpdateToast());

    expect(controllerChange).toBeNull();
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('sin serviceWorker (entorno sin soporte): no-op sin romper', () => {
    // jsdom no define navigator.serviceWorker por defecto — el hook debe
    // salir limpio sin listeners
    renderHook(() => useSwUpdateToast());
    expect(toastMock).not.toHaveBeenCalled();
  });

  it('al desmontar: el listener se retira', () => {
    stubServiceWorker({ state: 'activated' });
    const { unmount } = renderHook(() => useSwUpdateToast());
    unmount();
    expect(removeListenerSpy).toHaveBeenCalledWith('controllerchange', expect.any(Function));
  });
});
