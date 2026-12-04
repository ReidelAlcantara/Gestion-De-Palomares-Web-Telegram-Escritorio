// ============================================
// TESTS: fetchAllPages — cliente de listados paginados (Fase 3, PG-21)
// ============================================
// Contrato: primera página ?limit=100, siguientes ?cursor=… mientras el
// header x-next-cursor esté presente; página corta = fin. Guard
// anticiclado de MAX_PAGES.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

const apiFetchMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/api', () => ({ apiFetch: apiFetchMock }));

import { fetchAllPages } from '@/lib/list-pages';

function pageResponse(rows: unknown[], nextCursor?: string) {
  const headers = new Headers();
  if (nextCursor) headers.set('x-next-cursor', nextCursor);
  return new Response(JSON.stringify(rows), { status: 200, headers });
}

beforeEach(() => {
  apiFetchMock.mockReset();
});

describe('fetchAllPages', () => {
  it('una sola página corta → 1 request, sin cursor', async () => {
    apiFetchMock.mockResolvedValueOnce(pageResponse([{ id: 'a' }, { id: 'b' }]));
    const rows = await fetchAllPages('/api/captures');
    expect(rows).toEqual([{ id: 'a' }, { id: 'b' }]);
    expect(apiFetchMock).toHaveBeenCalledTimes(1);
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/captures?limit=100');
  });

  it('encadena páginas por x-next-cursor hasta la corta', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({ id: `a${i}` }));
    const second = Array.from({ length: 40 }, (_, i) => ({ id: `b${i}` }));
    apiFetchMock
      .mockResolvedValueOnce(pageResponse(first, '1700000000000|a99'))
      .mockResolvedValueOnce(pageResponse(second));

    const rows = await fetchAllPages('/api/captures');
    expect(rows).toHaveLength(140);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/captures?limit=100');
    expect(apiFetchMock.mock.calls[1][0]).toBe(
      '/api/captures?limit=100&cursor=1700000000000%7Ca99',
    );
  });

  it('respeta los query params existentes del path (?status=ACTIVE)', async () => {
    apiFetchMock.mockResolvedValueOnce(pageResponse([]));
    await fetchAllPages('/api/pigeons?status=ACTIVE');
    expect(apiFetchMock.mock.calls[0][0]).toBe('/api/pigeons?status=ACTIVE&limit=100');
  });

  it('lote exacto: página llena + página vacía rematando → termina', async () => {
    const first = Array.from({ length: 100 }, (_, i) => ({ id: `a${i}` }));
    apiFetchMock
      .mockResolvedValueOnce(pageResponse(first, '1700000000000|a99'))
      .mockResolvedValueOnce(pageResponse([], '1700000000000|a99'));
    const rows = await fetchAllPages('/api/treatments');
    expect(rows).toHaveLength(100);
    expect(apiFetchMock).toHaveBeenCalledTimes(2);
  });

  it('HTTP de error → throw (el caller muestra el espejo offline)', async () => {
    apiFetchMock.mockResolvedValueOnce(new Response('nope', { status: 500 }));
    await expect(fetchAllPages('/api/captures')).rejects.toThrow('list HTTP 500');
  });

  it('respuesta no-array → throw (contrato roto detectado)', async () => {
    apiFetchMock.mockResolvedValueOnce(new Response('{"error":1}', { status: 200 }));
    await expect(fetchAllPages('/api/captures')).rejects.toThrow('no-array');
  });

  it('v4.25.0 (N-06): guard agotado con cursor pendiente → LIST_TRUNCATED (nunca un parcial silencioso)', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `x${i}` }));
    apiFetchMock.mockImplementation(async () => pageResponse(full, '1700000000000|x99'));
    await expect(fetchAllPages('/api/captures')).rejects.toThrow('Listado truncado');
    expect(apiFetchMock).toHaveBeenCalledTimes(100);
  });

  it('v4.25.0 (N-06): fin exacto en la última página permitida (sin cursor tras la 100ª) → array completo, sin throw', async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ id: `x${i}` }));
    // 99 páginas con cursor + la página 100 SIN cursor (fin del listado)
    for (let i = 0; i < 99; i++) {
      apiFetchMock.mockImplementationOnce(async () => pageResponse(full, '1700000000000|x99'));
    }
    apiFetchMock.mockImplementationOnce(async () => pageResponse(full));
    const rows = await fetchAllPages('/api/captures');
    expect(apiFetchMock).toHaveBeenCalledTimes(100);
    expect(rows).toHaveLength(10000);
  });
});
