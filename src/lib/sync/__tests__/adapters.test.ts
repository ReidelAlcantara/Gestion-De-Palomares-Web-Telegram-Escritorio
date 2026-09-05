// ============================================
// TESTS DE ADAPTADORES DEL ESPEJO LOCAL - v3.9.0
// ============================================
// Cubre las conversiones fila cruda (SyncRow) → datos de pantalla para
// Tratamientos / Reproducción / CompraVenta offline:
//   - métricas de tratamiento (progreso/isActive/duración por fecha)
//   - resolución de pacientes (pigeonIds offline vs pigeons cacheados)
//   - crías vía birthBreedingId + edad calculada
//   - coerción de value Decimal (string) y referencias anidadas
//   - resumen financiero local
// ============================================
import { describe, it, expect, vi, beforeAll } from 'vitest';
import type { SyncRow } from '../types';
import {
  treatmentMetrics,
  toTreatmentData,
  toBreedingData,
  breedingChicks,
  toTransactionData,
  transactionsSummary,
  pigeonsByIdMap,
} from '../adapters';

// calculateAge usa new Date() internamente: congelar el reloj para pruebas
// deterministas (fecha actual fija: 2026-09-06)
beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-06T12:00:00.000Z'));
});

const PIGEON_MALE: SyncRow = {
  id: 'p-male',
  updatedAt: '2026-09-01T00:00:00.000Z',
  name: 'Seductor Alfa',
  color: 'Azul',
  sex: 'MALE',
  role: 'SEDUCTOR',
  status: 'ACTIVE',
  photo: null,
};

const PIGEON_FEMALE: SyncRow = {
  id: 'p-female',
  updatedAt: '2026-09-01T00:00:00.000Z',
  name: 'Hembra Beta',
  color: 'Roja',
  sex: 'FEMALE',
  role: 'REPRODUCTOR',
  status: 'ACTIVE',
  photo: 'https://example.com/f.jpg',
};

const PIGEON_CHICK: SyncRow = {
  id: 'p-chick',
  updatedAt: '2026-08-30T00:00:00.000Z',
  name: 'Pichón 01',
  color: 'Sin definir',
  sex: 'UNDEFINED',
  role: 'CHICK',
  status: 'ACTIVE',
  birthDate: '2026-08-30T00:00:00.000Z',
  birthBreedingId: 'b-1',
};

describe('treatmentMetrics', () => {
  it('calcular progreso, isActive y duración según hoy', () => {
    // Tratamiento 2026-09-01 → 2026-09-11 (10 días), hoy 2026-09-06 12:00
    // elapsedDays = ceil(5.5) = 6 → progreso 60% (misma fórmula que el API)
    const m = treatmentMetrics('2026-09-01T00:00:00.000Z', '2026-09-11T00:00:00.000Z');
    expect(m.durationDays).toBe(10);
    expect(m.isActive).toBe(true);
    expect(m.progress).toBe(60);
  });

  it('tratamiento vencido: isActive false y progreso acotado a 100', () => {
    const m = treatmentMetrics('2026-01-01T00:00:00.000Z', '2026-01-05T00:00:00.000Z');
    expect(m.isActive).toBe(false);
    expect(m.progress).toBe(100);
  });
});

describe('toTreatmentData', () => {
  it('resolver pacientes desde pigeonIds cuando se creó offline', () => {
    const row: SyncRow = {
      id: 't-1',
      updatedAt: '2026-09-05T00:00:00.000Z',
      createdAt: '2026-09-05T00:00:00.000Z',
      disease: 'Tricomoniasis',
      medication: 'Ronidazol',
      dosage: '5ml/L',
      frequency: 'diario',
      startDate: '2026-09-05T00:00:00.000Z',
      endDate: '2026-09-15T00:00:00.000Z',
      isAllLoft: false,
      pigeonIds: ['p-male', 'p-female'],
    };
    const byId = pigeonsByIdMap([PIGEON_MALE, PIGEON_FEMALE]);
    const data = toTreatmentData(row, byId);

    expect(data.id).toBe('t-1');
    expect(data.pigeonCount).toBe(2);
    expect(data.pigeons.map((p) => p.id)).toEqual(['p-male', 'p-female']);
    expect(data.pigeons[0].name).toBe('Seductor Alfa');
    expect(data.isActive).toBe(true);
  });

  it('usar el array pigeons cacheado del GET online cuando existe', () => {
    const row: SyncRow = {
      id: 't-2',
      updatedAt: '2026-09-05T00:00:00.000Z',
      disease: 'Coccidiosis',
      medication: 'Amprolium',
      dosage: '1g/L',
      frequency: 'diario',
      startDate: '2026-09-05T00:00:00.000Z',
      endDate: '2026-09-15T00:00:00.000Z',
      isAllLoft: false,
      pigeonCount: 1,
      pigeons: [{ id: 'p-male', name: 'Seductor Alfa', color: 'Azul', sex: 'MALE', role: 'SEDUCTOR' }],
    };
    const data = toTreatmentData(row);
    expect(data.pigeonCount).toBe(1);
    expect(data.pigeons[0].id).toBe('p-male');
  });
});

describe('toBreedingData / breedingChicks', () => {
  it('resolver pareja por id y pichones por birthBreedingId con edad', () => {
    const row: SyncRow = {
      id: 'b-1',
      updatedAt: '2026-09-01T00:00:00.000Z',
      maleId: 'p-male',
      femaleId: 'p-female',
      secondEggDate: '2026-08-20T00:00:00.000Z',
      useFosters: false,
      state: 'CHICKS_BORN',
      notes: null,
    };
    const byId = pigeonsByIdMap([PIGEON_MALE, PIGEON_FEMALE, PIGEON_CHICK]);
    const data = toBreedingData(row, byId);

    expect(data.male.name).toBe('Seductor Alfa');
    expect(data.female.name).toBe('Hembra Beta');
    // eclosión esperada: segundo huevo + 17 días
    expect(data.expectedHatchDate).toBe(new Date('2026-09-06T00:00:00.000Z').toISOString());

    const chicks = breedingChicks([PIGEON_MALE, PIGEON_FEMALE, PIGEON_CHICK], 'b-1');
    expect(chicks).toHaveLength(1);
    expect(chicks[0].id).toBe('p-chick');
    // nacido 2026-08-30, hoy 2026-09-06 → 7 días → semanas
    expect(chicks[0].age?.unit).toBe('semanas');
    expect(chicks[0].age?.value).toBe(1);
  });

  it('preferir la referencia anidada cacheada del GET online', () => {
    const row: SyncRow = {
      id: 'b-2',
      updatedAt: '2026-09-01T00:00:00.000Z',
      maleId: 'p-male',
      femaleId: 'p-female',
      state: 'CROSS_REGISTERED',
      useFosters: false,
      male: { id: 'p-male', name: 'NombreCacheado', color: 'Azul', sex: 'MALE', role: 'SEDUCTOR' },
    };
    const data = toBreedingData(row, new Map());
    expect(data.male.name).toBe('NombreCacheado');
  });
});

describe('toTransactionData / transactionsSummary', () => {
  it('coercer value Decimal (string) y resolver la paloma por id', () => {
    const row: SyncRow = {
      id: 'tx-1',
      updatedAt: '2026-09-05T00:00:00.000Z',
      createdAt: '2026-09-05T00:00:00.000Z',
      type: 'SALE',
      itemType: 'PIGEON',
      value: '125.50',
      pigeonId: 'p-male',
      contact: '@comprador',
      observations: null,
    };
    const data = toTransactionData(row, pigeonsByIdMap([PIGEON_MALE]));
    expect(data.value).toBe(125.5);
    expect(data.pigeon?.name).toBe('Seductor Alfa');
    expect(data.pigeon?.status).toBe('ACTIVE');
  });

  it('resumen local: ingresos (SALE) − gastos (PURCHASE) con values string', () => {
    const summary = transactionsSummary([
      { type: 'SALE', value: '100' },
      { type: 'PURCHASE', value: '40.5' },
      { type: 'PURCHASE', value: 9.5 },
    ]);
    expect(summary.totalIncome).toBe(100);
    expect(summary.totalExpenses).toBe(50);
    expect(summary.netBalance).toBe(50);
  });
});
