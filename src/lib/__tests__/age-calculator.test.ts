// ============================================
// TESTS - age-calculator.ts
// Cubre:
// - calculateAge(): selección de unidad según días transcurridos
// - conditionRoleGender(): acondicionamiento de género por sexo
// - getRoleColor(): mapeo de rol a color CSS
// - getBajaTypeLabel(): traducción de tipo de baja
// - getSexLabel(): traducción de sexo con emoji
// ============================================
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  calculateAge,
  conditionRoleGender,
  getRoleColor,
  getBajaTypeLabel,
  getSexLabel,
} from '@/lib/age-calculator';

describe('calculateAge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2025-06-15T12:00:00Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('debe retornar "0 días" para fecha de nacimiento de hoy', () => {
    const today = new Date('2025-06-15T10:00:00Z');
    const result = calculateAge(today);
    expect(result.unit).toBe('días');
    expect(result.value).toBe(0);
    expect(result.label).toBe('0 días');
  });

  it('debe retornar "1 día" para fecha de ayer', () => {
    const yesterday = new Date('2025-06-14T10:00:00Z');
    const result = calculateAge(yesterday);
    expect(result.value).toBe(1);
    expect(result.label).toBe('1 día');
  });

  it('debe retornar "3 días" para 3 días atrás', () => {
    const threeDaysAgo = new Date('2025-06-12T10:00:00Z');
    const result = calculateAge(threeDaysAgo);
    expect(result.value).toBe(3);
    expect(result.label).toBe('3 días');
  });

  it('debe cambiar a "semanas" a los 7 días', () => {
    const sevenDaysAgo = new Date('2025-06-08T10:00:00Z');
    const result = calculateAge(sevenDaysAgo);
    expect(result.unit).toBe('semanas');
    expect(result.value).toBe(1);
    expect(result.label).toBe('1 semana');
  });

  it('debe retornar "2 semanas" para 14 días atrás', () => {
    const twoWeeksAgo = new Date('2025-06-01T10:00:00Z');
    const result = calculateAge(twoWeeksAgo);
    expect(result.unit).toBe('semanas');
    expect(result.value).toBe(2);
    expect(result.label).toBe('2 semanas');
  });

  it('debe cambiar a "meses" a los 30 días', () => {
    const thirtyDaysAgo = new Date('2025-05-16T10:00:00Z');
    const result = calculateAge(thirtyDaysAgo);
    expect(result.unit).toBe('meses');
    expect(result.value).toBe(1);
    expect(result.label).toBe('1 mes');
  });

  it('debe retornar "6 meses" para ~180 días atrás', () => {
    const sixMonthsAgo = new Date('2024-12-17T10:00:00Z');
    const result = calculateAge(sixMonthsAgo);
    expect(result.unit).toBe('meses');
    expect(result.value).toBe(6);
    expect(result.label).toBe('6 meses');
  });

  it('debe cambiar a "años" a los 365 días', () => {
    const oneYearAgo = new Date('2024-06-15T10:00:00Z');
    const result = calculateAge(oneYearAgo);
    expect(result.unit).toBe('años');
    expect(result.value).toBe(1);
    expect(result.label).toBe('1 año');
  });

  it('debe retornar "3 años" para ~1095 días atrás', () => {
    const threeYearsAgo = new Date('2022-06-15T10:00:00Z');
    const result = calculateAge(threeYearsAgo);
    expect(result.unit).toBe('años');
    expect(result.value).toBe(3);
    expect(result.label).toBe('3 años');
  });

  it('no debe retornar valores negativos para fechas futuras', () => {
    const future = new Date('2025-06-20T10:00:00Z');
    const result = calculateAge(future);
    expect(result.value).toBeGreaterThanOrEqual(0);
  });
});

describe('conditionRoleGender', () => {
  it('debe retornar "Seductor" para MALE con rol SEDUCTOR', () => {
    expect(conditionRoleGender('SEDUCTOR', 'MALE')).toBe('Seductor');
  });

  it('debe retornar "Seductora" para FEMALE con rol SEDUCTOR', () => {
    expect(conditionRoleGender('SEDUCTOR', 'FEMALE')).toBe('Seductora');
  });

  it('debe retornar "Reproductora" para FEMALE con rol REPRODUCTOR', () => {
    expect(conditionRoleGender('REPRODUCTOR', 'FEMALE')).toBe('Reproductora');
  });

  it('debe retornar "Corredor" para MALE con rol CORREDOR', () => {
    expect(conditionRoleGender('CORREDOR', 'MALE')).toBe('Corredor');
  });

  it('debe retornar "Corredora" para FEMALE con rol CORREDOR', () => {
    expect(conditionRoleGender('CORREDOR', 'FEMALE')).toBe('Corredora');
  });

  it('debe manejar etiquetas ya condicionadas (Seductora → masculino)', () => {
    expect(conditionRoleGender('Seductora', 'MALE')).toBe('Seductor');
  });

  it('debe retornar "Captura" sin importar el sexo', () => {
    expect(conditionRoleGender('CAPTURE', 'MALE')).toBe('Captura');
    expect(conditionRoleGender('CAPTURE', 'FEMALE')).toBe('Captura');
  });

  it('debe retornar "Pichón" sin importar el sexo', () => {
    expect(conditionRoleGender('CHICK', 'MALE')).toBe('Pichón');
    expect(conditionRoleGender('CHICK', 'FEMALE')).toBe('Pichón');
  });

  it('debe retornar "Sin Definir" para UNDEFINED', () => {
    expect(conditionRoleGender('UNDEFINED', 'MALE')).toBe('Sin Definir');
    expect(conditionRoleGender('UNDEFINED', 'FEMALE')).toBe('Sin Definir');
  });

  it('debe retornar el rol original si no se reconoce', () => {
    expect(conditionRoleGender('RolDesconocido', 'MALE')).toBe('RolDesconocido');
  });
});

describe('getRoleColor', () => {
  it('debe retornar color de seductora para rol SEDUCTOR', () => {
    expect(getRoleColor('SEDUCTOR')).toContain('bg-role-seductora');
  });

  it('debe retornar color de reproductor para rol REPRODUCTOR', () => {
    expect(getRoleColor('REPRODUCTOR')).toContain('bg-role-reproductor');
  });

  it('debe retornar color de corredor para rol CORREDOR', () => {
    expect(getRoleColor('CORREDOR')).toContain('bg-role-corredor');
  });

  it('debe retornar color de captura para rol CAPTURE', () => {
    expect(getRoleColor('CAPTURE')).toContain('bg-role-captura');
  });

  it('debe retornar color de captura para etiqueta "Captura"', () => {
    expect(getRoleColor('Captura')).toContain('bg-role-captura');
  });

  it('debe retornar color de pichón para rol CHICK', () => {
    expect(getRoleColor('CHICK')).toContain('bg-role-pichon');
  });

  it('debe retornar color de pichón para etiqueta "Pichón"', () => {
    expect(getRoleColor('Pichón')).toContain('bg-role-pichon');
  });

  it('debe retornar color sin-definir para rol desconocido', () => {
    expect(getRoleColor('DESCONOCIDO')).toContain('bg-role-sin-definir');
  });
});

describe('getBajaTypeLabel', () => {
  it('debe retornar "Fallecimiento" para DEATH', () => {
    expect(getBajaTypeLabel('DEATH')).toBe('Fallecimiento');
  });

  it('debe retornar "Pérdida" para LOSS', () => {
    expect(getBajaTypeLabel('LOSS')).toBe('Pérdida');
  });

  it('debe retornar "Venta" para SALE', () => {
    expect(getBajaTypeLabel('SALE')).toBe('Venta');
  });

  it('debe retornar "Desconocido" para null', () => {
    expect(getBajaTypeLabel(null)).toBe('Desconocido');
  });

  it('debe retornar "Desconocido" para string vacío', () => {
    expect(getBajaTypeLabel('')).toBe('Desconocido');
  });

  it('debe retornar "Desconocido" para valor no reconocido', () => {
    expect(getBajaTypeLabel('OTRO')).toBe('Desconocido');
  });
});

describe('getSexLabel', () => {
  it('debe retornar "♂ Macho" para MALE', () => {
    expect(getSexLabel('MALE')).toBe('♂ Macho');
  });

  it('debe retornar "♀ Hembra" para FEMALE', () => {
    expect(getSexLabel('FEMALE')).toBe('♀ Hembra');
  });

  it('debe retornar "? Sin definir" para UNDEFINED', () => {
    expect(getSexLabel('UNDEFINED')).toBe('? Sin definir');
  });

  it('debe retornar "? Sin definir" para valor vacío', () => {
    expect(getSexLabel('')).toBe('? Sin definir');
  });

  it('debe retornar "? Sin definir" para valor no reconocido', () => {
    expect(getSexLabel('OTRO')).toBe('? Sin definir');
  });
});
