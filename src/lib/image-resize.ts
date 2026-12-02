// ============================================
// PREPARACIÓN DE IMÁGENES ANTES DE SUBIR (Fase 3, ítem 6 — cierre de PG-23)
// ============================================
// La auditoría pedía: "procesar imágenes antes de cargar a Cloudinary".
// ANTES: una foto moderna de cámara (8-12 MP, 3-6 MB) viajaba ENTERA por
// la red móvil en base64 (~1,4× su tamaño) para que Cloudinary la
// redimensionara DESPUÉS — datos quemados, lentitud, y el techo de ~4 MB
// del servidor rechazaba fotos legítimas.
//
// AHORA: `prepareImageForUpload(file)` reduce la imagen EN EL CLIENTE
// antes de que toque la red:
//   - Tope de dimensión: 1920 px en el lado mayor (el retrato de una
//     paloma no necesita más ni para la galería ni para retina).
//   - Re-codificación JPEG q 0.85 (fotos: ~10× menos peso, calidad
//     visual idéntica a esos tamaños).
//   - SOLO cuando la imagen lo necesita: dimensión > 1920 o peso >
//     1,2 MB. Las imágenes ya razonables pasan intactas (cero trabajo).
//
// Passthrough deliberado (el canvas de re-codificar rompería):
//   - GIF animado (el canvas lo dejaría en el primer frame)
//   - HEIC/AVIF (soporte irregular de decodificación en navegadores)
//   - PNG: se re-codifica SOLO si excede el tope de dimensión — y
//     conservando PNG (transparencia intacta; el peso de un PNG
//     redimensionado baja por los píxeles eliminados)
//
// Regla de oro del flujo: si ALGO falla (decodificar, canvas, toBlob),
// se devuelve el archivo ORIGINAL — el preparado es una optimización,
// nunca un requisito: el servidor sigue con sus capas de defensa
// (Content-Length 413 pre-parseo, magic bytes, techo base64, 40 MP
// post-subida — v4.9.0/v4.3.3, intactas).
// ============================================

/** Tope de dimensión: lado mayor en píxeles. */
export const IMAGE_MAX_DIMENSION = 1920;

/** A partir de este peso, una imagen ya razonable no se toca. */
export const IMAGE_PASSTHROUGH_BYTES = 1.2 * 1024 * 1024; // 1,2 MB

/** Calidad de re-codificación JPEG/WebP (0-1). */
const REENCODE_QUALITY = 0.85;

/** Extensiones/formatos que el canvas NO debe tocar (rompería). */
const PASSTHROUGH_TYPES = new Set(['image/gif', 'image/heic', 'image/heif', 'image/avif']);

export interface PreparedImage {
  /** El Blob a convertir en data URL y subir (original o redimensionado). */
  blob: Blob;
  /** True si se redimensionó/re-codificó (para telemetría/debug). */
  resized: boolean;
  /** Ancho/alto finales si se redimensionó (si no, null). */
  width?: number;
  height?: number;
}

/**
 * Carga una imagen en un <img> y espera su decodificación.
 * Resuelve { img, width, height } o null si el navegador no puede
 * decodificarla (formato exótico, archivo corrupto).
 */
function loadImage(dataUrl: string): Promise<{ img: HTMLImageElement; width: number; height: number } | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      // 0×0/NaN: decodificación fallida silenciosa — tratar como ilegible
      if (!Number.isFinite(img.naturalWidth) || !Number.isFinite(img.naturalHeight) || img.naturalWidth <= 0) {
        resolve(null);
        return;
      }
      resolve({ img, width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

/** Lee un File/Blob como data URL (mismo FileReader que usaban los callers). */
function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('read-error'));
    reader.readAsDataURL(blob);
  });
}

/** Redimensiona/re-codifica vía canvas. Resuelve null si algo falla. */
async function reencodeViaCanvas(
  img: HTMLImageElement,
  targetWidth: number,
  targetHeight: number,
  mimeType: string
): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(targetWidth));
  canvas.height = Math.max(1, Math.round(targetHeight));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // drawImage con dimensiones destino: escala completa en una pasada
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => resolve(blob),
      mimeType,
      REENCODE_QUALITY
    );
  });
}

/**
 * Prepara una imagen para subir: la reduce en el cliente SOLO si la
 * necesita (dimensión > 1920 px de lado mayor o peso > 1,2 MB y un
 * formato que el canvas maneja bien). En cualquier fallo devuelve el
 * archivo original intacto — el flujo de subida nunca se rompe.
 */
export async function prepareImageForUpload(file: File): Promise<PreparedImage> {
  const type = (file.type || '').toLowerCase();

  // Formatos que el canvas rompería: passthrough directo
  if (PASSTHROUGH_TYPES.has(type)) {
    return { blob: file, resized: false };
  }

  // Sin necesidad aparente (peso razonable): ni mirar dimensiones
  if (file.size > 0 && file.size <= IMAGE_PASSTHROUGH_BYTES) {
    return { blob: file, resized: false };
  }

  try {
    const dataUrl = await readAsDataUrl(file);
    const loaded = await loadImage(dataUrl);
    if (!loaded) return { blob: file, resized: false };

    const { img, width, height } = loaded;

    // ¿Realmente necesita el trabajo? (peso > umbral pero dimensiones
    // ya razonables → un JPEG de 1,3 MB a 800×600 no gana nada):
    // solo re-codificar cuando exceda el tope de dimensión
    if (width <= IMAGE_MAX_DIMENSION && height <= IMAGE_MAX_DIMENSION) {
      return { blob: file, resized: false };
    }

    // Escala proporcional: el lado mayor queda en 1920
    const scale = IMAGE_MAX_DIMENSION / Math.max(width, height);
    const targetWidth = width * scale;
    const targetHeight = height * scale;

    // PNG conserva PNG (transparencia); el resto pasa a JPEG (fotos)
    const targetMime = type === 'image/png' ? 'image/png' : 'image/jpeg';
    const blob = await reencodeViaCanvas(img, targetWidth, targetHeight, targetMime);
    if (!blob || blob.size === 0 || blob.size >= file.size) {
      // Canvas no aportó nada (o empeoró, p. ej. un PNG que re-codificado
      // pesa más): el original gana
      return { blob: file, resized: false };
    }

    return {
      blob,
      resized: true,
      width: Math.round(targetWidth),
      height: Math.round(targetHeight),
    };
  } catch {
    // Cualquier fallo (FileReader, decodificación, canvas): original
    return { blob: file, resized: false };
  }
}
