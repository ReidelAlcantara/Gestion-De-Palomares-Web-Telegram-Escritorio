// ============================================
// OPTIMIZADOR DE URLs DE IMAGEN (auditoría 2026-11-14, sprint 2)
// ============================================
// Las fotos se guardan en BD como secure_url de Cloudinary SIN
// transformaciones (el upload devuelve result.secure_url tal cual):
// al renderizarlas directo, cada tarjeta descarga el original a
// resolución completa (fotos de móvil de 2-4 MB) para ocupar ~64px
// en pantalla.
// Este helper inyecta en la URL de entrega:
//   - f_auto → formato óptimo según navegador (WebP/AVIF)
//   - q_auto → calidad de compresión perceptual
//   - w_<ancho> → redimensionado en el borde de Cloudinary
// Las URLs que no son entregas estándar de Cloudinary (blobs locales,
// CDNs externos, URLs firmadas) se devuelven intactas: el helper es
// un no-op seguro para cualquier origen.
// ============================================

// Delivery estándar: https://res.cloudinary.com/<cloud>/image/upload/<resto>
const CLOUDINARY_DELIVERY_RE = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/(.+)$/;

// Prefijo de versión del public id: v1234567890
const VERSION_RE = /^v\d+$/;

// Cadena de transformaciones: parámetros cortos (w_, c_, h_, f_…)
// posiblemente encadenados con coma, o transformación nombrada t_xxx
const TRANSFORM_CHAIN_RE = /^(?:t_[a-z0-9]+|[a-z]{1,2}_[^/]*)$/i;

const UPLOAD_SEGMENT = '/image/upload/';

/**
 * Devuelve la URL de entrega optimizada para el ancho pedido.
 * - `url` nulo/vacío → se devuelve tal cual (el caller decide el placeholder)
 * - URL de Cloudinary estándar → se inserta `f_auto,q_auto,w_<width>`
 * - URL con transformaciones previas → se prefijan las nuestras (si la
 *   cadena existente ya fija `w_`, la suya manda: no se re-escala un crop)
 * - URL firmada (`s--…--`) → intacta (la firma cubre las transformaciones)
 * - Cualquier otra URL → intacta
 */
export function optimizedImageUrl(
  url: string | null | undefined,
  width: number,
): string | null | undefined {
  if (!url) return url;

  const match = CLOUDINARY_DELIVERY_RE.exec(url);
  if (!match) return url;

  const rest = match[1];
  if (rest === '') return url;

  const firstSegment = rest.split('/')[0] ?? '';
  // URL firmada: la firma cubre la cadena de transformaciones,
  // inyectar nada invalidaría el hash
  if (firstSegment.startsWith('s--')) return url;

  const base = url.slice(0, url.length - rest.length);
  const transform = `f_auto,q_auto,w_${width}`;

  if (firstSegment === '' || VERSION_RE.test(firstSegment)) {
    // Formato estándar del SDK: .../upload/v123/palomagest/x.jpg
    return `${base}${transform}/${rest}`;
  }

  if (TRANSFORM_CHAIN_RE.test(firstSegment)) {
    // Ya traía transformaciones (p. ej. c_thumb,w_150): prefijar
    return `${base}${transform},${rest}`;
  }

  // Ruta no reconocida (carpeta sin versión, etc.): no tocar
  return url;
}

// ============================================
// ALLOWLIST DE ESQUEMA PARA <img src> (B4, ítem 8 — hallazgos CodeQL
// js/xss-through-dom en 5 pantallas, v4.22.2)
// ============================================
// Los <img src> reciben URLs derivadas de datos del usuario (blob local
// de la previsualización o URL de Cloudinary guardada en BD). La
// explotabilidad de javascript: en img src es ~nula en navegadores
// modernos, pero la allowlist cierra la CLASE completa: al sink solo
// llega un esquema de imagen legítimo; el resto destraba el placeholder
// del caller. El test del patrón actúa además como barrera de taint
// (RegexTestGuard) para el análisis estático.
export const SAFE_IMG_SRC_RE = /^(?:blob:|data:image\/|https:|\/)/i;

/**
 * Devuelve la URL solo si su esquema está permitido para un <img src>
 * (blob: local, data:image/*, https: o ruta relativa al mismo origen);
 * `undefined` para el resto — el caller renderiza su placeholder.
 * `null`/`undefined`/'' → `undefined`.
 */
export function safeImageSrc(
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined;
  return SAFE_IMG_SRC_RE.test(url) ? url : undefined;
}

// ============================================
// EXTRACCIÓN DEL public_id DE UNA URL DE CLOUDINARY (v4.22.2, B4)
// ============================================
// Antes vivía inline en /api/upload (DELETE) como regex retroactiva
// `(.+)\.[a-zA-Z]+$` — hallazgo CodeQL js/polynomial-redos: retrocedía
// polinómicamente sobre URLs largas atacantes. Ahora es una función
// PURA de operaciones lineales + techo de longitud, testeable sin
// mocks (image-url.test.ts).
const CLOUDINARY_HOST_MARKER = 'res.cloudinary.com/';
const IMAGE_UPLOAD_SEG = '/image/upload/';
const URL_MAX_LENGTH = 2000;

/**
 * Extrae el public_id de una URL de entrega de Cloudinary:
 * https://res.cloudinary.com/<cloud>/image/upload/[v<version>/]<public_id>.<ext>
 * El public_id conserva carpetas y puntos internos (todo hasta el
 * ÚLTIMO punto); la extensión tras él debe ser solo letras.
 * Devuelve null si la URL no calza el formato (o supera 2000 chars).
 */
export function cloudinaryPublicIdFromUrl(url: string): string | null {
  if (url.length > URL_MAX_LENGTH) return null;
  const hostIdx = url.indexOf(CLOUDINARY_HOST_MARKER);
  if (hostIdx === -1) return null;
  const afterHost = url.slice(hostIdx + CLOUDINARY_HOST_MARKER.length);
  const uploadIdx = afterHost.indexOf(IMAGE_UPLOAD_SEG);
  if (uploadIdx === -1 || uploadIdx === 0) {
    // sin segmento /image/upload/ (o cloud-name vacío) → inválida
    return null;
  }
  let path = afterHost.slice(uploadIdx + IMAGE_UPLOAD_SEG.length);
  // Prefijo de versión v<digits>/ (estándar del SDK)
  const versionSlash = path.indexOf('/');
  if (versionSlash !== -1 && /^v\d+$/.test(path.slice(0, versionSlash))) {
    path = path.slice(versionSlash + 1);
  }
  // publicId = todo hasta el ÚLTIMO punto; extensión = solo letras
  const dot = path.lastIndexOf('.');
  if (dot === -1 || dot === 0 || !/^[a-zA-Z]+$/.test(path.slice(dot + 1))) {
    return null;
  }
  return path.slice(0, dot);
}
