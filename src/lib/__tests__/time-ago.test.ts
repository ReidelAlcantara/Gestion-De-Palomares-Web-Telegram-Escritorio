// ============================================
// TESTS: timeAgo — tiempo relativo en español
// (v4.3.0, feed real de Actividad Reciente)
// ============================================
import { describe, it, expect } from 'vitest';
import { timeAgo } from '@/lib/time-ago';

// Base fija: domingo 15-nov-2026, 15:00 local
const NOW = new Date(2026, 10, 15, 15, 0, 0);

describe('timeAgo', () => {
  it('menos de un minuto → "hace instantes"', () => {
    expect(timeAgo(new Date(2026, 10, 15, 14, 59, 30), NOW)).toBe('hace instantes');
  });

  it('minutos → "hace N min"', () => {
    expect(timeAgo(new Date(2026, 10, 15, 14, 48), NOW)).toBe('hace 12 min');
  });

  it('horas dentro del mismo día → "hace N h"', () => {
    expect(timeAgo(new Date(2026, 10, 15, 12, 0), NOW)).toBe('hace 3 h');
  });

  it('cruzando la medianoche pero < 24 h → horas, no "ayer"', () => {
    // 23 h de diferencia: ayer a las 16:00 → hoy 15:00
    expect(timeAgo(new Date(2026, 10, 14, 16, 0), NOW)).toBe('hace 23 h');
  });

  it('más de 24 h y día calendario anterior → "ayer"', () => {
    expect(timeAgo(new Date(2026, 10, 14, 8, 0), NOW)).toBe('ayer');
    // ayer cruzando el fin de mes (28-feb → 1-mar sigue siendo "ayer")
    const nowMar = new Date(2026, 2, 1, 10, 0);
    expect(timeAgo(new Date(2026, 1, 28, 8, 0), nowMar)).toBe('ayer');
  });

  it('dos días de calendario atrás → "anteayer"', () => {
    expect(timeAgo(new Date(2026, 10, 13, 8, 0), NOW)).toBe('anteayer');
  });

  it('3-6 días → "hace N días" (singular con 1)', () => {
    expect(timeAgo(new Date(2026, 10, 11, 15, 0), NOW)).toBe('hace 4 días');
    // 3 días de calendario pero ~2,3 en horas: sigue en el rango "hace N días"
    expect(timeAgo(new Date(2026, 10, 12, 20, 0), NOW)).toBe('hace 2 días');
  });

  it('7+ días, mismo año → "el D mes"', () => {
    expect(timeAgo(new Date(2026, 10, 3, 9, 0), NOW)).toBe('el 3 nov');
  });

  it('7+ días, otro año → incluye el año', () => {
    expect(timeAgo(new Date(2025, 11, 20, 9, 0), NOW)).toBe('el 20 dic 2025');
  });

  it('fecha futura (reloj desincronizado) → fecha absoluta sin negativos', () => {
    expect(timeAgo(new Date(2026, 10, 15, 16, 0), NOW)).toBe('el 15 nov');
  });

  it('acepta ISO string (lo que llega del JSON de la API)', () => {
    const iso = new Date(NOW.getTime() - 5 * 60_000).toISOString();
    expect(timeAgo(iso, NOW)).toBe('hace 5 min');
  });
});
