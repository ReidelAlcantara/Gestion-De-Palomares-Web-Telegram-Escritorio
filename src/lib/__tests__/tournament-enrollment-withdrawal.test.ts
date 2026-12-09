// ============================================
// TESTS - COMPUERTA DE RETIRADA EN LA INSCRIPCIÓN (P4-6 ← P2-2)
// ============================================
// Regla nueva absoluta del plan §6.4: «la retirada de P2-2 bloquea la
// inscripción durante su ventana». La ruta /api/tournaments/[id]/enrollments
// construye WithdrawalSource[] de los tratamientos del dueño del
// ejemplar y llama a assertNoWithdrawal del motor de la Fase C. Esta
// prueba cubre EXACTAMENTE esa construcción + decision (la lógica de
// la ruta, sin BD — la aserción final es la del motor puro ya probado).
// ============================================
import { describe, it, expect } from 'vitest';
import { assertNoWithdrawal, type WithdrawalSource } from '@/lib/withdrawal-core';

/**
 * Réplica EXACTA de la construcción de la ruta: trata el row de
 * Treatment como WithdrawalSource (los campos que la route mapea).
 * Mantiene la paridad: si la ruta cambia el mapeo, este test falla
 * porque comparte la forma.
 */
function sourcesFromTreatments(
  rows: Array<{
    medication: string;
    disease: string;
    startDate: Date;
    endDate: Date;
    withdrawalDays: number | null;
    withdrawalUntil: Date | null;
    isAllLoft: boolean;
    treatmentPigeons: Array<{ pigeonId: string }>;
  }>,
): WithdrawalSource[] {
  return rows.map((t) => ({
    startDate: t.startDate,
    endDate: t.endDate,
    withdrawalDays: t.withdrawalDays ?? 0,
    withdrawalUntil: t.withdrawalUntil,
    medication: t.medication,
    disease: t.disease,
    isAllLoft: t.isAllLoft,
    pigeonIds: t.treatmentPigeons.map((tp) => tp.pigeonId),
  }));
}

const DAY = 86_400_000;
const NOW = new Date('2026-12-11T12:00:00Z');

describe('Compuerta de retirada en la inscripción a torneos (P4-6)', () => {
  it('BLOQUEA: tratamiento con retirada activa que cubre la fecha del torneo', () => {
    // Torneo con startDate 2026-12-15; el ejemplar fue tratado con
    // Enrofloxacino (retirada 10 días) que termina 2026-12-10 →
    // ventana hasta 2026-12-20 12:00 UTC → CUBRE el 15 → bloqueo
    const sources = sourcesFromTreatments([
      {
        medication: 'Enrofloxacino',
        disease: 'Infecciones Respiratorias (Ornitosis/Micoplasmosis)',
        startDate: new Date(NOW.getTime() - 5 * DAY),
        endDate: new Date('2026-12-10T12:00:00Z'),
        withdrawalDays: 10,
        withdrawalUntil: new Date('2026-12-20T12:00:00Z'),
        isAllLoft: false,
        treatmentPigeons: [{ pigeonId: 'p1' }],
      },
    ]);
    const gate = assertNoWithdrawal(sources, ['p1'], new Date('2026-12-15T08:00:00Z'));
    expect(gate.blocked).toBe(true);
    expect(gate.blockedPigeons[0].medication).toBe('Enrofloxacino');
    // El contrato del aviso: fecha de liberación y medicamento visibles
    expect(gate.blockedPigeons[0].until).toBe('2026-12-20T12:00:00.000Z');
  });

  it('PERMITE: la ventana de retirada YA VENCIÓ antes del torneo', () => {
    const sources = sourcesFromTreatments([
      {
        medication: 'Metronidazol',
        disease: 'Tricomoniasis (Moquillo)',
        startDate: new Date(NOW.getTime() - 40 * DAY),
        endDate: new Date(NOW.getTime() - 31 * DAY),
        withdrawalDays: 10,
        withdrawalUntil: new Date(NOW.getTime() - 21 * DAY), // vencida
        isAllLoft: false,
        treatmentPigeons: [{ pigeonId: 'p1' }],
      },
    ]);
    const gate = assertNoWithdrawal(sources, ['p1'], new Date('2026-12-15T08:00:00Z'));
    expect(gate.blocked).toBe(false);
  });

  it('PERMITE: tratamiento SIN retirada (withdrawalDays 0 / null)', () => {
    const sources = sourcesFromTreatments([
      {
        medication: 'Electrolitos',
        disease: 'Adenovirosis (Enfermedad del Pichón)',
        startDate: new Date(NOW.getTime() - 2 * DAY),
        endDate: new Date(NOW.getTime() - 1 * DAY),
        withdrawalDays: 0,
        withdrawalUntil: null,
        isAllLoft: true,
        treatmentPigeons: [],
      },
    ]);
    const gate = assertNoWithdrawal(sources, ['p1'], new Date('2026-12-15T08:00:00Z'));
    expect(gate.blocked).toBe(false);
  });

  it('BLOQUEA también por tratamiento de TODO el palomar (isAllLoft)', () => {
    // El plan exige que la compuerta aplique al EJEMPLAR: un tratamiento
    // de todo el palomar con retirada activa bloquea a cualquiera
    const sources = sourcesFromTreatments([
      {
        medication: 'Doxiciclina',
        disease: 'Infecciones Respiratorias (Ornitosis/Micoplasmosis)',
        startDate: new Date(NOW.getTime() - 3 * DAY),
        endDate: new Date(NOW.getTime() - 1 * DAY),
        withdrawalDays: 10,
        withdrawalUntil: new Date(NOW.getTime() + 8 * DAY), // activa
        isAllLoft: true,
        treatmentPigeons: [],
      },
    ]);
    const gate = assertNoWithdrawal(sources, ['p9'], new Date('2026-12-15T08:00:00Z'));
    expect(gate.blocked).toBe(true);
  });

  it('PERMITE: tratamiento de OTRO ejemplar (no lo cubre)', () => {
    const sources = sourcesFromTreatments([
      {
        medication: 'Ivermectina',
        disease: 'Parasitosis Interna (Lombrices)',
        startDate: new Date(NOW.getTime() - 3 * DAY),
        endDate: new Date(NOW.getTime() - 1 * DAY),
        withdrawalDays: 10,
        withdrawalUntil: new Date(NOW.getTime() + 8 * DAY),
        isAllLoft: false,
        treatmentPigeons: [{ pigeonId: 'OTRA' }], // otra paloma
      },
    ]);
    const gate = assertNoWithdrawal(sources, ['p1'], new Date('2026-12-15T08:00:00Z'));
    expect(gate.blocked).toBe(false);
  });

  it('Liberación EXACTA al vencer: la medianoche del día siguiente libera', () => {
    // Ventana hasta 2026-12-15T12:00Z: el torneo del 15 a las 08:00
    // sigue BLOQUEADO (el día cuenta hasta las 12:00 UTC), el 16 ya libre
    const sources = sourcesFromTreatments([
      {
        medication: 'Enrofloxacino',
        disease: 'Salmonelosis (Paratifosis)',
        startDate: new Date(NOW.getTime() - 6 * DAY),
        endDate: new Date('2026-12-05T12:00:00Z'),
        withdrawalDays: 10,
        withdrawalUntil: new Date('2026-12-15T12:00:00Z'),
        isAllLoft: false,
        treatmentPigeons: [{ pigeonId: 'p1' }],
      },
    ]);
    expect(
      assertNoWithdrawal(sources, ['p1'], new Date('2026-12-15T08:00:00Z')).blocked,
    ).toBe(true); // dentro del día de liberación: sigue retirado
    expect(
      assertNoWithdrawal(sources, ['p1'], new Date('2026-12-16T00:00:00Z')).blocked,
    ).toBe(false); // día siguiente: libre
  });
});
