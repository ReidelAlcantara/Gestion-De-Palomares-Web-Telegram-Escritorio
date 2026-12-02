// ============================================
// TESTS: ScreenErrorBoundary — chunks renombrados por deploy
// (Fase 3, ítem 7 — PG-30: fallback de recarga segura)
// ============================================
// Una pestaña abierta durante un deploy sigue viva con su documento
// VIEJO (skipWaiting+clientsClaim, lección W-4): al navegar a una
// pantalla aún no visitada, su chunk renombrado ya no existe → error
// de importación dinámica. El boundary lo detecta y ofrece
// "Recargar la app" (la salida real); "Reintentar" no lo traería.
// ============================================
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));

import {
  ScreenErrorBoundary,
  isChunkLoadError,
} from '@/components/layout/ScreenErrorBoundary';

/** Componente que explota al renderizar (para tumbar el boundary). */
function Bomb({ error }: { error: Error }): never {
  throw error;
}

function mount(error: Error) {
  return render(
    <ScreenErrorBoundary screen="mi-palomar" onNavigateDashboard={vi.fn()}>
      <Bomb error={error} />
    </ScreenErrorBoundary>
  );
}

const CHUNK_ERRORS = [
  // Chromium
  'Failed to fetch dynamically imported module: https://app.cu/_next/static/chunks/app/dashboard-abc123.js',
  // Firefox
  'error when dynamically importing module: expected',
  // Safari
  'Importing a module script failed.',
  // Webpack clásico
  'Loading chunk 42 failed.\nError: Loading chunk 42 failed',
  'Loading CSS chunk 7 failed',
];

const NON_CHUNK_ERRORS = [
  'Cannot read properties of undefined (reading "name")',
  'TypeError: network error',
];

describe('isChunkLoadError — patrones de chunk renombrado', () => {
  it.each(CHUNK_ERRORS)('detecta: %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true);
  });

  it.each(NON_CHUNK_ERRORS)('NO marca como chunk: %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(false);
  });

  it('tolera un valor no-Error (defensa)', () => {
    expect(isChunkLoadError('Failed to fetch dynamically imported module: x')).toBe(true);
    expect(isChunkLoadError(null)).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('ScreenErrorBoundary — chunk renombrado (pestaña vieja tras deploy)', () => {
  it('error de chunk → ofrece "Recargar la app" con el mensaje de versión nueva', () => {
    mount(new Error(CHUNK_ERRORS[0]));

    expect(screen.getByText(/Hay una versión nueva de la app/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Recargar la app/i })).toBeInTheDocument();
    // "Reintentar" NO: reintentar un módulo inexistente es un no-op
    expect(screen.queryByRole('button', { name: /^Reintentar$/i })).not.toBeInTheDocument();
  });

  it('error normal → el contrato original (Reintentar / Volver al inicio)', () => {
    mount(new Error(NON_CHUNK_ERRORS[0]));

    expect(screen.getByText(/Esta pantalla tuvo un problema/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reintentar/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Volver al inicio/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Recargar la app/i })).not.toBeInTheDocument();
  });
});
