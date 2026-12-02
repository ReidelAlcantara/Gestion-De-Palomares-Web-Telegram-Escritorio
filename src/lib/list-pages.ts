// ============================================
// CLIENTE DE LISTADOS PAGINADOS (Fase 3, ítem 3 — PG-21)
// ============================================
// Reconstruye el conjunto completo de un listado por PÁGINAS acotadas
// (?limit=100 + ?cursor=… encadenado por el header x-next-cursor):
// ninguna respuesta HTTP trae el historial completo, y el espejo offline
// (cacheRows) se alimenta página a página desde los callers.
//
// Contrato con el servidor (src/lib/pagination.ts v2):
//   - GET <path>?limit=100 → array plano + header x-next-cursor si la
//     página salió llena (puede haber más filas)
//   - GET <path>?limit=100&cursor=<ms>|<id> → página siguiente
//   - Página corta (o header ausente) → fin del listado
//
// Guard anticiclado: MAX_PAGES (100 páginas = 10.000 filas). El cursor
// solo retrocede (condición estrictamente menor), así que el bucle
// termina por diseño; el guard es la red de seguridad.
// ============================================
import { apiFetch } from './api';

const PAGE_SIZE = 100;
const MAX_PAGES = 100;

/**
 * Descarga todas las páginas de un listado y devuelve el conjunto
 * completo. Mantiene los query params existentes del path (search,
 * filtros) — la paginación se añade encima.
 *
 * @example
 *   const rows = await fetchAllPages('/api/captures');
 *   const activos = await fetchAllPages('/api/pigeons?status=ACTIVE');
 */
export async function fetchAllPages<T = unknown>(
  path: string,
  opts: { signal?: AbortSignal } = {},
): Promise<T[]> {
  const joiner = path.includes('?') ? '&' : '?';
  let url = `${path}${joiner}limit=${PAGE_SIZE}`;
  const out: T[] = [];

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await apiFetch(url, opts.signal ? { signal: opts.signal } : undefined);
    if (!res.ok) throw new Error(`list HTTP ${res.status}: ${path}`);
    const rows = (await res.json()) as T[];
    if (!Array.isArray(rows)) throw new Error(`list no-array: ${path}`);
    out.push(...rows);

    const next = res.headers.get('x-next-cursor');
    // Fin del listado: página corta (el servidor omite el header) o una
    // última página vacía rematando un lote exacto
    if (!next || rows.length === 0) break;
    url = `${path}${joiner}limit=${PAGE_SIZE}&cursor=${encodeURIComponent(next)}`;
  }

  return out;
}
