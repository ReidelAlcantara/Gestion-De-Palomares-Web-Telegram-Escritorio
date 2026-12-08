// ============================================
// NÚCLEO PURO DEL MOTOR DE RETIRADA (V5 Fase C, P2-2, plan V5 §6.2)
// ============================================
// La pieza de salud que todo organizador de torneos exige: un ejemplar
// medicado con retirada NO puede competir durante su ventana (fin del
// tratamiento + días de retirada). Regla nueva absoluta del plan V5:
// «la retirada se aplica en la inscripción de torneos (pilar P4) y su
// incumplimiento se avisa, se registra y es visible».
//
// Este archivo es CLIENTE-SEGURO (sin import de db): lo consumen el
// servidor (withdrawal.ts lo re-exporta) y el espejo offline (adapters)
// — una sola fuente de verdad de la fórmula de la ventana.
// ============================================
import { withdrawalDaysFor } from '@/lib/vademecum';

/** Tope de días de retirada aceptables por tratamiento (sanea el input). */
export const MAX_WITHDRAWAL_DAYS = 90;

/**
 * Resuelve la retirada de un tratamiento NUEVO:
 *   - input explícito del usuario (0–90) → manda (su federación),
 *   - sin input → default del vademécum (withdrawalDaysFor),
 *   - sin ficha en el vademécum → 0 (medicamento libre, sin retirada).
 * Devuelve la dupla lista para persistir: snapshot de días + ventana.
 * Compartido por el POST REST y el sync push (misma regla en los dos
 * caminos de creación — paridad de contrato del motor offline).
 */
export function resolveWithdrawalFor(
  medication: string,
  endDate: Date,
  inputDays?: unknown,
): { withdrawalDays: number; withdrawalUntil: Date | null } {
  const explicit =
    typeof inputDays === 'number' && Number.isFinite(inputDays)
      ? Math.floor(inputDays)
      : typeof inputDays === 'string' && inputDays.trim() !== ''
        ? Number.parseInt(inputDays, 10)
        : NaN;
  const days = Number.isFinite(explicit)
    ? Math.min(Math.max(explicit, 0), MAX_WITHDRAWAL_DAYS)
    : withdrawalDaysFor(medication);
  return {
    withdrawalDays: days,
    withdrawalUntil: computeWithdrawalUntil(endDate, days),
  };
}

/**
 * Fin de la ventana de retirada: endDate + withdrawalDays (a mediodía
 * UTC para que «hasta el día X» incluya todo el día X). null si no hay
 * retirada (0 días) — la mayoría de consultas filtran con este campo.
 */
export function computeWithdrawalUntil(endDate: Date, withdrawalDays: number): Date | null {
  if (!Number.isFinite(withdrawalDays) || withdrawalDays <= 0) return null;
  const until = new Date(endDate.getTime());
  until.setUTCDate(until.getUTCDate() + Math.floor(withdrawalDays));
  // Mediodía UTC del día de liberación: el ejemplar vuelve a estar
  // disponible durante TODO ese día (la federación cuenta días, no horas).
  until.setUTCHours(12, 0, 0, 0);
  return until;
}

/** ¿La ventana sigue activa en la fecha dada? (libera al vencer) */
export function isWithdrawalActive(withdrawalUntil: Date | null, at: Date): boolean {
  // `!= null` cubre TAMBIÉN undefined: consumidores del contrato pueden
  // pasar el campo ausente (filas de espejo v4 / mocks) — un guard
  // estricto con `!== null` dejaba pasar `undefined` y moría en
  // .getTime() (lo cazó el test del GET de tratamientos).
  return withdrawalUntil != null && at.getTime() < withdrawalUntil.getTime();
}

export interface WithdrawalSource {
  medication: string;
  disease: string;
  startDate: Date;
  endDate: Date;
  withdrawalDays: number;
  withdrawalUntil: Date | null;
  isAllLoft: boolean;
  pigeonIds?: string[];
}

export interface WithdrawalStatus {
  inWithdrawal: boolean;
  until: Date | null;
  daysRemaining: number;
  medication: string | null;
  disease: string | null;
}

/** Estado vacío (sin retirada): el default de la consulta por ejemplar. */
export function emptyWithdrawalStatus(): WithdrawalStatus {
  return { inWithdrawal: false, until: null, daysRemaining: 0, medication: null, disease: null };
}

/**
 * Fusiona varias fuentes de retirada de un MISMO ejemplar y devuelve el
 * estado agregado: manda la ventana MÁS LEJANA (la que mantiene al
 * ejemplar fuera de competición más tiempo) y se informa con su
 * medicamento/enfermedad. Días restantes = ceil((until - at) / día)
 * redondeado hacia arriba (un día empezado cuenta entero).
 */
export function mergeWithdrawal(sources: WithdrawalSource[], at: Date): WithdrawalStatus {
  const status = emptyWithdrawalStatus();
  for (const s of sources) {
    if (!isWithdrawalActive(s.withdrawalUntil, at)) continue;
    if (!status.until || s.withdrawalUntil!.getTime() > status.until.getTime()) {
      status.until = s.withdrawalUntil;
      status.medication = s.medication;
      status.disease = s.disease;
      status.inWithdrawal = true;
    }
  }
  if (status.inWithdrawal && status.until) {
    status.daysRemaining = Math.max(
      1,
      Math.ceil((status.until.getTime() - at.getTime()) / 86_400_000),
    );
  }
  return status;
}

// ============================================
// COMPUERTA DE INSCRIPCIÓN (gate)
// ============================================
// Semántica de bloqueo para una inscripción con fecha `targetDate`:
// el ejemplar está bloqueado si EXISTE (o existirá) una ventana de
// retirada que cubra la fecha del evento:
//   startDate <= targetDate  AND  withdrawalUntil > targetDate
// (tratamientos ya aplicados o programados: ambos cierran la puerta a
// competir ese día). Un tratamiento con retirada 0 nunca bloquea.

export interface WithdrawalBlockedPigeon {
  pigeonId: string;
  until: string; // ISO de la ventana que bloquea (explicación del bloqueo)
  medication: string;
  disease: string;
}

export interface WithdrawalGateResult {
  /** true si ALGÚN ejemplar queda bloqueado para esa fecha. */
  blocked: boolean;
  blockedPigeons: WithdrawalBlockedPigeon[];
}

/**
 * GATE — comprueba que NINGUNO de los ejemplares esté en retirada para
 * la fecha objetivo. Fase D/E llamará esta función dentro de la
 * transacción de la inscripción y convertirá `blocked` en rechazo
 * con aviso al usuario. Es PURA sobre las fuentes dadas: las pruebas
 * de la Fase C la ejercitan directamente (criterio «bloquea (pruebas)»).
 */
export function assertNoWithdrawal(
  sources: WithdrawalSource[],
  pigeonIds: string[],
  targetDate: Date,
): WithdrawalGateResult {
  const blocked: WithdrawalBlockedPigeon[] = [];
  for (const pigeonId of pigeonIds) {
    // Ventanas que aplican a ESTE ejemplar: tratamientos específicos
    // (pigeonIds lo incluye) o de todo el palomar (isAllLoft).
    const forThisPigeon = sources.filter(
      (s) =>
        s.isAllLoft ||
        (Array.isArray(s.pigeonIds) && s.pigeonIds.includes(pigeonId)),
    );
    for (const s of forThisPigeon) {
      const coversDate =
        s.startDate.getTime() <= targetDate.getTime() &&
        isWithdrawalActive(s.withdrawalUntil, targetDate);
      if (coversDate) {
        blocked.push({
          pigeonId,
          until: s.withdrawalUntil!.toISOString(),
          medication: s.medication,
          disease: s.disease,
        });
        break; // basta el primer bloqueo por ejemplar (informamos la causa)
      }
    }
  }
  return { blocked: blocked.length > 0, blockedPigeons: blocked };
}
