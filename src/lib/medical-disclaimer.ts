// ============================================
// DISCLAIMER VETERINARIO DEL CATÁLOGO MÉDICO
// (fuente única — plan fase 4 §B2, ítem 4, v4.22.0)
// ============================================
// v4.9.0 (PG-26) introdujo el aviso dos veces y por separado: el texto
// visible del formulario y el campo `disclaimer` del contrato de
// /api/treatments/medical-knowledge (con redacciones que divergían). El
// informe §7 (ítem 4) exige que el aviso no dependa de que el consumidor
// recuerde pintarlo — v4.22.0 lo consolida en UNA sola constante:
// el endpoint la sirve (cualquier consumidor del catálogo recibe el aviso
// por contrato) y AddTreatmentForm la usa como respaldo local cuando el
// endpoint no está disponible (offline) — la app nunca muestra un texto
// divergente del contrato.
export const MEDICAL_DISCLAIMER =
  'El catálogo de enfermedades y medicamentos es orientativo para criadores: no sustituye el diagnóstico ni la prescripción de un veterinario. Ante signos clínicos, consulta a un especialista antes de medicar.';

/**
 * Decide el texto del aviso: el del servidor cuando llega válido (fuente
 * única), el de respaldo local en cualquier otro caso (offline, respuesta
 * sin campo, campo vacío o de otro tipo). Extraída como función PURA para
 * testear la decisión de AddTreatmentForm sin montar el formulario.
 */
export function resolveMedicalDisclaimer(serverText: unknown): string {
  // typeof string + trim: un disclaimer que llegue vacío o de otro tipo
  // NO debe silenciar el aviso — el respaldo gana (fail-safe del aviso:
  // es orientativo, pero jamás desaparece).
  return typeof serverText === 'string' && serverText.trim().length > 0
    ? serverText
    : MEDICAL_DISCLAIMER;
}
