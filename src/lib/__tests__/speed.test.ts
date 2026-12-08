// ============================================
// TESTS: src/lib/speed.ts — Motor de velocidad (V5 Fase D, P3-4)
// ============================================
// El núcleo puro que comparten servidor (ranking/estadísticas) y
// cliente (jornada offline en el espejo). Casos textbook de la
// convención colombófila (m/min) + honesty de null.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  parseHHmm,
  flightMinutes,
  computeVelocityMPerMin,
  formatVelocity,
  aggregateVelocity,
  isValidWindDirection,
  WIND_DIRECTIONS,
} from '../speed';

describe('parseHHmm', () => {
  it('parsea HH:mm correcto a minutos desde medianoche', () => {
    expect(parseHHmm('00:00')).toBe(0);
    expect(parseHHmm('07:30')).toBe(450);
    expect(parseHHmm('23:59')).toBe(1439);
    expect(parseHHmm(' 9:05 ')).toBe(545); // trim tolerante, h de 1 dígito
  });
  it('rechaza malformados y fuera de rango → null', () => {
    expect(parseHHmm('25:00')).toBeNull();
    expect(parseHHmm('12:60')).toBeNull();
    expect(parseHHmm('7am')).toBeNull();
    expect(parseHHmm('')).toBeNull();
    expect(parseHHmm(null)).toBeNull();
    expect(parseHHmm(730)).toBeNull();
    expect(parseHHmm('12:3')).toBeNull(); // minuto de 2 dígitos exigido
  });
});

describe('flightMinutes (suelta → captura, mismo día)', () => {
  it('minutos directos', () => {
    expect(flightMinutes('08:00', '09:00')).toBe(60);
    expect(flightMinutes('07:30', '08:15')).toBe(45);
  });
  it('cruce de medianoche legítimo (≤12 h de vuelo) suma 24 h', () => {
    // Suelta 20:00, captura 01:00 del día siguiente → 5 h de vuelo
    expect(flightMinutes('20:00', '01:00')).toBe(300);
    // Suelta 23:00, captura 01:00 → 2 h de vuelo (cruce corto y legítimo)
    expect(flightMinutes('23:00', '01:00')).toBe(120);
  });
  it('cruce de medianoche de >12 h de vuelo → null (dato inconsistente)', () => {
    // Suelta 22:00, captura 14:00 del día siguiente → 16 h de vuelo:
    // más allá del tope defensivo — mejor sin velocidad que mentir
    expect(flightMinutes('22:00', '14:00')).toBeNull();
  });
  it('sin horas → null', () => {
    expect(flightMinutes(null, '09:00')).toBeNull();
    expect(flightMinutes('08:00', null)).toBeNull();
    expect(flightMinutes('08:00', 'mal')).toBeNull();
  });
});

describe('computeVelocityMPerMin', () => {
  it('velocidad textbook: 12 km en 60 min → 200 m/min', () => {
    expect(computeVelocityMPerMin(12, '08:00', '09:00')).toBe(200);
  });
  it('30 km en 90 min → 333 m/min (redondeo entero)', () => {
    expect(computeVelocityMPerMin(30, '07:00', '08:30')).toBe(333);
  });
  it('6.25 km en 25 min → 250 m/min (decimales de distancia)', () => {
    expect(computeVelocityMPerMin(6.25, '10:00', '10:25')).toBe(250);
  });
  it('sin distancia/hora/captura → null (honesto, no 0)', () => {
    expect(computeVelocityMPerMin(null, '08:00', '09:00')).toBeNull();
    expect(computeVelocityMPerMin(12, null, '09:00')).toBeNull();
    expect(computeVelocityMPerMin(12, '08:00', null)).toBeNull();
    expect(computeVelocityMPerMin(0, '08:00', '09:00')).toBeNull();
    expect(computeVelocityMPerMin(-5, '08:00', '09:00')).toBeNull();
  });
  it('distancia como texto numérico (filas del espejo) se acepta', () => {
    expect(computeVelocityMPerMin('12', '08:00', '09:00')).toBe(200);
  });
});

describe('aggregateVelocity (ranking por seductor)', () => {
  it('promedio y mejor marca de la lista', () => {
    const { avg, best, count } = aggregateVelocity([200, 400, null, 100]);
    expect(avg).toBe(233); // (200+400+100)/3 redondeado
    expect(best).toBe(400);
    expect(count).toBe(3);
  });
  it('sin ninguna computable → null/null/0 (sin fingir 0)', () => {
    const { avg, best, count } = aggregateVelocity([null, null]);
    expect(avg).toBeNull();
    expect(best).toBeNull();
    expect(count).toBe(0);
  });
});

describe('formatVelocity', () => {
  it('formatea m/min y el null como guion', () => {
    expect(formatVelocity(200)).toBe('200 m/min');
    expect(formatVelocity(null)).toBe('—');
  });
});

describe('isValidWindDirection (lista cerrada compartida)', () => {
  it('acepta las 8 direcciones cardinales', () => {
    for (const d of WIND_DIRECTIONS) {
      expect(isValidWindDirection(d)).toBe(true);
    }
    expect(WIND_DIRECTIONS).toHaveLength(8);
  });
  it('rechaza cualquier otra cosa', () => {
    expect(isValidWindDirection('NNE')).toBe(false);
    expect(isValidWindDirection('n')).toBe(false);
    expect(isValidWindDirection('')).toBe(false);
    expect(isValidWindDirection(null)).toBe(false);
    expect(isValidWindDirection(8)).toBe(false);
  });
});
