// ============================================
// TESTS - P2-05: error honesto del calendario
// de tratamientos (v4.3.12)
//
// El componente TratamientosScreen decide `calendarError` según tres
// caminos de carga del mes. Este test cubre la MISMA lógica de decisión
// a nivel de componente: fallo de red con espejo vacío → error visible;
// fallo de red con espejo con datos → respaldo etiquetado (no error
// crudo); respuesta OK → error en false.
//
// Se mockea apiFetch/getCachedRows y se monta el componente real.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...a: unknown[]) => apiFetch(...a) }));

const getCachedRows = vi.fn();
const cacheRows = vi.fn();
vi.mock('@/lib/sync/engine', async () => {
  const actual = await vi.importActual<object>('@/lib/sync/engine');
  return { ...actual, getCachedRows: (...a: unknown[]) => getCachedRows(...a), cacheRows: (...a: unknown[]) => cacheRows(...a) };
});

const useAppStore = vi.fn();
vi.mock('@/store/app-store', () => ({ useAppStore: (sel: (s: unknown) => unknown) => useAppStore(sel) }));

// TratamientosScreen importa sonner (toast) — mockear para aislar el test
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

// Datos que devolvería /api/treatments (lista) — mínimos para no romper
// los renders de TreatmentCard
const LIST = [
  {
    id: 't1', pigeonId: 'p1', pigeonName: 'Paloma', disease: 'Coccidiosis',
    medication: 'Medicina', startDate: '2026-11-01', endDate: '2026-11-05',
    isActive: false, notes: '',
  },
];

async function importScreen() {
  const mod = await import('@/components/screens/modules/TratamientosScreen');
  return mod.TratamientosScreen;
}

describe('TratamientosScreen — P2-05 calendario honesto', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockImplementation((sel: (s: unknown) => unknown) => {
      const state = { navigate: vi.fn(), platform: 'browser' };
      return sel(state);
    });
    // /api/treatments (lista) SIEMPRE OK en estos tests — el foco es el
    // calendario (/api/treatments/calendar)
    apiFetch.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/treatments/calendar')) {
        return { ok: true, json: async () => ({ treatments: [], totalDaysInMonth: 30 }) };
      }
      // Fase 3 (PG-21): el listado viaja por fetchAllPages, que lee el
      // header x-next-cursor — la respuesta debe ser una Response real
      return new Response(JSON.stringify(LIST), { status: 200 });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('red caída + espejo vacío → aviso "No se pudo cargar" visible con botón Reintentar', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/treatments/calendar')) throw new Error('network down');
      return new Response(JSON.stringify(LIST), { status: 200 });
    });
    getCachedRows.mockResolvedValue([]);

    const Screen = await importScreen();
    render(<Screen />);

    await waitFor(
      () => expect(screen.queryAllByText(/No se pudo cargar el calendario/i).length).toBeGreaterThan(0),
      { timeout: 3000 }
    );
    expect(screen.queryAllByRole('button', { name: /Reintentar/i }).length).toBeGreaterThan(0);
  });

  it('red caída + espejo con datos → respaldo etiquetado como "sin actualizar" (datos viejos marcados)', async () => {
    apiFetch.mockImplementation(async (url: string) => {
      if (String(url).startsWith('/api/treatments/calendar')) throw new Error('network down');
      return new Response(JSON.stringify(LIST), { status: 200 });
    });
    // El espejo devuelve filas → el calendario se pinta desde el espejo
    getCachedRows.mockResolvedValue([
      {
        id: 't1', table: 'treatments', pigeonId: 'p1',
        startDate: '2026-11-01', endDate: '2026-11-05',
        deletedAt: null, disease: 'Coccidiosis', medication: 'Medicina', notes: '',
      },
    ]);

    const Screen = await importScreen();
    render(<Screen />);

    await waitFor(
      () => expect(screen.queryAllByText(/Calendario sin actualizar/i).length).toBeGreaterThan(0),
      { timeout: 3000 }
    );
  });

  it('respuesta OK → sin aviso de error', async () => {
    getCachedRows.mockResolvedValue([]);

    const Screen = await importScreen();
    render(<Screen />);

    await waitFor(
      () => expect(screen.queryAllByText(/No se pudo cargar el calendario|Calendario sin actualizar/i).length).toBe(0),
      { timeout: 3000 }
    );
  });
});
