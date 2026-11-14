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
