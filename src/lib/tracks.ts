// ============================================
// PISTAS GPS (BD + compresión) — V5 Fase H «Telemetría» (P7-2)
// ============================================
// Capa de servidor de las pistas GPX/KML: importa el archivo con el
// núcleo puro (gpx-core.ts), calcula el resumen deportivo, comprime
// el ORIGINAL (gzip+base64) a la columna de bytes y sirve el
// re-export a GPX (criterio de la fase «GPX verificado»).
//
// LÍMITE DURO: el original no puede pasar de ~1,5 MB (Base64 lo
// infla ×4/3 en JSON — el tope protege la ruta y el cuerpo de la
// petición); encima ya no es una pista de suelta sino un registro
// de alta frecuencia de otro deporte. Función ONLINE declarada (no
// entra al espejo del sync — aviso honesto en el panel).
// ============================================

import { gzipSync, gunzipSync } from 'node:zlib';
import { db } from '@/lib/db';
import {
  parseTrack,
  summarizeTrack,
  type TrackFormat,
  type TrackPoint,
  type TrackSummary,
} from '@/lib/gpx-core';

/** Tope del archivo original en bytes (antes de comprimir). */
export const TRACK_MAX_BYTES = 1_500_000;

export class TrackValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrackValidationError';
  }
}

// ============================================
// Compresión (gzip + base64 — la columna de bytes comprimidos)
// ============================================

/** Comprime a gzip y codifica base64 para persistir como TEXT. */
export function compressTrackContent(content: string): string {
  return gzipSync(Buffer.from(content, 'utf8'), { level: 9 }).toString('base64');
}

/** Descomprime la columna a la cadena original (para el re-export). */
export function decompressTrackContent(compressed: string): string {
  return gunzipSync(Buffer.from(compressed, 'base64')).toString('utf8');
}

// ============================================
// Operaciones de BD
// ============================================

export interface TrackRow {
  id: string;
  name: string;
  sourceFormat: string;
  pointCount: number;
  distanceM: number | null;
  durationSec: number | null;
  startedAt: string | null;
  endedAt: string | null;
  elevationGainM: number | null;
  contentBytes: number;
  createdAt: string;
}

function toRow(r: {
  id: string; name: string; sourceFormat: string; pointCount: number;
  distanceM: number | null; durationSec: number | null;
  startedAt: Date | null; endedAt: Date | null; elevationGainM: number | null;
  contentBytes: number; createdAt: Date;
}): TrackRow {
  return {
    id: r.id,
    name: r.name,
    sourceFormat: r.sourceFormat,
    pointCount: r.pointCount,
    distanceM: r.distanceM,
    durationSec: r.durationSec,
    startedAt: r.startedAt?.toISOString() ?? null,
    endedAt: r.endedAt?.toISOString() ?? null,
    elevationGainM: r.elevationGainM,
    contentBytes: r.contentBytes,
    createdAt: r.createdAt.toISOString(),
  };
}

/** Lista las pistas del usuario (resumen relacional, sin contenido). */
export async function listTracks(userId: string): Promise<TrackRow[]> {
  const rows = await db.gpsTrack.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    // El contenido comprimido NUNCA viaja en el listado (peso y
    // secretismo innecesario: la columna es de bytes, no de vitrina).
    select: {
      id: true, name: true, sourceFormat: true, pointCount: true,
      distanceM: true, durationSec: true, startedAt: true, endedAt: true,
      elevationGainM: true, contentBytes: true, createdAt: true,
    },
  });
  return rows.map(toRow);
}

/** Detalle de una pista (resumen) — propiedad verificada por fila. */
export async function getTrack(userId: string, trackId: string): Promise<TrackRow | null> {
  const r = await db.gpsTrack.findFirst({
    where: { id: trackId, userId },
    select: {
      id: true, name: true, sourceFormat: true, pointCount: true,
      distanceM: true, durationSec: true, startedAt: true, endedAt: true,
      elevationGainM: true, contentBytes: true, createdAt: true,
    },
  });
  return r ? toRow(r) : null;
}

/**
 * Importa una pista: valida tope de bytes, parsea con el núcleo
 * puro, resume y persiste el original comprimido. Devuelve la fila
 * de resumen (la misma forma del listado — la UI la muestra al instante).
 */
export async function createTrack(
  userId: string,
  name: string,
  content: string,
  format: TrackFormat,
): Promise<TrackRow> {
  if (Buffer.byteLength(content, 'utf8') > TRACK_MAX_BYTES) {
    throw new TrackValidationError(
      `El archivo pesa ${(Buffer.byteLength(content, 'utf8') / 1_000_000).toFixed(1)} MB y el tope es 1,5 MB`
    );
  }
  if (!name.trim()) {
    throw new TrackValidationError('Ponle un nombre a la pista');
  }

  // El motor puro aplica SUS topes (puntos) y falla con mensajes en
  // español listos para la UI (TrackParseError).
  const points: TrackPoint[] = parseTrack(content, format);
  const summary: TrackSummary = summarizeTrack(points);

  const created = await db.gpsTrack.create({
    data: {
      userId,
      name: name.trim().slice(0, 80),
      sourceFormat: format,
      pointCount: summary.pointCount,
      distanceM: summary.distanceM,
      durationSec: summary.durationSec,
      startedAt: summary.startedAt,
      endedAt: summary.endedAt,
      elevationGainM: summary.elevationGainM,
      contentCompressed: compressTrackContent(content),
      contentBytes: Buffer.byteLength(content, 'utf8'),
    },
    select: {
      id: true, name: true, sourceFormat: true, pointCount: true,
      distanceM: true, durationSec: true, startedAt: true, endedAt: true,
      elevationGainM: true, contentBytes: true, createdAt: true,
    },
  });
  return toRow(created);
}

/** Elimina una pista (borrado duro: no es entidad sincronizada). */
export async function deleteTrack(userId: string, trackId: string): Promise<boolean> {
  const deleted = await db.gpsTrack.deleteMany({ where: { id: trackId, userId } });
  return deleted.count > 0;
}

/**
 * Re-exporta la pista ORIGINAL tal como entró (byte a byte tras
 * descomprimir): lo que devuelve es EXACTAMENTE lo que el usuario
 * subió — sin re-serializar. La verificación del roundtrip
 * (serialize→parse→mismos puntos) vive en las pruebas del núcleo.
 */
export async function getTrackOriginalContent(
  userId: string,
  trackId: string,
): Promise<{ name: string; sourceFormat: string; content: string } | null> {
  const r = await db.gpsTrack.findFirst({
    where: { id: trackId, userId },
    select: { name: true, sourceFormat: true, contentCompressed: true },
  });
  if (!r) return null;
  return {
    name: r.name,
    sourceFormat: r.sourceFormat,
    content: decompressTrackContent(r.contentCompressed),
  };
}

/** Cuenta las pistas activas del usuario (cuota Free de la fase). */
export async function countTracks(userId: string): Promise<number> {
  return db.gpsTrack.count({ where: { userId } });
}
