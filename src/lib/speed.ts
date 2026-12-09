// ============================================
// V5 FASE D (P3-4/P3-2) — MOTOR DE VELOCIDAD (núcleo puro)
// ============================================
// Velocidad de una captura dentro de su jornada: la jornada suelta a
// distancia conocida (distanceKm) a una hora (releaseTime HH:mm) y la
// captura ocurre a otra hora (captureTime HH:mm) del MISMO día de la
// jornada → velocidad = distancia ÷ tiempo de vuelo, en metros por
// minuto (m/min — la convención colombófila).
//
// Por qué núcleo puro (patrón withdrawal-core de la Fase C): la MISMA
// fórmula la ejecutan el servidor (ranking de la temporada, estadísticas
// de correlación clima) y el cliente (detalle de jornada sin red, sobre
// el espejo) — una sola fuente, cero deriva. Sin BD ni side-effects:
// testeable con casos puros.
//
// Casos que devuelve null (sin velocidad — honesto, no 0):
//   - jornada sin distancia, sin hora de suelta o captura sin hora
//   - hora malformada (formato no HH:mm)
//   - captura ANTERIOR a la suelta (dato mal cargado)
// Reglas de cálculo:
//   - mismo día: minutos = captureTime - releaseTime
//   - cruce de medianoche (captura al día siguiente, hasta 12 h): los
//     minutos se calculan +24 h — una captura que cruza la medianoche
//     es legítima en tiradas largas; más de 12 h se trata como dato
//     inconsistente y devuelve null (mejor sin velocidad que mentir).
// ============================================

/** Direcciones del viento aceptadas (P3-4, correlación clima). */
export const WIND_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] as const;
export type WindDirection = (typeof WIND_DIRECTIONS)[number];

/** Tope de horas de vuelo que el motor considera un cruce de medianoche legítimo. */
export const MAX_FLIGHT_HOURS = 12;

/** Parsea «HH:mm» a minutos desde medianoche. null si malformado. */
export function parseHHmm(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Minutos de vuelo entre la suelta y la captura (mismo día). Devuelve
 * null si algún dato falta/está malformado o la captura ANTES de la
 * suelta por más de MAX_FLIGHT_HOURS (dato inconsistente).
 */
export function flightMinutes(releaseTime: unknown, captureTime: unknown): number | null {
  const release = parseHHmm(releaseTime);
  const capture = parseHHmm(captureTime);
  if (release === null || capture === null) return null;
  let diff = capture - release;
  if (diff < 0) {
    // Cruce de medianoche legítimo: la captura del día siguiente suma
    // 24 h al tiempo de vuelo — legítimo hasta MAX_FLIGHT_HOURS (12 h
    // de vuelo real); más allá se trata como dato inconsistente.
    const wrapped = diff + 24 * 60;
    if (wrapped > 0 && wrapped <= MAX_FLIGHT_HOURS * 60) {
      diff = wrapped;
    } else {
      return null; // vuelo «negativo» imposible o >12 h cruzando: dato inconsistente
    }
  }
  return diff;
}

/**
 * Velocidad de la captura en METROS POR MINUTO, o null cuando no se
 * puede computar (falta distancia/hora o el vuelo es inconsistente).
 * m/min = distancia_km × 1000 ÷ minutos de vuelo.
 */
export function computeVelocityMPerMin(
  distanceKm: unknown,
  releaseTime: unknown,
  captureTime: unknown,
): number | null {
  const km = typeof distanceKm === 'number' ? distanceKm : Number(distanceKm);
  if (!Number.isFinite(km) || km <= 0) return null;
  const minutes = flightMinutes(releaseTime, captureTime);
  if (minutes === null || minutes <= 0) return null;
  const mPerMin = (km * 1000) / minutes;
  // Redondeo a entero (m/min): la convención del ranking colombófilo
  // no usa decimales y evita falsas precisiones con horas estimadas.
  return Math.round(mPerMin);
}

/** Formatea una velocidad para la UI (m/min) — null se muestra «—». */
export function formatVelocity(velocity: number | null): string {
  if (velocity === null || !Number.isFinite(velocity)) return '—';
  return `${Math.round(velocity)} m/min`;
}

/**
 * Valida la dirección del viento contra la lista cerrada (la validación
 * de la API y del sync usan esta misma función — sin duplicar listas).
 */
export function isValidWindDirection(value: unknown): value is WindDirection {
  return typeof value === 'string' && (WIND_DIRECTIONS as readonly string[]).includes(value);
}

/**
 * Agrega una lista de velocidades al estilo del ranking: promedio
 * (media aritmética, redondeada) y mejor marca (máxima). Devuelve
 * null cuando no hay ninguna computable — el ranking muestra «sin
 * velocidad suficiente» en vez de fingir un 0.
 */
export function aggregateVelocity(velocities: Array<number | null>): {
  avg: number | null;
  best: number | null;
  count: number;
} {
  const valid = velocities.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) return { avg: null, best: null, count: 0 };
  const sum = valid.reduce((acc, v) => acc + v, 0);
  return { avg: Math.round(sum / valid.length), best: Math.max(...valid), count: valid.length };
}
