// ============================================
// PAGINACIÓN DE LISTADOS (auditoría 2026-11-14, sprint 2 · v2 Fase 3, PG-21)
// ============================================
// Contrato común para los GET de listado:
//   ?limit=N      → recorta la respuesta a N filas (1..MAX_LIST_LIMIT)
//   ?offset=M     → salta las primeras M filas (>= 0) [compatibilidad]
//   ?cursor=ms|id → KEYSET: filas anteriores a (col=ms, id) bajo el orden
//                   estable [{col} desc, {id} desc] — paginación profunda
//                   O(1) (el offset es O(n) en profundidad)
//
// v2 (Fase 3, ítem 3 de la auditoría §7 — PG-21): las rutas de tablas
// crecientes fijan defaultLimit — sin ?limit ya NADIE recibe una colección
// entera por HTTP. El conjunto completo lo reconstruye el cliente por
// páginas encadenadas con ?cursor (helper fetchAllPages de
// src/lib/list-pages.ts): cada respuesta queda acotada, el espejo offline
// se alimenta página a página.
//
// La respuesta sigue siendo un array plano. Cuando la página salió llena
// (pudo haber más filas), la ruta añade el header x-next-cursor con el
// token de la página siguiente — el "load more" del cliente sin cambiar
// la forma del body (consumidores existentes intactos).
//
// ?cursor y ?offset son incompatibles (el offset bajo keyset no significa
// nada): la ruta responde 400 sin tocar la BD.
// ============================================

// Techo de filas por petición: incluso con limit explícito, nadie
// necesita más de 200 filas de golpe en la mini-app
export const MAX_LIST_LIMIT = 200;

// Default de las rutas de tablas crecientes (Fase 3): sin ?limit la ruta
// responde 100 filas + x-next-cursor — nunca el historial completo
export const DEFAULT_LIST_LIMIT = 100;

/** Cursor keyset: (valor de la columna de orden, id) de la última fila vista. */
export interface ListCursor {
  col: Date;
  id: string;
}

export type ParsedListPagination =
  | { ok: true; take?: number; skip?: number; cursor?: ListCursor }
  | { ok: false; error: string };

/**
 * Valida y normaliza ?limit / ?offset / ?cursor de los GET de listado.
 * Devuelve take/skip listos para findMany de Prisma + el cursor keyset
 * opcional, o un error de validación para responder 400 sin tocar la
 * capa de datos.
 */
export function parseListPagination(
  searchParams: URLSearchParams,
  opts: { defaultLimit?: number } = {},
): ParsedListPagination {
  const rawLimit = searchParams.get('limit');
  const rawOffset = searchParams.get('offset');
  const rawCursor = searchParams.get('cursor');

  let take: number | undefined;
  let skip: number | undefined;
  let cursor: ListCursor | undefined;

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

  if (rawCursor !== null) {
    // cursor y offset son mecanismos de paginación distintos: juntos no
    // significan nada — rechazo explícito en lugar de ignorar en silencio
    if (rawOffset !== null) {
      return {
        ok: false,
        error: 'Parámetros incompatibles: cursor y offset no pueden combinarse',
      };
    }
    // Token "<epoch-ms>|<id>": el ms es un entero de época y el id el
    // desempate del orden estable ([{col} desc, {id} desc])
    const match = rawCursor.match(/^(\d{1,16})\|([A-Za-z0-9_-]{1,64})$/);
    if (!match) {
      return {
        ok: false,
        error: `Parámetro cursor inválido: se esperaba "<ms>|<id>" (recibido: "${rawCursor}")`,
      };
    }
    const ms = Number(match[1]);
    if (!Number.isFinite(ms)) {
      return { ok: false, error: `Parámetro cursor inválido: ms fuera de rango` };
    }
    cursor = { col: new Date(ms), id: match[2] };
  }

  return { ok: true, take, skip, cursor };
}

/**
 * Condición keyset para el where de Prisma: filas ESTRICAMENTE anteriores
 * a (col, id) bajo el orden [{col} desc, {id} desc]:
 *   col < v  OR  (col = v AND id < idCursor)
 * Se entrega como entrada AND para NO pisar los OR de búsqueda de las
 * rutas (pigeons/captures usan where.OR para el search).
 */
export function listCursorCondition(cursor: ListCursor, field: string): Record<string, unknown> {
  return {
    OR: [
      { [field]: { lt: cursor.col } },
      { AND: [{ [field]: cursor.col }, { id: { lt: cursor.id } }] },
    ],
  };
}

/**
 * Token x-next-cursor de la página siguiente: solo cuando la página salió
 * LLENA (pudo haber más filas — el cliente encadena hasta página corta).
 * Toma el último row del array y lo serializa como "<ms>|<id>".
 */
export function buildNextListCursor(
  rows: Array<{ id: string }>,
  take: number | undefined,
  field: string,
): string | null {
  if (!take || rows.length < take) return null;
  const last = rows[rows.length - 1] as { id: string } & Record<string, unknown>;
  const raw = last[field];
  if (raw === null || raw === undefined) return null;
  const ms = raw instanceof Date ? raw.getTime() : new Date(raw as string | number).getTime();
  if (!Number.isFinite(ms)) return null;
  return `${ms}|${last.id}`;
}
