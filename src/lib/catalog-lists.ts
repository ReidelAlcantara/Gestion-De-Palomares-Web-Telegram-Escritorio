// ============================================
// CATÁLOGO — Mapa de claves cortas ↔ enum de BD
// ============================================
// Fuente única de verdad para el dominio de claves de las listas
// configurables. El CLIENTE usa claves cortas ('colors', 'breeds'…)
// en espejo/ops/UI; la BD usa el enum ConfigurableListType
// ('PIGEON_COLORS'…). El pull/push/REST deben normalizar en la
// frontera — v4.2.0 (auditoría A1): el pull devolvía el enum crudo
// y el espejo del cliente nunca matcheaba → la Fase C1 (catálogos
// offline) quedaba funcionalmente rota tras el primer pull.
//
// Compartido servidor/cliente: sin imports de Prisma (strings planos
// — el servidor castea a ConfigurableListType donde corresponde).
// ============================================

/** Clave corta → valor del enum de BD. */
export const CATALOG_LIST_TYPE_TO_ENUM: Record<string, string> = {
  colors: 'PIGEON_COLORS',
  breeds: 'PIGEON_BREEDS',
  roles: 'CUSTOM_ROLES',
  weather: 'WEATHER_CONDITIONS',
  categories: 'ARTICLE_CATEGORIES',
  diseases: 'DISEASES',
  medications: 'MEDICATIONS',
  frequencies: 'TREATMENT_FREQUENCIES',
};

/** Enum de BD → clave corta. */
export const CATALOG_ENUM_TO_LIST_TYPE: Record<string, string> = Object.fromEntries(
  Object.entries(CATALOG_LIST_TYPE_TO_ENUM).map(([short, enumValue]) => [enumValue, short])
);

/**
 * Normaliza el listType de una fila al dominio del CLIENTE (clave
 * corta). Acepta ambos dominios: enum crudo ('PIGEON_COLORS' →
 * 'colors') o ya corta ('colors' → 'colors'). Valor desconocido →
 * se devuelve tal cual (defensivo).
 */
export function catalogListTypeToShort(listType: unknown): string {
  const raw = String(listType ?? '');
  return CATALOG_ENUM_TO_LIST_TYPE[raw] ?? raw;
}
