// ============================================
// LECTURA DE BODY JSON CON LÍMITE REAL DE BYTES (v4.25.0)
// Auditoría 4.24.0, hallazgos N-10 (import) y PG-23 (upload): el límite
// de REGISTROS (5.000) o el chequeo de Content-Length no protegen el
// CONSUMO DE MEMORIA del parseo — `request.json()`/`request.text()`
// cargan el body completo en memoria antes de cualquier validación, y
// si el header Content-Length falta (transferencia chunked), el cuerpo
// entero se lee y parsea sin control.
//
// Este helper aplica un límite REAL por stream: lee el body por trozos
// y aborta en cuanto supera el máximo, ANTES de JSON.parse — con o sin
// Content-Length. El límite por header (cuando existe) sigue siendo el
// rechazo más barato y se comprueba primero.
// ============================================
import type { NextRequest } from 'next/server';

export class BodyTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`El cuerpo de la petición supera el límite de ${maxBytes} bytes`);
    this.name = 'BodyTooLargeError';
  }
}

export class BodyNotJsonError extends Error {
  constructor() {
    super('El cuerpo de la petición no es JSON válido');
    this.name = 'BodyNotJsonError';
  }
}

/**
 * Lee y parsea el body JSON de una request con tope DURO de bytes:
 *   1. Content-Length presente y mayor al tope → rechazo inmediato
 *      (sin leer un solo byte del stream).
 *   2. Lectura por trozos con acumulador acotado: si el body supera el
 *      tope, se aborta el stream y se rechaza ANTES del JSON.parse —
 *      cubre las transferencias chunked sin Content-Length.
 * Devuelve el objeto parseado; lanza BodyTooLargeError/BodyNotJsonError.
 */
export async function readJsonWithByteLimit<T = unknown>(
  request: NextRequest,
  maxBytes: number
): Promise<T> {
  // 1. Rechazo barato por header (cuando existe)
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new BodyTooLargeError(maxBytes);
  }

  // 2. Límite real por stream: acumular por trozos y abortar al superar
  //    el tope. request.body es un ReadableStream estándar en Next.js.
  if (!request.body) {
    throw new BodyNotJsonError();
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        // Abortar el stream libera el socket; el límite ya se rompió —
        // no tiene sentido seguir leyendo (memoria y CPU).
        await reader.cancel().catch(() => {
          /* cancelación best-effort */
        });
        throw new BodyTooLargeError(maxBytes);
      }
      chunks.push(value);
    }
  }

  // 3. Parsear el texto acotado
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: false }).decode(concatChunks(chunks, total));
  } catch {
    throw new BodyNotJsonError();
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new BodyNotJsonError();
  }
}

/** Concatena los trozos leídos en un solo buffer (total ya acotado). */
function concatChunks(chunks: Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.byteLength;
  }
  return out;
}
