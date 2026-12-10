// ============================================
// COPILOTO IA — MOTOR PURO DE INTENCIONES (V5 Fase G, P5-1, plan V5 §6.5)
// ============================================
// Detecta la INTENCIÓN de una pregunta en lenguaje natural (ES/EN) sin
// tocar la BD: mapea palabras clave a una lista cerrada de intenciones
// con cobertura real del nicho (resumen del palomar, estado de cría,
// salud, rendimiento de capturas, finanzas). ES FUENTE DE VERDAD y el
// fallback cuando no se detecta nada es UNKNOWN (respuesta honesta que
// ofrece qué puede responder — jamás inventa datos).
//
// DECISIONES DE DISEÑO (todas del plan V5 §6.5/§7.4):
//   1. Puro y sin dependencias: la detección corre en el mismo
//      request del chat (<4 s de presupuesto de aceptación); sin
//      modelo de lenguaje externo la respuesta es DETERMINISTA y
//      siempre trazable a una agregación real de la cuenta.
//   2. La pregunta JAMÁS se persiste (privacidad §7.4): solo el
//      código de intención llega a copilot_queries.
//   3. Empate entre intenciones: gana la de MÁS evidencia (nº de
//      términos encontrados); el desempate es por orden declarativo
//      fijo — determinista y testeable.
// ============================================

import type { CopilotIntent } from '@/generated/prisma/client';

/** Intenciones que el motor sabe responder (pares pregunta→agregación). */
export const COPILOT_INTENTS = [
  'PALOMAR_SUMMARY',
  'BREEDING_STATUS',
  'HEALTH_STATUS',
  'CAPTURE_PERFORMANCE',
  'FINANCES',
  'PHOTO',
  'UNKNOWN',
] as const satisfies readonly CopilotIntent[];

/** Vocabulario por intención (ES + EN, minúsculas, sin acentos). */
const INTENT_KEYWORDS: Record<Exclude<CopilotIntent, 'UNKNOWN'>, string[]> = {  // Resumen general del palomar: «¿cómo va mi palomar?»
  PALOMAR_SUMMARY: [
    'palomar', 'resumen', 'general', 'como va', 'como está', 'como esta',
    'estado general', 'mis palomas', 'cuantas palomas', 'cuántas palomas',
    'cuantos ejemplares', 'cuántos ejemplares',
    'loft', 'summary', 'overview', 'how many pigeons', 'flock',
  ],
  // Estado de cría/reproducción: «¿qué reproducciones tengo activas?»
  BREEDING_STATUS: [
    'cria', 'cría', 'reproduccion', 'reproducción', 'pichones', 'nido',
    'huevos', 'camada', 'pichon', 'breeding', 'eggs', 'chicks', 'clutch',
    'nest', 'saliendo pichones',
  ],
  // Salud: «¿qué tratamientos están en curso?»
  HEALTH_STATUS: [
    'salud', 'tratamiento', 'tratamientos', 'enfermedad', 'medicina',
    'medicamento', 'vacuna', 'protocolo', 'botiquin', 'botiquín',
    'retirada', 'estado de salud', 'enfermo', 'enferma',
    'health', 'treatment', 'medicine', 'vaccine', 'withdrawal',
  ],
  // Rendimiento de capturas: «¿cuál es mi mejor palomo captor?»
  CAPTURE_PERFORMANCE: [
    'captura', 'capturas', 'captor', 'captor', 'mejor palomo', 'ranking',
    'velocidad', 'temporada', 'jornada', 'capturas del mes',
    'capture', 'captures', 'speed', 'season', 'ranking captures',
  ],
  // Finanzas: «¿cuánto he gastado este año?» («gastado» NO contiene
  // «gasto» como subcadena — va explícito para no perder la pregunta
  // de gasto más común del criador)
  FINANCES: [
    'gasto', 'gastos', 'gastado', 'gastada', 'gaste', 'gastamos',
    'cuanto he gastado', 'cuanto gaste', 'cuanto he invertido',
    'ingreso', 'ingresos', 'dinero', 'balance',
    'ganancia', 'perdida', 'pérdida', 'compra', 'venta', 'ventas',
    'finanzas', 'expenses', 'income', 'money', 'profit', 'loss', 'finance',
  ],
  // Foto: «analiza esta foto» (en el chat la respuesta orienta a la
  // herramienta; la valoración completa vive en /api/copilot/photo)
  PHOTO: [
    'foto', 'fotografia', 'fotografía', 'imagen', 'analiza esta foto',
    'analizar foto', 'photo', 'picture', 'image analysis',
  ],
};

/** Cuenta evidencia por intención: nº de términos presentes en la pregunta. */
function scoreIntent(
  normalized: string,
  keywords: string[]
): number {
  let score = 0;
  for (const kw of keywords) {
    if (normalized.includes(kw)) score++;
  }
  return score;
}

/** Normaliza: minúsculas + sin acentos diacríticos (ES) + colapsa espacios. */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Detecta la intención dominante de una pregunta en lenguaje natural.
 * Puro, determinista, sin BD: el mismo texto SIEMPRE produce la misma
 * intención (regla del motor puro de la Fase B aplicada al copiloto).
 * Empate → gana la primera declarada (orden fijo arriba).
 */
export function detectIntent(question: string): CopilotIntent {
  const normalized = normalizeQuestion(question);
  if (normalized.length === 0) return 'UNKNOWN';

  let best: { intent: Exclude<CopilotIntent, 'UNKNOWN'>; score: number } | null =
    null;
  for (const intent of Object.keys(INTENT_KEYWORDS) as Exclude<
    CopilotIntent,
    'UNKNOWN'
  >[]) {
    const score = scoreIntent(normalized, INTENT_KEYWORDS[intent]);
    // Empate estricto: solo reemplaza si supera (primera declarada gana)
    if (score > 0 && (!best || score > best.score)) {
      best = { intent, score };
    }
  }
  return best?.intent ?? 'UNKNOWN';
}

/** Rutas de los íconos de intención (para la UI del chat). */
export const INTENT_LABELS: Record<CopilotIntent, string> = {
  PALOMAR_SUMMARY: 'Resumen del palomar',
  BREEDING_STATUS: 'Estado de cría',
  HEALTH_STATUS: 'Salud y tratamientos',
  CAPTURE_PERFORMANCE: 'Rendimiento de capturas',
  FINANCES: 'Finanzas del palomar',
  PHOTO: 'Análisis de foto',
  UNKNOWN: 'Sin identificar',
};

/**
 * Validación del input de chat (mismo espíritu Zod de las rutas: se
 * valida el TAMAÑO y el carácter textual; la interpretación queda en
 * detectIntent). Longitud máxima 500 — las preguntas de un criador
 * caben de sobra y el límite protege el presupuesto de latencia.
 */
export const COPILOT_QUESTION_MAX_LENGTH = 500;

export function validateQuestion(input: unknown): { ok: boolean; message?: string } {
  if (typeof input !== 'string') {
    return { ok: false, message: 'La pregunta debe ser texto' };
  }
  const trimmed = input.trim();
  if (trimmed.length === 0) {
    return { ok: false, message: 'La pregunta está vacía' };
  }
  if (trimmed.length > COPILOT_QUESTION_MAX_LENGTH) {
    return {
      ok: false,
      message: `Máximo ${COPILOT_QUESTION_MAX_LENGTH} caracteres por pregunta`,
    };
  }
  return { ok: true };
}
