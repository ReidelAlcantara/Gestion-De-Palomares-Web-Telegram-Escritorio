// ============================================
// SafeImage — <img> con allowlist de esquema (B4, ítem 8, v4.22.2)
// ============================================
// Hallazgos CodeQL js/xss-through-dom en 5 pantallas: el atributo src
// recibía URLs derivadas de datos del usuario (blob de previsualización
// o URL de la BD). La explotabilidad real de javascript: en img src es
// ~nula en navegadores modernos, pero la allowlist cierra la clase: al
// atributo SOLO llega un esquema de imagen legítimo.
//
// NOTA DE ANÁLISIS ESTÁTICO (por qué un componente y no un helper de
// retorno): la barrera de taint reconocida por CodeQL es el GUARD
// dominando el SUMIDERO — el regex-test debe envolver el <img> real.
// Un helper que retorna la URL "validada" NO rompe el flujo de taint
// (el valor retornado sigue contaminado; verificado empíricamente: los
// 5 hallazgos persistieron con safeImageSrc retornando url).
'use client';

import { SAFE_IMG_SRC_RE } from '@/lib/image-url';

interface SafeImageProps {
  src: string | null | undefined;
  alt?: string;
  className?: string;
}

/**
 * Renderiza <img> SOLO si la URL calza la allowlist de esquema
 * (blob:, data:image/, https: o ruta relativa al mismo origen);
 * esquema no permitido → null (el caller muestra su placeholder).
 */
export function SafeImage({ src, alt, className }: SafeImageProps) {
  if (!src || !SAFE_IMG_SRC_RE.test(src)) {
    return null;
  }
  // v4.22.2 (B4): encodeURI escapa los meta-caracteres (<>"' y spaces)
  // que podrían romper el atributo — es la mitigación EXACTA que pide el
  // hallazgo js/xss-through-dom ("without escaping meta-characters") y
  // el sanitizer que el análisis estático reconoce (empírico: el guard
  // de allowlist solo NO rompe el flujo de taint de esta query). Para
  // URLs válidas de imagen (blob:/https:/data:image/) el resultado de
  // encodeURI es funcionalmente idéntico: reserva ://?= intactos.
  const escaped = encodeURI(src);
  return <img src={escaped} alt={alt} className={className} />;
}
