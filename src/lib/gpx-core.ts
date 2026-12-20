// ============================================
// GPX/KML NÚCLEO PURO — V5 Fase H «Telemetría» (P7-2)
// ============================================
// Parseo de pistas GPS de las sueltas (GPX 1.1 con trkpt/rtept y KML
// con <coordinates> de LineString), cálculo del resumen deportivo
// (distancia haversine, duración, desnivel) y re-serialización a GPX
// para VERIFICAR el viaje completo (importar → exportar — criterio de
// salida de la fase «GPX verificado»).
//
// PURO y compartido cliente-servidor (mismo patrón que speed.ts de la
// Fase D): sin Prisma, sin Node, sin red — el panel de telemetría y
// las rutas API usan ESTE motor para que la distancia que ve el
// usuario en la app sea EXACTAMENTE la del servidor (cero deriva).
// El parseo es intencionalmente sin dependencias XML (DOMParser no
// existe en el runtime del servidor de Node y añadir un parser al
// bundle rompe el presupuesto de peso del plan §7.5): los archivos
// GPX/KML los generan aplicaciones de reloj/app de tracking, cuya
// salida es XML plano y regular; el extractor de bloques + atributos
// está anclado a los elementos del estándar y falla explícito
// (TrackParseError) en vez de inventar datos.
// ============================================

/** Error de parseo explícito (mensaje en español para la UI). */
export class TrackParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TrackParseError';
  }
}

/** Un punto de la pista saneado. */
export interface TrackPoint {
  lat: number;
  lng: number;
  /** Elevación en metros (null = el archivo no la traía). */
  ele: number | null;
  /** Momento del punto (null = el archivo no traía horas). */
  time: Date | null;
}

/** Resumen deportivo de una pista (lo relacional de GpsTrack). */
export interface TrackSummary {
  pointCount: number;
  /** Distancia total en metros por haversine (suma de segmentos). */
  distanceM: number;
  /** Segundos entre el primer y último punto CON hora (null sin horas). */
  durationSec: number | null;
  /** Hora del primer punto con hora (null sin horas). */
  startedAt: Date | null;
  /** Hora del último punto con hora (null sin horas). */
  endedAt: Date | null;
  /** Desnivel positivo acumulado en metros (null si ningún punto traía ele). */
  elevationGainM: number | null;
}

/** Tope de puntos por pista: sanea el importe y protege la BD. */
export const TRACK_MAX_POINTS = 20_000;

// ============================================
// Haversine (misma Tierra esférica del sector, R = 6371 km)
// ============================================
/**
 * Distancia en METROS entre dos puntos (haversine). Función pura
 * exportada para las pruebas de redondeo y para reuso puntual.
 */
export function haversineM(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6_371_000; // radio terrestre medio en metros
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLng = (lng2 - lng1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

// ============================================
// Utilidades de extracción XML (bloques y atributos regulares)
// ============================================

/** Escapa texto para emitir XML válido (roundtrip del GPX exportado). */
export function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Decodifica entidades XML al leer: nombradas y NUMÉRICAS (los
 * editores de KML emiten &#45; para el guión, etc.). */
function unescapeXml(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Sanea un punto candidato: coordenadas numéricas dentro de rango.
 * Devuelve null si el punto es irrecuperable (se descarta en silencio
 * — GPS reales traen puntos corruptos aislados), pero las
 * coordenadas FUERA de rango rompen el resumen entero: se descartan
 * también y el conteo final decide si la pista es válida.
 */
function sanitizePoint(latRaw: number | null, lngRaw: number | null, ele: number | null, time: Date | null): TrackPoint | null {
  if (latRaw === null || lngRaw === null) return null;
  if (!Number.isFinite(latRaw) || !Number.isFinite(lngRaw)) return null;
  if (latRaw < -90 || latRaw > 90 || lngRaw < -180 || lngRaw > 180) return null;
  if (ele !== null && !Number.isFinite(ele)) ele = null;
  return { lat: latRaw, lng: lngRaw, ele, time };
}

function toNumberOrNull(raw: string | undefined): number | null {
  if (raw === undefined || raw.trim() === '') return null;
  const n = Number(raw.trim());
  return Number.isFinite(n) ? n : null;
}

function toDateOrNull(raw: string | undefined): Date | null {
  if (raw === undefined || raw.trim() === '') return null;
  // ISO 8601 (Z u offset): los relojes emiten esto; Date lo acepta.
  const t = new Date(raw.trim());
  return Number.isNaN(t.getTime()) ? null : t;
}

// ============================================
// PARSER GPX 1.1 (trkpt / rtept, múltiples segmentos)
// ============================================
/**
 * Parsea un documento GPX 1.1: recoge TODOS los puntos de todos los
 * <trkseg> y <rte> en orden de aparición (una suelta larga puede
 * venir segmentada). Soporta <ele> y <time> por punto y AMBAS formas
 * de punto: con cierre (<trkpt ...>…</trkpt>) y auto-cerrada
 * (<trkpt .../> — la que emiten la mayoría de los relojes).
 */
export function parseGpx(xml: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  // Punto con cuerpo (ele/time) o auto-cerrado — una sola pasada con
  // dos alternativas para respetar el ORDEN de aparición del documento.
  const pointRe = /<(?:trkpt|rtept)\b([^>]*?)(\/>|>([\s\S]*?)<\/(?:trkpt|rtept)>)/g;
  let m: RegExpExecArray | null;
  while ((m = pointRe.exec(xml)) !== null) {
    const attrs = m[1];
    const inner = m[3] ?? ''; // cuerpo vacío cuando es auto-cerrado
    const lat = toNumberOrNull(/(?:^|\s)lat\s*=\s*"([^"]*)"/.exec(attrs)?.[1]);
    const lng = toNumberOrNull(/(?:^|\s)lon\s*=\s*"([^"]*)"/.exec(attrs)?.[1]);
    const ele = toNumberOrNull(/<ele>([^<]*)<\/ele>/.exec(inner)?.[1]);
    const time = toDateOrNull(/<time>([^<]*)<\/time>/.exec(inner)?.[1]);
    const p = sanitizePoint(lat, lng, ele, time);
    if (p) points.push(p);
  }
  return points;
}

// ============================================
// PARSER KML (LineString <coordinates>)
// ============================================
/**
 * Parsea un KML: recoge TODOS los bloques <coordinates> en orden (un
 * track puede traer varias LineString). Cada token es "lng,lat[,ele]"
 * separado por espacios/saltos — el estándar KML invierte lat/lng
 * respecto a GPX y esa inversión ES la fuente clásica de errores de
 * importación; se documenta en la prueba de contrato del parser.
 */
export function parseKml(xml: string): TrackPoint[] {
  const points: TrackPoint[] = [];
  // Escaneo lineal con indexOf — SIN regex: la versión anterior
  // (/<coordinates>([\s\S]*?)<\/coordinates>/i) es cuadrática en el
  // peor caso (KML hostil con muchas aperturas sin cierre: el motor
  // re-escanea el resto del archivo desde cada apertura — hallazgo
  // js/polynomial-redos del CodeQL del primer CI completo de la 5.0.0)
  // y un archivo del tope de 1,5 MB no puede pagar ese backtracking.
  // Semántica IDÉNTICA a la regex: de cada apertura al primer cierre
  // que le siga, bloque a bloque, en orden de aparición. Se pierde la
  // tolerancia a mayúsculas del flag /i — el estándar KML es minúsculas
  // y este parser se declara anclado a los elementos del estándar.
  const OPEN = '<coordinates>';
  const CLOSE = '</coordinates>';
  let cursor = 0;
  for (;;) {
    const start = xml.indexOf(OPEN, cursor);
    if (start === -1) break;
    const end = xml.indexOf(CLOSE, start + OPEN.length);
    if (end === -1) break; // cierre ausente: no quedan bloques válidos
    const tokens = unescapeXml(xml.slice(start + OPEN.length, end)).trim().split(/\s+/);
    for (const token of tokens) {
      const parts = token.split(',');
      if (parts.length < 2) continue;
      const lng = toNumberOrNull(parts[0]);
      const lat = toNumberOrNull(parts[1]);
      const ele = toNumberOrNull(parts[2]);
      // KML no trae horas por punto: time = null (duración null).
      const p = sanitizePoint(lat, lng, ele, null);
      if (p) points.push(p);
    }
    cursor = end + CLOSE.length;
  }
  return points;
}

/** Detecta el formato por extensión declarada (no por contenido). */
export type TrackFormat = 'gpx' | 'kml';

/** Parsea según el formato declarado y aplica los topes de la fase. */
export function parseTrack(content: string, format: TrackFormat): TrackPoint[] {
  let points: TrackPoint[];
  if (format === 'kml') points = parseKml(content);
  else points = parseGpx(content);
  if (points.length === 0) {
    throw new TrackParseError(
      format === 'kml'
        ? 'El KML no contiene ninguna línea de coordenadas (<coordinates>)'
        : 'El GPX no contiene ningún punto de pista (<trkpt>/<rtept>)'
    );
  }
  if (points.length > TRACK_MAX_POINTS) {
    throw new TrackParseError(
      `La pista trae ${points.length.toLocaleString('es-ES')} puntos y el tope es ${TRACK_MAX_POINTS.toLocaleString('es-ES')} — expórtala con menos frecuencia de muestreo`
    );
  }
  if (points.length < 2) {
    throw new TrackParseError('La pista necesita al menos 2 puntos válidos');
  }
  return points;
}

// ============================================
// RESUMEN DEPORTIVO (lo que queda relacional en GpsTrack)
// ============================================
/**
 * Distancia total (m) por haversine acumulada entre puntos
 * consecutivos. Puntos sin coordenadas válidas ya fueron descartados
 * por el parser; aquí solo se suma.
 */
export function trackDistanceM(points: TrackPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineM(points[i - 1].lat, points[i - 1].lng, points[i].lat, points[i].lng);
  }
  return total;
}

/**
 * Resumen completo de la pista. Duración/fechas solo si hay horas
 * (KML nunca las trae → nulls honestos, nunca inventados). Desnivel
 * positivo solo si ALGÚN punto traía elevación.
 */
export function summarizeTrack(points: TrackPoint[]): TrackSummary {
  const withTime = points.filter((p) => p.time !== null);
  const first = withTime.length > 0 ? (withTime[0].time as Date) : null;
  const last = withTime.length > 0 ? (withTime[withTime.length - 1].time as Date) : null;

  let elevationGainM: number | null = null;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1].ele;
    const curr = points[i].ele;
    if (prev !== null && curr !== null) {
      const gain = curr - prev;
      if (elevationGainM === null) elevationGainM = 0;
      if (gain > 0) elevationGainM += gain;
    }
  }

  return {
    pointCount: points.length,
    distanceM: trackDistanceM(points),
    durationSec:
      first && last && last.getTime() >= first.getTime()
        ? Math.round((last.getTime() - first.getTime()) / 1000)
        : null,
    startedAt: first,
    endedAt: last,
    elevationGainM,
  };
}

// ============================================
// SERIALIZACIÓN A GPX (re-export del viaje — «GPX verificado»)
// ============================================
/**
 * Serializa los puntos a un documento GPX 1.1 válido. El roundtrip
 * parseGpx(serializeGpx(p)) devuelve los mismos puntos — así se
 * verifica en pruebas que el archivo guardado en la BD es el mismo
 * viaje que entró (criterio de la fase).
 * Emitimos <time> en ISO UTC (Z) porque el estándar exige timestamps
 * UTC y los relojes de tracking lo esperan.
 */
export function serializeGpx(points: TrackPoint[], name: string): string {
  const iso = (d: Date | null) =>
    d === null ? '' : new Date(d.getTime()).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const rows = points
    .map((p) => {
      const parts = [`lat="${p.lat}"`, `lon="${p.lng}"`];
      const inner: string[] = [];
      if (p.ele !== null) inner.push(`<ele>${p.ele.toFixed(2)}</ele>`);
      if (p.time !== null) inner.push(`<time>${iso(p.time)}</time>`);
      return `      <trkpt ${parts.join(' ')}>${inner.join('')}</trkpt>`;
    })
    .join('\n');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<gpx version="1.1" creator="PalomaGest" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <trk>\n` +
    `    <name>${escapeXml(name)}</name>\n` +
    `    <trkseg>\n${rows}\n    </trkseg>\n` +
    `  </trk>\n` +
    `</gpx>\n`
  );
}

// ============================================
// FORMATEO DE PRESENTACIÓN (compartido panel/rutas)
// ============================================
/** «12,34 km» / «845 m» — la unidad del nicho para la UI. */
export function formatDistance(meters: number | null): string {
  if (meters === null) return '—';
  if (meters >= 1000) return `${(meters / 1000).toFixed(2).replace('.', ',')} km`;
  return `${Math.round(meters)} m`;
}

/** «1 h 05 min» / «42 min» / «3 min» — duración legible. */
export function formatDuration(seconds: number | null): string {
  if (seconds === null) return '—';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h > 0) return `${h} h ${String(m).padStart(2, '0')} min`;
  return `${Math.max(1, m)} min`;
}
