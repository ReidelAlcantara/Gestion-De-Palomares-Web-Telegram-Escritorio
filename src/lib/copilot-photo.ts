// ============================================
// COPILOTO IA — ANÁLISIS DE FOTO (V5 Fase G, P5-3, plan V5 §6.5)
// ============================================
// «Valoración educativa de la foto del ejemplar (calidad de foto para
// ficha y observaciones fenotípicas)». Motor LOCAL con sharp (cero
// envío a terceros: la foto NUNCA sale del request — plan §7.4: solo
// se registran métricas, nada de la imagen se persiste).
//
// Qué mide (heurísticas objetivas de fotografía de ficha):
//   · nitidez (varianza del Laplaciano sobre escala de grises)
//   · exposición (media de luminancia: oscuro/ideal/quemado)
//   · encuadre (sujeto centrado vs bordes: masa fuera del centro)
//   · resolución (ficha pequeña vs decente)
// Las «observaciones fenotípicas» son EDUCATIVAS y se derivan de la
// paleta dominante (tono del plumaje) — jamás un diagnóstico.
// ============================================

import sharp from 'sharp';

/** Resultado educativo del análisis (texto ES + métricas). */
export interface PhotoReview {
  /** Valoración general (1 línea). */
  verdict: string;
  /** Consejos accionables para mejorar la foto de ficha. */
  tips: string[];
  /** Métricas objetivas (para depuración/UI). */
  metrics: {
    width: number;
    height: number;
    sharpness: number;
    exposure: number;
    subjectRatio: number;
    dominantHue: number;
  };
}

/** Umbral de nitidez (varianza Laplaciana ~ empírico de ficha). */
const SHARPNESS_IDEAL = 120;
/** Media de luminancia ideal (0-255): 100-170 bien expuesto. */
const EXPOSURE_MIN = 90;
const EXPOSURE_MAX = 175;

/**
 * Analiza el buffer de una foto (JPEG/PNG/WebP) y produce la
 * valoración educativa. FALLA amable: imagen corrupta → null (la ruta
// responde con error explícito, nunca un 500 opaco).
 */
export async function analyzePigeonPhoto(buffer: Buffer): Promise<PhotoReview | null> {
  try {
    const image = sharp(buffer, { failOn: 'none' });
    const meta = await image.metadata();
    if (!meta.width || !meta.height) return null;

    // 1) Nitidez: desviación del Laplaciano en gris (matriz 3x3 aprox)
    const gray = await image.clone().grayscale().raw().toBuffer({ resolveWithObject: true });
    const { data, info } = gray;
    const { width: w, height: h } = info;
    let sum = 0, sumSq = 0, count = 0;
    let lapSum = 0, lapSq = 0, lapCount = 0;
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const v = data[i];
        sum += v; sumSq += v * v; count++;
        // Laplaciano 4-vecinos
        const lap = 4 * v - data[i - 1] - data[i + 1] - data[i - w] - data[i + w];
        lapSum += lap; lapSq += lap * lap; lapCount++;
      }
    }
    const mean = sum / Math.max(1, count);
    const lapMean = lapSum / Math.max(1, lapCount);
    const lapVar = lapSq / Math.max(1, lapCount) - lapMean * lapMean;
    const sharpness = Math.max(0, lapVar);

    // 2) Sujeto centrado: masa de contraste en la banda central (±20 %)
    let centerMass = 0, totalMass = 0;
    const bandTop = Math.floor(h * 0.3), bandBottom = Math.floor(h * 0.7);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const grad = Math.abs(data[i + 1] - data[i]) + Math.abs(data[i + w] - data[i]);
        totalMass += grad;
        if (y >= bandTop && y <= bandBottom) centerMass += grad;
      }
    }
    const subjectRatio = totalMass > 0 ? centerMass / totalMass : 0;

    // 3) Tono dominante del plumaje (paleta reducida a 1 canal de matiz)
    const { data: rgb, info: rgbInfo } = await sharp(buffer, { failOn: 'none' })
      .clone().resize(64, 64, { fit: 'inside' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    let hueSum = 0, hueCount = 0;
    for (let i = 0; i < rgb.length; i += rgbInfo.channels) {
      const r = rgb[i], g = rgb[i + 1], b = rgb[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max === min) continue; // gris neutro: sin matiz
      let hue = 0;
      const d = max - min;
      if (max === r) hue = ((g - b) / d + 6) % 6;
      else if (max === g) hue = (b - r) / d + 2;
      else hue = (r - g) / d + 4;
      hueSum += hue * 60; hueCount++;
    }
    const dominantHue = hueCount > 0 ? hueSum / hueCount : -1;

    // 4) Veredicto y consejos (educativo, accionable, en español)
    const tips: string[] = [];
    const okSharp = sharpness >= SHARPNESS_IDEAL;
    const okExposure = mean >= EXPOSURE_MIN && mean <= EXPOSURE_MAX;
    const okSubject = subjectRatio >= 0.35;
    const okResolution = meta.width >= 600 && meta.height >= 600;

    if (!okSharp) tips.push('La foto sale algo blanda: apoya el teléfono o usa temporizador — la nitidez del anillo/plumaje es clave para la ficha.');
    if (mean < EXPOSURE_MIN) tips.push('Salida oscura: acércate a luz natural difusa (ventana, cielo cubierto) — evita contraluces.');
    if (mean > EXPOSURE_MAX) tips.push('Salida quemada: baja la exposición un punto o colócate a sombra suave para conservar el detalle del plumaje.');
    if (!okSubject) tips.push('Encuadre: céntrate al sujeto con la paloma ocupando buena parte del frame (mira la proporción del fondo).');
    if (!okResolution) tips.push('Resolución justa: usa la cámara principal (no la frontal) y acércate; la ficha gana detalle al ampliar.');
    if (tips.length === 0) tips.push('¡Buena foto de ficha! Nitidez, exposición y encuadre correctos — este es el estándar para presumir el ejemplar.');

    const quality = [okSharp, okExposure, okSubject, okResolution].filter(Boolean).length;
    const verdict =
      quality >= 4 ? 'Foto de ficha excelente — lista para el perfil público.' :
      quality >= 3 ? 'Buena foto de ficha; con un ajuste queda perfecta.' :
      quality >= 2 ? 'Foto aceptable, pero mejorable para la ficha del ejemplar.' :
      'La foto necesita retomarse para servir de ficha.';

    // Observación fenotípica educativa (paleta → vocabulario del nicho)
    let phenotype = '';
    if (dominantHue >= 0) {
      if (dominantHue < 20 || dominantHue >= 340) phenotype = 'rojizo-marrón';
      else if (dominantHue < 45) phenotype = 'dorado-crema';
      else if (dominantHue < 70) phenotype = 'amarillento';
      else if (dominantHue < 160) phenotype = 'verdoso';
      else if (dominantHue < 260) phenotype = 'azulado-gris';
      else if (dominantHue < 340) phenotype = 'violáceo';
    }
    const phenotypeNote = phenotype
      ? `Observación fenotípica educativa: el plumaje tiende a un tono ${phenotype} en la paleta de la foto (verifícalo a la vista — la app no diagnostica).`
      : 'Observación fenotípica: paleta de grises neutros dominante (típico de azul/maille) — verifícalo a la vista.';

    return {
      verdict: verdict + ' ' + phenotypeNote,
      tips,
      metrics: {
        width: meta.width,
        height: meta.height,
        sharpness: Math.round(sharpness),
        exposure: Math.round(mean),
        subjectRatio: Math.round(subjectRatio * 100) / 100,
        dominantHue: Math.round(dominantHue),
      },
    };
  } catch {
    return null;
  }
}
