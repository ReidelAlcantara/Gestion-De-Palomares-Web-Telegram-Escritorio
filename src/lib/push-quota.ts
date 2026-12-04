// ============================================
// TRACKER DE CUOTA POR BATCH (sync push) — v4.25.0
// Auditoría 4.24.0, hallazgo N-03 (P2): `liveCounts` se incrementaba
// ANTES de aplicar la operación y NO se revertía cuando la op terminaba
// en `error` o `conflict`. Consecuencia: un create fallido del lote
// consumía cupo fantasma y operaciones VÁLIDAS posteriores del mismo
// batch recibían un `FREE_LIMIT_REACHED` falso.
//
// Este tracker encapsula la reserva/liberación para poder probarla en
// aislamiento (la lógica vivía inline dentro del handler del push):
//   - reserve(op): ¿cupo para un create más? (null = aprobado)
//   - release(op): devuelve el cupo cuando la op NO se aplicó
// La cuenta viva arranca en BD (bajo el candado por usuario) y solo
// suma los creates que terminan `applied`.
// ============================================
import type { FreeTierEntity } from '@/lib/freemium';
import { FREE_TIER_LABELS, FREE_TIER_LIMITS } from '@/lib/freemium';

/** Forma mínima de una op del push que el tracker necesita inspeccionar. */
export interface QuotaOp {
  action: string;
  entity: string;
}

/** Mapa entidad → conteo vivo (plural del push → singular de freemium). */
export type LiveCounts = Map<FreeTierEntity, number>;

export class BatchQuotaTracker {
  constructor(
    private readonly isPremiumUser: boolean,
    private readonly liveCounts: LiveCounts,
    /** Mapa plural-del-push → singular-de-freemium (PUSH_QUOTA_ENTITIES). */
    private readonly entityMap: Partial<Record<string, FreeTierEntity>>
  ) {}

  /**
   * ¿Cupo para un create más? Devuelve null (aprobado, cupo reservado)
   * o el mensaje de error para el resultado de la op.
   */
  reserve(op: QuotaOp): string | null {
    if (this.isPremiumUser || op.action !== 'create') return null;
    const entity = this.entityMap[op.entity];
    if (!entity) return null;
    const limit = FREE_TIER_LIMITS[entity];
    const current = this.liveCounts.get(entity) ?? 0;
    if (current < limit) {
      this.liveCounts.set(entity, current + 1);
      return null;
    }
    return (
      `Límite del plan Free alcanzado: ${limit} ${FREE_TIER_LABELS[entity]}. ` +
      'Pasa a Pro para crear registros ilimitados.'
    );
  }

  /**
   * v4.25.0 (N-03): libera el cupo reservado cuando la op NO se aplicó
   * (`error` de validación o `conflict` stale-write). Sin esto, el fallo
   * consumía cupo fantasma y las ops válidas siguientes del MISMO batch
   * podían recibir un rechazo falso.
   */
  release(op: QuotaOp): void {
    if (this.isPremiumUser || op.action !== 'create') return;
    const entity = this.entityMap[op.entity];
    if (!entity) return;
    const current = this.liveCounts.get(entity) ?? 0;
    if (current > 0) this.liveCounts.set(entity, current - 1);
  }
}
