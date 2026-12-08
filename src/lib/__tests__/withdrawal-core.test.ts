// ============================================
// TESTS: MOTOR DE RETIRADA (V5 Fase C, P2-2, plan V5 §6.2)
// ============================================
// Criterio de salida de la Fase C: «Retirada bloquea inscripción
// (pruebas)» — aquí se ejercita la COMPUERTA (assertNoWithdrawal) y el
// núcleo de ventanas: cálculo, fusión, liberación al vencer y bloqueo
// de ejemplar tratado para la fecha del torneo.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  computeWithdrawalUntil,
  isWithdrawalActive,
  mergeWithdrawal,
  emptyWithdrawalStatus,
  assertNoWithdrawal,
  resolveWithdrawalFor,
  MAX_WITHDRAWAL_DAYS,
  type WithdrawalSource,
} from '@/lib/withdrawal-core';

// Fechas fijas (determinismo total del cálculo)
const DAY = 86_400_000;
const endDate = new Date('2026-12-10T00:00:00Z');
const at = new Date('2026-12-12T00:00:00Z'); // 2 días tras el fin

function source(partial: Partial<WithdrawalSource>): WithdrawalSource {
  return {
    medication: 'Enrofloxacino (Baytril)',
    disease: 'Salmonelosis (Paratifosis)',
    startDate: new Date('2026-12-01T00:00:00Z'),
    endDate,
    withdrawalDays: 10,
    withdrawalUntil: computeWithdrawalUntil(endDate, 10)!,
    isAllLoft: false,
    pigeonIds: ['p-1'],
    ...partial,
  };
}

describe('Cálculo de la ventana (endDate + días)', () => {
  it('0 días → null (sin retirada, la mayoría de tratamientos v4)', () => {
    expect(computeWithdrawalUntil(endDate, 0)).toBeNull();
    expect(computeWithdrawalUntil(endDate, -3)).toBeNull();
  });

  it('N días → endDate + N, a mediodía UTC (todo el día cuenta)', () => {
    const until = computeWithdrawalUntil(endDate, 10);
    expect(until).not.toBeNull();
    expect(until!.getTime()).toBe(endDate.getTime() + 10 * DAY + 12 * 3_600_000);
    expect(until!.getUTCHours()).toBe(12);
  });

  it('la ventana está activa ANTES de vencer y libera AL vencer', () => {
    const until = computeWithdrawalUntil(endDate, 10)!;
    expect(isWithdrawalActive(until, new Date(until.getTime() - 1))).toBe(true);
    // Criterio del plan: «marca la ventana y la LIBERA al vencer»
    expect(isWithdrawalActive(until, until)).toBe(false);
    expect(isWithdrawalActive(until, new Date(until.getTime() + 1))).toBe(false);
    expect(isWithdrawalActive(null, at)).toBe(false);
  });
});

describe('Fusión de ventanas por ejemplar (mergeWithdrawal)', () => {
  it('sin fuentes → estado vacío', () => {
    expect(mergeWithdrawal([], at)).toEqual(emptyWithdrawalStatus());
  });

  it('manda la ventana MÁS LEJANA con su medicamento', () => {
    const s1 = source({ withdrawalDays: 5, withdrawalUntil: computeWithdrawalUntil(endDate, 5)! });
    const s2 = source({ medication: 'Doxiciclina', withdrawalDays: 10 });
    const status = mergeWithdrawal([s1, s2], at);
    expect(status.inWithdrawal).toBe(true);
    expect(status.medication).toBe('Doxiciclina');
    expect(status.daysRemaining).toBeGreaterThan(0);
    // La ventana que manda es la de 10 días (la más lejana)
    expect(status.until?.getTime()).toBe(s2.withdrawalUntil!.getTime());
  });

  it('ventanas VENCIDAS no cuentan (ejemplar liberado)', () => {
    const expired = source({
      withdrawalDays: 1,
      withdrawalUntil: computeWithdrawalUntil(endDate, 1)!, // venció el 11
    });
    const status = mergeWithdrawal([expired], at); // hoy 12
    expect(status.inWithdrawal).toBe(false);
    expect(status.until).toBeNull();
  });

  it('días restantes: un día empezado cuenta entero (ceil)', () => {
    const s = source({ withdrawalDays: 10 });
    // 1.5 días tras el fin (mediodía del día siguiente): quedan 9 días
    // EXACTOS de ventana (until = fin + 10d a las 12:00 UTC).
    const justAfterEnd = new Date(endDate.getTime() + DAY + 12 * 3_600_000);
    const status = mergeWithdrawal([s], justAfterEnd);
    expect(status.inWithdrawal).toBe(true);
    expect(status.daysRemaining).toBe(9);
    // A 9 días y una hora del vencimiento: el ceil redondea a 10 (día
    // empezado cuenta entero — la federación cuenta días, no horas)
    const almostTen = new Date(s.withdrawalUntil!.getTime() - 9 * DAY - 3_600_000);
    expect(mergeWithdrawal([s], almostTen).daysRemaining).toBe(10);
  });
});

describe('COMPUERTA de inscripción (assertNoWithdrawal) — criterio Fase C', () => {
  const raceDate = new Date('2026-12-15T00:00:00Z'); // torneo el día 15

  it('BLOQUEA al ejemplar tratado dentro de su ventana', () => {
    // Retirada 10 días desde fin 10-dic → vence 20-dic: el torneo del 15
    // queda DENTRO de la ventana → inscripción bloqueada.
    const gate = assertNoWithdrawal([source({ pigeonIds: ['p-1'] })], ['p-1'], raceDate);
    expect(gate.blocked).toBe(true);
    expect(gate.blockedPigeons).toHaveLength(1);
    expect(gate.blockedPigeons[0]).toMatchObject({
      pigeonId: 'p-1',
      medication: 'Enrofloxacino (Baytril)',
      disease: 'Salmonelosis (Paratifosis)',
    });
    // La explicación del bloqueo lleva la fecha ISO de la ventana
    expect(gate.blockedPigeons[0].until).toBe(source({}).withdrawalUntil!.toISOString());
  });

  it('LIBERA al ejemplar tras vencer la ventana (torneo después)', () => {
    const lateRace = new Date('2026-12-25T00:00:00Z'); // tras vencer el 20
    const gate = assertNoWithdrawal([source({ pigeonIds: ['p-1'] })], ['p-1'], lateRace);
    expect(gate.blocked).toBe(false);
    expect(gate.blockedPigeons).toHaveLength(0);
  });

  it('un tratamiento de TODO EL PALOMAR bloquea a cualquier ejemplar', () => {
    const gate = assertNoWithdrawal([source({ isAllLoft: true, pigeonIds: undefined })], ['p-9'], raceDate);
    expect(gate.blocked).toBe(true);
    expect(gate.blockedPigeons[0].pigeonId).toBe('p-9');
  });

  it('ejemplar SIN tratamiento (o de otro grupo) no se bloquea', () => {
    const gate = assertNoWithdrawal([source({ pigeonIds: ['p-1'] })], ['p-2'], raceDate);
    expect(gate.blocked).toBe(false);
  });

  it('tratamiento con retirada 0 NUNCA bloquea (registro v4)', () => {
    const noWithdrawal = source({ withdrawalDays: 0, withdrawalUntil: null });
    const gate = assertNoWithdrawal([noWithdrawal], ['p-1'], raceDate);
    expect(gate.blocked).toBe(false);
  });

  it('tratamiento PROGRAMADO (futuro) también cierra la puerta ese día', () => {
    // Tratamiento aún sin empezar pero cuyo tratamiento+retirada cubre
    // la fecha del torneo: la inscripción queda bloqueada igual.
    const scheduled = source({
      startDate: new Date('2026-12-13T00:00:00Z'),
      endDate: new Date('2026-12-17T00:00:00Z'),
      withdrawalDays: 10,
      withdrawalUntil: computeWithdrawalUntil(new Date('2026-12-17T00:00:00Z'), 10)!,
    });
    const gate = assertNoWithdrawal([scheduled], ['p-1'], raceDate);
    expect(gate.blocked).toBe(true);
  });

  it('múltiples ejemplares: informa UN bloqueo por cabeza con su causa', () => {
    const gate = assertNoWithdrawal(
      [source({ pigeonIds: ['p-1', 'p-2'] })],
      ['p-1', 'p-2', 'p-3'],
      raceDate,
    );
    expect(gate.blocked).toBe(true);
    expect(gate.blockedPigeons.map((b) => b.pigeonId).sort()).toEqual(['p-1', 'p-2']);
  });
});

describe('Resolución al crear tratamiento (resolveWithdrawalFor)', () => {
  it('input explícito manda (su federación) — saneado al rango', () => {
    const r = resolveWithdrawalFor('Metronidazol (Flagyl)', endDate, 7);
    expect(r.withdrawalDays).toBe(7);
    expect(r.withdrawalUntil?.getTime()).toBe(computeWithdrawalUntil(endDate, 7)!.getTime());
    // Tope defensivo: 500 → 90; negativo → 0
    expect(resolveWithdrawalFor('X', endDate, 500).withdrawalDays).toBe(MAX_WITHDRAWAL_DAYS);
    expect(resolveWithdrawalFor('X', endDate, -5).withdrawalDays).toBe(0);
  });

  it('sin input → default del vademécum (match tolerante incluido)', () => {
    const r = resolveWithdrawalFor('Baytril', endDate, undefined);
    expect(r.withdrawalDays).toBe(10); // alias → Enrofloxacino
  });

  it('medicamento fuera de catálogo sin input → 0 (sin retirada)', () => {
    const r = resolveWithdrawalFor('Tónico artesanal', endDate, undefined);
    expect(r.withdrawalDays).toBe(0);
    expect(r.withdrawalUntil).toBeNull();
  });

  it('input tipo string del formulario se parsea; basura → vademécum', () => {
    expect(resolveWithdrawalFor('Ivermectina', endDate, '7').withdrawalDays).toBe(7);
    expect(resolveWithdrawalFor('Ivermectina', endDate, 'abc').withdrawalDays).toBe(7); // default
    expect(resolveWithdrawalFor('X', endDate, '').withdrawalDays).toBe(0); // '' → vademécum → 0
  });
});
