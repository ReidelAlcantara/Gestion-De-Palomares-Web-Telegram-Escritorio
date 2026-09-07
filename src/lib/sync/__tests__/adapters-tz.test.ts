// ============================================
// TESTS v4.2.0 — Calendario de tratamientos en UTC (auditoría A-1)
// ============================================
// La divergencia de zona horaria solo se manifiesta con TZ ≠ UTC:
// este archivo FIJA America/Havana (UTC-4, el público objetivo) antes
// de importar el módulo, de modo que la regresión sea detectable en
// cualquier CI. Con el código viejo (límites del mes en TZ local):
//   - T1 (1→5 sep UTC) perdía el día 5
//   - T2 (solo día 1) desaparecía del calendario
// ============================================
process.env.TZ = 'America/Havana';

import { describe, it, expect } from 'vitest';
import { buildTreatmentCalendar } from '../adapters';
import type { SyncRow } from '../types';

function treatment(overrides: Partial<SyncRow>): SyncRow {
  return {
    id: 't1',
    disease: 'Tricomoniasis',
    medication: 'Metronidazol',
    dosage: '1ml',
    frequency: 'diaria',
    startDate: '2026-09-01T00:00:00.000Z',
    endDate: '2026-09-05T00:00:00.000Z',
    duration: 5,
    isAllLoft: false,
    updatedAt: '2026-09-01T00:00:00.000Z',
    ...overrides,
  } as SyncRow;
}

describe('buildTreatmentCalendar en TZ America/Havana (paridad con server UTC)', () => {
  it('T1: tratamiento 1→5 sep (medianoche UTC) muestra los días 1..5', () => {
    const cal = buildTreatmentCalendar(
      [treatment({ startDate: '2026-09-01T00:00:00.000Z', endDate: '2026-09-05T00:00:00.000Z' })],
      '2026-09'
    );
    expect(cal.treatments).toHaveLength(1);
    expect(cal.treatments[0].daysInMonth).toEqual([1, 2, 3, 4, 5]);
  });

  it('T2: tratamiento de UN día (1 sep UTC) es visible — no desaparece', () => {
    const cal = buildTreatmentCalendar(
      [treatment({ startDate: '2026-09-01T00:00:00.000Z', endDate: '2026-09-01T23:59:59.000Z' })],
      '2026-09'
    );
    expect(cal.treatments).toHaveLength(1);
    expect(cal.treatments[0].daysInMonth).toEqual([1]);
  });

  it('T3: fin de mes (25→30 sep UTC) no gana el día 24 ni pierde el 30', () => {
    const cal = buildTreatmentCalendar(
      [treatment({ startDate: '2026-09-25T00:00:00.000Z', endDate: '2026-09-30T00:00:00.000Z' })],
      '2026-09'
    );
    expect(cal.treatments[0].daysInMonth).toEqual([25, 26, 27, 28, 29, 30]);
  });

  it('totalDaysInMonth y solapamiento son consistentes con el server', () => {
    const cal = buildTreatmentCalendar(
      [treatment({ startDate: '2026-08-20T00:00:00.000Z', endDate: '2026-10-02T00:00:00.000Z' })],
      '2026-09'
    );
    expect(cal.totalDaysInMonth).toBe(30);
    // Tratamiento que envuelve el mes entero → todos los días
    expect(cal.treatments[0].daysInMonth).toHaveLength(30);
  });
});
