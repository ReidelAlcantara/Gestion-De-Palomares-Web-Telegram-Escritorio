// ============================================
// PAGINACIÓN DE LISTADOS (auditoría 2026-11-14, sprint 2)
// ============================================
// Contrato común para los GET de listado:
//   ?limit=N   → recorta la respuesta a N filas (1..MAX_LIST_LIMIT)
//   ?offset=M  → salta las primeras M filas (>= 0)
// Ambos opcionales: sin ?limit la ruta devuelve el listado completo
// (lo consumen el espejo offline, los KPIs de Mi Palomar y los
// selectores de palomas); las rutas con feed global (mercado común)
// pueden fijar un defaultLimit para acotar el crecimiento.
// La respuesta sigue siendo un array plano: si length === limit, el
// cliente asume que hay más filas (heurística clásica de "load more").
// ============================================

// Techo de filas por petición: incluso con limit explícito, nadie
// necesita más de 200 filas de golpe en la mini-app
export const MAX_LIST_LIMIT = 200;

export type ParsedListPagination =
  | { ok: true; take?: number; skip?: number }
  | { ok: false; error: string };

/**
 * Valida y normaliza ?limit / ?offset de los GET de listado.
 * Devuelve take/skip listos para findMany de Prisma, o un error de
 * validación para responder 400 sin tocar la capa de datos.
 */
export function parseListPagination(
  searchParams: URLSearchParams,
  opts: { defaultLimit?: number } = {},
): ParsedListPagination {
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');

  let take: number | undefined;
  let skip: number | undefined;

  if (rawLimit !== null) {
    const n = Number(rawLimit);
    // Valor vacío ("?limit=") tratado como inválido, no como 0
    if (rawLimit.trim() === '' || !Number.isInteger(n) || n < 1) {
      return {
        ok: false,
        error: `Parámetro limit inválido: debe ser un entero >= 1 (recibido: "${rawLimit}")`,
      };
    }
    take = Math.min(n, MAX_LIST_LIMIT);
  } else if (opts.defaultLimit !== undefined) {
    take = opts.defaultLimit;
  }

  if (rawOffset !== null) {
    const n = Number(rawOffset);
    // Valor vacío ("?offset=") tratado como inválido, no como 0
    if (rawOffset.trim() === '' || !Number.isInteger(n) || n < 0) {
      return {
        ok: false,
        error: `Parámetro offset inválido: debe ser un entero >= 0 (recibido: "${rawOffset}")`,
      };
    }
    skip = n;
  }

  return { ok: true, take, skip };
}
