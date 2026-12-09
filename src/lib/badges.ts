// ============================================
// INSIGNIAS — CATÁLOGO PURO Y MOTOR DE HITOS (V5 Fase F, P6-7, plan V5 §6.6)
// ============================================
// Medallas bronce-diamante por categorías (palomar, capturas, pedigrí,
// salud, competición) desbloqueadas por HITOS REALES de uso. Este
// archivo es la fuente única del catálogo (BADGES_VERSION) y del
// cálculo puro de qué insignias corresponden a unas métricas — la
// misma separación motor/datos del vademécum de la Fase C: la BD
// (tabla badges) se siembra DESDE aquí de forma idempotente por upsert
// (src/lib/badges-db.ts), así el contrato viaja al cliente sin BD y
// la UI puede mostrar progreso hacia el próximo hito offline.
// ============================================
import type { BadgeCategory, BadgeTier } from '@/generated/prisma/client';

/** Versión del catálogo de insignias (semilla idempotente — la sube cada cambio de hitos). */
export const BADGES_VERSION = 1;

/** Definición de una insignia del catálogo (la fila de la tabla badges). */
export interface BadgeDefinition {
  code: string;
  category: BadgeCategory;
  tier: BadgeTier;
  nameEs: string;
  nameEn: string;
  descEs: string;
  descEn: string;
  threshold: number;
}

/**
 * Umbrales por categoría (hitos crecientes bronce→diamante). Elegidos
 * sobre la cuota Free del plan (8 palomas / 2 capturas…): el bronce
 * se gana USANDO la app de verdad, no el primer día; el diamante es
 * palomar de años. PEDIGRI cuenta camadas registradas (reproducción
 * = fabricar pedigrí) y COMPETICION los puntos acumulados
 * (premiaciones de rankings/competiciones existentes).
 */
const CATEGORY_THRESHOLDS: Record<BadgeCategory, [number, number, number, number]> = {
  PALOMAR: [10, 50, 100, 250],
  CAPTURAS: [10, 50, 150, 400],
  PEDIGRI: [5, 20, 50, 100],
  SALUD: [5, 25, 75, 150],
  COMPETICION: [10, 50, 150, 400],
};

const TIERS: BadgeTier[] = ['BRONZE', 'SILVER', 'GOLD', 'DIAMOND'];

const NAMES: Record<BadgeCategory, { es: string; en: string }> = {
  PALOMAR: { es: 'Palomar', en: 'Loft' },
  CAPTURAS: { es: 'Capturas', en: 'Racing' },
  PEDIGRI: { es: 'Pedigrí', en: 'Pedigree' },
  SALUD: { es: 'Salud', en: 'Health' },
  COMPETICION: { es: 'Competición', en: 'Competition' },
};

const TIER_LABELS: Record<BadgeTier, { es: string; en: string }> = {
  BRONZE: { es: 'Bronce', en: 'Bronze' },
  SILVER: { es: 'Plata', en: 'Silver' },
  GOLD: { es: 'Oro', en: 'Gold' },
  DIAMOND: { es: 'Diamante', en: 'Diamond' },
};

/** Métricas de uso real del usuario (las cuentan las consultas del servidor). */
export interface BadgeMetrics {
  /** Palomas no eliminadas del palomar. */
  pigeons: number;
  /** Capturas registradas. */
  captures: number;
  /** Camadas registradas (reproducciones) — la fábrica del pedigrí. */
  breedings: number;
  /** Tratamientos registrados. */
  treatments: number;
  /** Puntos acumulados (premiaciones de rankings/competiciones). */
  points: number;
}

/** Métrica que mide cada categoría (para la UI: «X de Y para el próximo hito»). */
export const CATEGORY_METRIC: Record<BadgeCategory, keyof BadgeMetrics> = {
  PALOMAR: 'pigeons',
  CAPTURAS: 'captures',
  PEDIGRI: 'breedings',
  SALUD: 'treatments',
  COMPETICION: 'points',
};

/** Genera la insignia de una categoría y nivel con sus textos ES/EN. */
function buildBadge(category: BadgeCategory, tierIndex: number): BadgeDefinition {
  const categoryThresholds = CATEGORY_THRESHOLDS[category];
  const tier = TIERS[tierIndex];
  const threshold = categoryThresholds[tierIndex];
  const name = NAMES[category];
  const tierLabel = TIER_LABELS[tier];
  const metric = CATEGORY_METRIC[category];
  const metricEs =
    metric === 'pigeons' ? 'palomas' :
    metric === 'captures' ? 'capturas' :
    metric === 'breedings' ? 'camadas' :
    metric === 'treatments' ? 'tratamientos' : 'puntos';
  return {
    code: `${category.toLowerCase()}-${threshold}`,
    category,
    tier,
    nameEs: `${name.es} ${tierLabel.es}`,
    nameEn: `${name.en} ${tierLabel.en}`,
    descEs: `${threshold} ${metricEs} registrados`,
    descEn: `${threshold} ${metric === 'pigeons' ? 'pigeons' : metric === 'breedings' ? 'clutches' : metric} logged`,
    threshold,
  };
}

/** Catálogo completo: 5 categorías × 4 niveles = 20 insignias. */
export const BADGE_CATALOG: BadgeDefinition[] = Object.keys(
  CATEGORY_THRESHOLDS
).flatMap((category) =>
  TIERS.map((_, i) => buildBadge(category as BadgeCategory, i))
);

/** Busca una definición por código estable (referencia de UserBadge.relatedId). */
export function badgeByCode(code: string): BadgeDefinition | undefined {
  return BADGE_CATALOG.find((b) => b.code === code);
}

/** Código de la insignia desbloqueada en una categoría para un valor de hito (null si aún no hay). */
export function earnedBadgeCode(
  category: BadgeCategory,
  value: number
): string | null {
  const thresholds = CATEGORY_THRESHOLDS[category];
  for (let i = thresholds.length - 1; i >= 0; i--) {
    if (value >= thresholds[i]) {
      return buildBadge(category, i).code;
    }
  }
  return null;
}

/**
 * Insignias desbloqueadas por unas métricas (motor puro): todos los
 * niveles alcanzados por categoría (bronce incluido) — los hitos son
 * acumulativos y la vitrina muestra la progresión completa.
 */
export function computeEarnedBadges(metrics: BadgeMetrics): string[] {
  const codes: string[] = [];
  for (const category of Object.keys(CATEGORY_THRESHOLDS) as BadgeCategory[]) {
    const value = metrics[CATEGORY_METRIC[category]];
    const thresholds = CATEGORY_THRESHOLDS[category];
    // Todos los niveles alcanzados (bronce incluido): los hitos son
    // acumulativos y la vitrina muestra la progresión completa.
    thresholds.forEach((threshold, i) => {
      if (value >= threshold) codes.push(buildBadge(category, i).code);
    });
  }
  return codes;
}

/** Progreso de una categoría para la UI: valor actual y umbral del PRÓXIMO nivel (null = diamante). */
export function nextMilestone(
  category: BadgeCategory,
  value: number
): { threshold: number; tier: BadgeTier } | null {
  const thresholds = CATEGORY_THRESHOLDS[category];
  for (let i = 0; i < thresholds.length; i++) {
    if (value < thresholds[i]) {
      return { threshold: thresholds[i], tier: TIERS[i] };
    }
  }
  return null;
}
