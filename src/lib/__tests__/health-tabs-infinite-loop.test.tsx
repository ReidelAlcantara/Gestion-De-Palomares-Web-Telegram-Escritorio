// ============================================
// TESTS - Regresión del bug de las pestañas «Prevención» y «Stock»
// (reporte del dueño, v4.29.0-v4.30.0)
//
// SÍNTOMA: al abrir las pestañas Prevención (planes preventivos) y
// Stock (botiquín) del módulo Tratamientos, la sección quedaba
// cargando indefinidamente y el botón «Nuevo plan / Nuevo lote»
// nunca se habilitaba.
//
// CAUSA RAÍZ: useI18n() devolvía una `t` RECREADA en cada render
// (closure nuevo). ProtocolsSection y StockSection declaran su loader
// con useCallback(deps [t]) y el efecto de montaje depende del loader:
// t nueva → loader nuevo → efecto re-disparado → fetch → setState →
// re-render → t nueva… BUCLE INFINITO de fetch con loading=true eterno
// (y el botón «Nuevo» tiene disabled={loading}).
//
// LA PRUEBA: monta la sección REAL (con el store de i18n real, sin
// mocks de módulo) con apiFetch mockeado que responde OK vacío, y
// afirma dos cosas:
//   1. La sección SALE del estado de carga (pinta «Sin planes
//      preventivos» / «Botiquín vacío» — el estado vacío honesto).
//   2. El fetch del listado NO se repite: el mismo URL se pide UNA
//      sola vez por montaje (el bucle pedía decenas por segundo).
//
// La corrección (v4.31.0): t pasa a ser una función module-level de
// identidad constante que resuelve el locale desde el store de Zustand
// EN CADA INVOCACIÓN (reactiva sin closures por render).
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

const apiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => apiFetch(...args) }));

// isOnline: la sección declara su necesidad de conexión; en el test
// el navegador jsdom está «online» para no esconder los estados vacíos
const isOnline = vi.fn(() => true);
vi.mock('@/lib/platform', () => ({ isOnline: () => isOnline() }));

const useAppStore = vi.fn();
vi.mock('@/store/app-store', () => ({ useAppStore: (sel: (s: unknown) => unknown) => useAppStore(sel) }));

// sonner (toast) — mockear para aislar el test de la red real de toasts
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

async function importSection(relPath: string) {
  const mod = await import(relPath);
  return mod.ProtocolsSection ?? mod.StockSection;
}

describe('Regresión v4.31.0 — pestañas Prevención/Stock sin bucle de carga', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useAppStore.mockImplementation((sel: (s: unknown) => unknown) => {
      const state = { navigate: vi.fn(), platform: 'browser' };
      return sel(state);
    });
    // GET del listado SIEMPRE OK vacío (los dos endpoints comparten el
    // shape { lots, summary } o array vacío — la sección decide por URL)
    apiFetch.mockImplementation(async (url: string) =>
      new Response(JSON.stringify(String(url).startsWith('/api/health/stock') ? { lots: [], summary: null } : []), { status: 200 })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('ProtocolsSection: sale de la carga (estado vacío visible) y sin bucle de fetch', async () => {
    const Section = await importSection('@/components/treatment/ProtocolsSection');
    render(<Section />);

    // El estado vacío honesto es la prueba de que loading bajó a false
    await waitFor(
      () => expect(screen.queryAllByText(/Sin planes preventivos/i).length).toBeGreaterThan(0),
      { timeout: 3000 }
    );

    // Contrato central del fix: el listado se pidió EXACTAMENTE una
    // vez — el bucle del bug re-pedía el URL en cada re-render
    const listCalls = apiFetch.mock.calls.filter(([u]) => String(u).startsWith('/api/health/protocols'));
    expect(listCalls.length).toBe(1);
  });

  it('StockSection: sale de la carga (estado vacío visible) y sin bucle de fetch', async () => {
    const Section = await importSection('@/components/treatment/StockSection');
    render(<Section />);

    await waitFor(
      () => expect(screen.queryAllByText(/Botiquín vacío/i).length).toBeGreaterThan(0),
      { timeout: 3000 }
    );

    const listCalls = apiFetch.mock.calls.filter(([u]) => String(u).startsWith('/api/health/stock'));
    expect(listCalls.length).toBe(1);
  });

  it('t de useI18n: identidad ESTABLE entre renders (contrato del store)', async () => {
    // El contrato que rompía el bucle: dos llamadas a useI18n() (p. ej.
    // re-render del componente padre) deben devolver LA MISMA función t.
    // Con el bug, cada render creaba un closure nuevo. Se monta un
    // componente sonda que registra t en cada render y se fuerza un
    // re-render (setState) para comparar las referencias.
    const { useI18n } = await import('@/lib/i18n-store');
    const { useState } = await import('react');
    const seen: Array<unknown> = [];

    function Probe() {
      const { t } = useI18n();
      const [, setTick] = useState(0);
      seen.push(t);
      return (
        <button type="button" onClick={() => setTick((n) => n + 1)}>
          rerender
        </button>
      );
    }

    // fireEvent envuelve el click en act(): el re-render ocurre síncrono
    const { fireEvent } = await import('@testing-library/react');
    render(<Probe />);
    const button = screen.getByRole('button', { name: /rerender/i });
    fireEvent.click(button); // re-render → nueva llamada a useI18n()
    fireEvent.click(button);

    // Los 3 renders (montaje + 2 forzados) deben ver LA MISMA t
    expect(seen.length).toBeGreaterThanOrEqual(3);
    for (const fn of seen) expect(fn).toBe(seen[0]);
  });

  it('t traduce con el locale ACTUAL del store (reactiva pese a identidad fija)', async () => {
    // La identidad constante no puede costar la reactividad: cambiar el
    // locale del store cambia la traducción de la MISMA función t. Se
    // usa la t exportada del módulo (la que el hook devuelve) — llamada
    // directa, sin hook (los hooks solo valen dentro de componentes).
    const { useLocaleStore, t } = await import('@/lib/i18n-store');

    useLocaleStore.setState({ locale: 'es' });
    expect(t('health.protocolsTitle')).toBe('Calendario sanitario anual');

    useLocaleStore.setState({ locale: 'en' });
    expect(t('health.protocolsTitle')).toBe('Yearly health calendar');

    // Restaurar el idioma por defecto para los demás tests del archivo
    useLocaleStore.setState({ locale: 'es' });
  });
});
