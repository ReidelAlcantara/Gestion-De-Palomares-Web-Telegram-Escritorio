// ============================================
// TESTS: INSIGNIAS — CATÁLOGO Y MOTOR DE HITOS (V5 Fase F, P6-7)
// ============================================
// Contrato del catálogo versionado:
//   · 5 categorías × 4 niveles (bronce-diamante) = 20 insignias;
//   · umbrales crecientes por categoría y códigos únicos estables;
//   · computeEarnedBadges: hitos ACUMULATIVOS (bronce incluido) con
//     frontera exacta (n-1 no gana, n sí);
//   · nextMilestone: próximo umbral o null en diamante.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  BADGES_VERSION,
  BADGE_CATALOG,
  computeEarnedBadges,
  earnedBadgeCode,
  nextMilestone,
  badgeByCode,
} from '@/lib/badges';

describe('Catálogo de insignias (semilla versionada)', () => {
  it('20 insignias: 5 categorías × 4 niveles bronce-diamante', () => {
    expect(BADGE_CATALOG).toHaveLength(20);
    const categories = new Set(BADGE_CATALOG.map((b) => b.category));
    expect(categories.size).toBe(5);
    const tiers = new Set(BADGE_CATALOG.map((b) => b.tier));
    expect([...tiers].sort()).toEqual(['BRONZE', 'DIAMOND', 'GOLD', 'SILVER']);
  });

  it('códigos únicos y estables (los referencia UserBadge y relatedId)', () => {
    const codes = new Set(BADGE_CATALOG.map((b) => b.code));
    expect(codes.size).toBe(20);
    // (categoría, nivel) también único — una insignia por combinación
    const pairs = new Set(BADGE_CATALOG.map((b) => `${b.category}:${b.tier}`));
    expect(pairs.size).toBe(20);
  });

  it('umbrales crecientes por categoría (bronce < plata < oro < diamante)', () => {
    for (const category of ['PALOMAR', 'CAPTURAS', 'PEDIGRI', 'SALUD', 'COMPETICION'] as const) {
      const thresholds = BADGE_CATALOG.filter((b) => b.category === category)
        .sort((a, b) => a.threshold - b.threshold)
        .map((b) => b.threshold);
      expect(thresholds).toEqual([...thresholds].sort((a, b) => a - b));
      expect(new Set(thresholds).size).toBe(4);
    }
  });

  it('textos ES/EN presentes para toda la vitrina (paridad del plan)', () => {
    for (const b of BADGE_CATALOG) {
      expect(b.nameEs.length).toBeGreaterThan(0);
      expect(b.nameEn.length).toBeGreaterThan(0);
      expect(b.descEs.length).toBeGreaterThan(0);
      expect(b.descEn.length).toBeGreaterThan(0);
    }
    expect(BADGES_VERSION).toBe(1);
  });
});

describe('computeEarnedBadges (motor puro de hitos)', () => {
  it('usuario novel: ninguna insignia (el bronce se GANA usando)', () => {
    expect(
      computeEarnedBadges({ pigeons: 9, captures: 9, breedings: 4, treatments: 4, points: 9 })
    ).toEqual([]);
  });

  it('frontera exacta: 10 palomas desbloquea el bronce del palomar', () => {
    expect(
      computeEarnedBadges({ pigeons: 10, captures: 0, breedings: 0, treatments: 0, points: 0 })
    ).toEqual(['palomar-10']);
    // 9 NO lo desbloquea
    expect(
      computeEarnedBadges({ pigeons: 9, captures: 0, breedings: 0, treatments: 0, points: 0 })
    ).toEqual([]);
  });

  it('hitos acumulativos: 250 palomas trae bronce+plata+oro+diamante del palomar', () => {
    const codes = computeEarnedBadges({ pigeons: 250, captures: 0, breedings: 0, treatments: 0, points: 0 });
    expect(codes).toEqual(['palomar-10', 'palomar-50', 'palomar-100', 'palomar-250']);
  });

  it('las cinco categorías responden a su métrica (no se mezclan)', () => {
    const codes = computeEarnedBadges({ pigeons: 10, captures: 10, breedings: 5, treatments: 5, points: 10 });
    expect(codes).toEqual(
      expect.arrayContaining(['palomar-10', 'capturas-10', 'pedigri-5', 'salud-5', 'competicion-10'])
    );
    expect(codes).toHaveLength(5);
  });
});

describe('earnedBadgeCode / nextMilestone (progreso de la vitrina)', () => {
  it('earnedBadgeCode: el nivel más alto alcanzado de la categoría', () => {
    expect(earnedBadgeCode('PALOMAR', 55)).toBe('palomar-50');
    expect(earnedBadgeCode('PALOMAR', 250)).toBe('palomar-250');
    expect(earnedBadgeCode('PALOMAR', 0)).toBeNull();
  });

  it('nextMilestone: umbral siguiente; null en diamante (máximo alcanzado)', () => {
    expect(nextMilestone('PALOMAR', 12)).toEqual({ threshold: 50, tier: 'SILVER' });
    expect(nextMilestone('PALOMAR', 250)).toBeNull();
  });

  it('badgeByCode resuelve la definición por código estable', () => {
    expect(badgeByCode('palomar-10')?.tier).toBe('BRONZE');
    expect(badgeByCode('no-existe')).toBeUndefined();
  });
});
