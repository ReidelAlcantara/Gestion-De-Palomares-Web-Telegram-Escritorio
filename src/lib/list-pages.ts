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
//
// v4.25.0 (N-06/OFF-10, auditoría 4.24.0 — P2): si el guard corta el
// bucle QUEDANDO páginas por descargar (x-next-cursor presente), la
// función lanza LIST_TRUNCATED en vez de devolver el array parcial
// como si fuese completo. ANTES un espejo offline o selector que
// dependiera de fetchAllPages guardaba silenciosamente una copia
// INCOMPLETA (y la prueba del guard legitimaba ese comportamiento).
// Los callers ya tratan un throw mostrando el espejo offline o el
// error — jamás cachearán un conjunto incompleto como completo.
// ============================================
import { apiFetch } from './api';

const PAGE_SIZE = 100;
const MAX_PAGES = 100;

/**
 * Error explícito de truncamiento: el listado superó el guard de
 * MAX_PAGES y QUEDAN páginas por descargar. El caller NO debe cachear
 * el resultado parcial como completo (auditoría N-06).
 */
export class ListTruncatedError extends Error {
  constructor(path: string, public readonly pages: number) {
    super(
      `Listado truncado: ${path} superó el máximo de ${pages} páginas ` +
        'y quedan filas por descargar. No se devuelve un conjunto parcial como completo.'
    );
    this.name = 'ListTruncatedError';
  }
}

/**
 * Descarga todas las páginas de un listado y devuelve el conjunto
 * completo. Mantiene los query params existentes del path (search,
 * filtros) — la paginación se añade encima.
 *
 * V5 Fase A (P8-1): opts.fetcher permite sustituir apiFetch por
 * loftFetch (capturas del modo cuidador — mismas páginas y cursor,
 * pero con el header del palomar del dueño). Sin fetcher, el
 * comportamiento es idéntico al histórico (cero regresión).
 *
 * @example
 *   const rows = await fetchAllPages('/api/captures');
 *   const activos = await fetchAllPages('/api/pigeons?status=ACTIVE');
 */
export async function fetchAllPages<T = unknown>(
  path: string,
  opts: { signal?: AbortSignal; fetcher?: typeof apiFetch } = {},
): Promise<T[]> {
  const doFetch = opts.fetcher ?? apiFetch;
  const joiner = path.includes('?') ? '&' : '?';
  let url = `${path}${joiner}limit=${PAGE_SIZE}`;
  const out: T[] = [];

  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await doFetch(url, opts.signal ? { signal: opts.signal } : undefined);
    if (!res.ok) throw new Error(`list HTTP ${res.status}: ${path}`);
    const rows = (await res.json()) as T[];
    if (!Array.isArray(rows)) throw new Error(`list no-array: ${path}`);
    out.push(...rows);

    const next = res.headers.get('x-next-cursor');
    // Fin del listado: página corta (el servidor omite el header) o una
    // última página vacía rematando un lote exacto
    if (!next || rows.length === 0) break;
    // v4.25.0 (N-06): guard agotado CON cursor pendiente → el listado
    // NO cabe en el máximo de páginas; error explícito en vez de un
    // array parcial silencioso (el caller muestra el espejo/error).
    if (page === MAX_PAGES - 1) {
      throw new ListTruncatedError(path, MAX_PAGES);
    }
    url = `${path}${joiner}limit=${PAGE_SIZE}&cursor=${encodeURIComponent(next)}`;
  }

  return out;
}
