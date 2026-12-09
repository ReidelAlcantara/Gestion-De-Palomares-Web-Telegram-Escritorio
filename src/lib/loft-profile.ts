// ============================================
// PERFIL PÚBLICO DEL PALOMAR — SANEAMIENTO PURO (V5 Fase F, P6-1)
// ============================================
// Página opt-in /loft/[slug] con portada, ejemplares destacados y
// estadísticas de temporada. El slug es la DIRECCIÓN pública (mismo
// contrato del slug de clubs de la Fase E): minúsculas, sin
// diacríticos, palabras por guiones, techo de 40 caracteres; el
// collision responde 409 en la ruta. Puro — la ruta compone con BD.
// ============================================

/** Techo del slug público (mismo límite que los clubs de la Fase E). */
export const LOFT_SLUG_MAX = 40;

/** Techo del nombre público visible. */
export const LOFT_DISPLAY_NAME_MAX = 60;

/** Techo de la bio pública. */
export const LOFT_BIO_MAX = 280;

/**
 * Sanea el slug público del palomar (idéntica política de
 * sanitizeClubSlug — la página pública /loft/<slug> la consume):
 * minúsculas, sin acentos, separadores por guion, techo 40.
 */
export function sanitizeLoftSlug(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // diacríticos → base ASCII
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, LOFT_SLUG_MAX);
}

/** Valida el payload de creación/edición del perfil público. */
export function validateLoftProfileInput(input: {
  displayName: string;
  bio?: string | null;
  featuredPigeonIds?: unknown;
}): { ok: true } | { ok: false; message: string } {
  const displayName = (input.displayName ?? '').trim();
  if (displayName.length < 3 || displayName.length > LOFT_DISPLAY_NAME_MAX) {
    return {
      ok: false,
      message: `El nombre público del palomar es obligatorio (3-${LOFT_DISPLAY_NAME_MAX} caracteres)`,
    };
  }
  if ((input.bio ?? '').length > LOFT_BIO_MAX) {
    return { ok: false, message: `La bio no puede superar ${LOFT_BIO_MAX} caracteres` };
  }
  if (input.featuredPigeonIds !== undefined && input.featuredPigeonIds !== null) {
    if (
      !Array.isArray(input.featuredPigeonIds) ||
      input.featuredPigeonIds.some((id) => typeof id !== 'string') ||
      new Set(input.featuredPigeonIds as string[]).size !==
        (input.featuredPigeonIds as string[]).length
    ) {
      return {
        ok: false,
        message: 'Los ejemplares destacados deben ser una lista de ids sin duplicados',
      };
    }
    if ((input.featuredPigeonIds as string[]).length > 6) {
      return { ok: false, message: 'Se destacan como máximo 6 ejemplares' };
    }
  }
  return { ok: true };
}
