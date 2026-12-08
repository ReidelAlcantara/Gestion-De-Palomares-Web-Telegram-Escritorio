// ============================================
// TESTS: VADEMECUM AMPLIADO (V5 Fase C, P2-5 + P2-2, plan V5 §6.2)
// ============================================
// Contrato de la semilla versionada:
//   · versión bump (2) — el catálogo AMPLIÓ las 9 fichas v4;
//   · cada enfermedad con prevención y guía por temporada (P2-5);
//   · cada medicamento con retirada >= 0 y vía de administración;
//   · match tolerante por nombre corto/alias (Baytril → Enrofloxacino);
//   · los días de retirada de antimicrobianos = 10 (Zwijnenberg 1992).
// ============================================
import { describe, it, expect } from 'vitest';
import {
  DISEASES_LIBRARY,
  MEDICATIONS_LIBRARY,
  VADEMECUM_VERSION,
  findMedicationFicha,
  findDiseaseFicha,
  withdrawalDaysFor,
} from '@/lib/vademecum';

describe('Vademécum ampliado (P2-5)', () => {
  it('la versión del catálogo es la de la Fase C (2)', () => {
    // Un bump explícito: el contrato viaja con catalogVersion.
    expect(VADEMECUM_VERSION).toBe(2);
  });

  it('AMPLÍA las 9 enfermedades v4 (biblioteca de 14 fichas)', () => {
    // El plan V5 §6.2 P2-5 exige ampliar las 9 pre-cargadas.
    expect(DISEASES_LIBRARY.length).toBeGreaterThanOrEqual(14);
    // Las 9 originales siguen presentes (compatibilidad v4)
    const names = DISEASES_LIBRARY.map((d) => d.name);
    [
      'Tricomoniasis (Moquillo)',
      'Coccidiosis',
      'Infecciones Respiratorias (Ornitosis/Micoplasmosis)',
      'Parasitosis Interna (Lombrices)',
      'Salmonelosis (Paratifosis)',
      'Adenovirosis (Enfermedad del Pichón)',
      'Paramixovirosis (Newcastle)',
      'Viruela Aviar (Viruela)',
      'Infecciones Fúngicas (Candidiasis)',
    ].forEach((name) => expect(names).toContain(name));
  });

  it('cada ficha de enfermedad trae prevención y guía por temporada', () => {
    for (const ficha of DISEASES_LIBRARY) {
      expect(ficha.prevention.trim().length).toBeGreaterThan(10);
      expect(ficha.season.trim().length).toBeGreaterThan(3);
      // Contrato v4 intacto: causa/síntomas/tratamiento siguen presentes
      expect(ficha.cause.trim()).not.toBe('');
      expect(ficha.symptoms.trim()).not.toBe('');
      expect(ficha.treatment.trim()).not.toBe('');
    }
  });

  it('el catálogo de medicamentos v4 sigue completo (14 fichas)', () => {
    expect(MEDICATIONS_LIBRARY.length).toBeGreaterThanOrEqual(14);
    const names = MEDICATIONS_LIBRARY.map((m) => m.name);
    ['Metronidazol (Flagyl)', 'Toltrazuril', 'Enrofloxacino (Baytril)', 'Doxiciclina'].forEach(
      (name) => expect(names).toContain(name),
    );
  });
});

describe('Fichas de medicamento con retirada (P2-2)', () => {
  it('cada medicamento tiene retirada >= 0 y vía de administración', () => {
    for (const ficha of MEDICATIONS_LIBRARY) {
      expect(Number.isInteger(ficha.withdrawalDays)).toBe(true);
      expect(ficha.withdrawalDays).toBeGreaterThanOrEqual(0);
      expect(ficha.route.trim().length).toBeGreaterThan(3);
    }
  });

  it('antimicrobianos a 10 días (recomendación de referencia para palomas)', () => {
    // Zwijnenberg 1992 (PubMed 1487835): ~10 días para la mayoría de
    // antimicrobianos en palomas de carrera — el default del vademécum.
    for (const name of ['Enrofloxacino (Baytril)', 'Doxiciclina', 'Tilmicosina', 'Sulfonamidas']) {
      const ficha = findMedicationFicha(name);
      expect(ficha?.withdrawalDays).toBe(10);
    }
  });

  it('soporte sin retirada: electrolitos y probióticos a 0 días', () => {
    expect(findMedicationFicha('Electrolitos')?.withdrawalDays).toBe(0);
    expect(findMedicationFicha('Probióticos')?.withdrawalDays).toBe(0);
  });

  it('match tolerante: nombre corto y alias comercial', () => {
    // Minúsculas y nombre corto (antes del paréntesis) resuelven
    expect(findMedicationFicha('enrofloxacino')?.name).toBe('Enrofloxacino (Baytril)');
    // El alias del paréntesis («Baytril») también encuentra la ficha
    expect(findMedicationFicha('Baytril')?.name).toBe('Enrofloxacino (Baytril)');
  });

  it('medicamento fuera de catálogo → null y retirada 0', () => {
    expect(findMedicationFicha('Producto mágico X')).toBeNull();
    expect(withdrawalDaysFor('Producto mágico X')).toBe(0);
    // Entradas vacías no rompen el match
    expect(findMedicationFicha('')).toBeNull();
    expect(findMedicationFicha('   ')).toBeNull();
  });

  it('withdrawalDaysFor resuelve por nombre exacto', () => {
    expect(withdrawalDaysFor('Metronidazol (Flagyl)')).toBe(5);
    expect(withdrawalDaysFor('Ivermectina')).toBe(7);
  });
});

describe('Ficha de enfermedad por nombre (UI de prevención)', () => {
  it('resuelve por nombre exacto y por nombre corto', () => {
    expect(findDiseaseFicha('Tricomoniasis (Moquillo)')?.name).toBe('Tricomoniasis (Moquillo)');
    // El nombre corto (antes del paréntesis) resuelve la ficha COMPLETA
    expect(findDiseaseFicha('Viruela Aviar')?.name).toBe('Viruela Aviar (Viruela)');
    expect(findDiseaseFicha('tricomoniasis')?.name).toBe('Tricomoniasis (Moquillo)');
  });

  it('enfermedad desconocida → null', () => {
    expect(findDiseaseFicha('Enfermedad inventada Z')).toBeNull();
  });
});
