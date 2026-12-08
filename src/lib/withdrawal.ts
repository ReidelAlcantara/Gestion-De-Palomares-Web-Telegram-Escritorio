// ============================================
// CONSULTA DEL MOTOR DE RETIRADA (V5 Fase C, P2-2, plan V5 §6.2)
// ============================================
// El NÚCLEO PURO de la retirada (ventana, fusión y compuerta) vive en
// withdrawal-core.ts (cliente-seguro); este archivo agrega la capa de
// CONSULTA sobre la base de datos y re-exporta el núcleo para que el
// servidor importe desde un solo lugar (compatibilidad de imports).
//
// Capa de consulta: withdrawalSources + withdrawalStatusForPigeons
// resuelven el estado por ejemplar leyendo treatments (incluye isAllLoft:
// un tratamiento de todo el palomar cubre a todos los ejemplares del
// usuario que estaban activos al momento de su registro).
// ============================================
import { db } from '@/lib/db';
import type { Prisma, PrismaClient } from '@/generated/prisma/client';

// Re-export del núcleo puro: los consumidores del servidor (rutas y sync
// push) importan desde '@/lib/withdrawal' — un solo punto de entrada.
export {
  MAX_WITHDRAWAL_DAYS,
  resolveWithdrawalFor,
  computeWithdrawalUntil,
  isWithdrawalActive,
  emptyWithdrawalStatus,
  mergeWithdrawal,
  assertNoWithdrawal,
} from '@/lib/withdrawal-core';
export type {
  WithdrawalSource,
  WithdrawalStatus,
  WithdrawalBlockedPigeon,
  WithdrawalGateResult,
} from '@/lib/withdrawal-core';

import { computeWithdrawalUntil, emptyWithdrawalStatus, mergeWithdrawal } from '@/lib/withdrawal-core';
import type { WithdrawalSource, WithdrawalStatus } from '@/lib/withdrawal-core';
/** Cliente Prisma (db o cliente transaccional). */
type TxLike = Prisma.TransactionClient;

/**
 * Tratamientos del usuario que pueden generar retirada, con sus
 * ejemplares (espejo de WithdrawalSource). Devuelve también los que
 * aún no empiezan (programados): su ventana futura bloquea igual.
 */
async function withdrawalSources(
  userId: string,
  client: TxLike | PrismaClient = db,
): Promise<WithdrawalSource[]> {
  const rows = await client.treatment.findMany({
    where: {
      userId,
      deletedAt: null,
      withdrawalDays: { gt: 0 },
    },
    select: {
      medication: true,
      disease: true,
      startDate: true,
      endDate: true,
      withdrawalDays: true,
      withdrawalUntil: true,
      isAllLoft: true,
      treatmentPigeons: { select: { pigeonId: true } },
    },
  });
  return rows.map((r) => ({
    medication: r.medication,
    disease: r.disease,
    startDate: r.startDate,
    endDate: r.endDate,
    withdrawalDays: r.withdrawalDays,
    withdrawalUntil: r.withdrawalUntil,
    isAllLoft: r.isAllLoft,
    pigeonIds: r.treatmentPigeons.map((tp) => tp.pigeonId),
  }));
}

/**
 * Estado de retirada por ejemplar (mapa por id) para la UI y el «aviso
 * al inscribir»: usa la MISMA fusión de ventanas que la compuerta, así
 * el criador ve en el perfil exactamente lo que bloquearía su torneo.
 */
export async function withdrawalStatusForPigeons(
  userId: string,
  pigeonIds: string[],
  at: Date = new Date(),
  client: TxLike | PrismaClient = db,
): Promise<Map<string, WithdrawalStatus>> {
  const result = new Map<string, WithdrawalStatus>();
  for (const id of pigeonIds) result.set(id, emptyWithdrawalStatus());
  if (pigeonIds.length === 0) return result;

  const sources = await withdrawalSources(userId, client);
  for (const pigeonId of pigeonIds) {
    const own = sources.filter(
      (s) => s.isAllLoft || (Array.isArray(s.pigeonIds) && s.pigeonIds.includes(pigeonId)),
    );
    result.set(pigeonId, mergeWithdrawal(own, at));
  }
  return result;
}

/**
 * Estado de retirada por ejemplar con recálculo defensivo de la ventana:
 * si un tratamiento v4 antiguo carece de withdrawalUntil (columna nueva
 * con null) pero sí registra withdrawalDays, se recalcula en memoria.
 * La persistencia la mantiene la creación de tratamientos (4.29+).
 */
export async function withdrawalStatusForPigeonsDefensive(
  userId: string,
  pigeonIds: string[],
  at: Date = new Date(),
  client: TxLike | PrismaClient = db,
): Promise<Map<string, WithdrawalStatus>> {
  const result = new Map<string, WithdrawalStatus>();
  for (const id of pigeonIds) result.set(id, emptyWithdrawalStatus());
  if (pigeonIds.length === 0) return result;

  const sources = await withdrawalSources(userId, client).then((rows) =>
    rows.map((s) => ({
      ...s,
      withdrawalUntil: s.withdrawalUntil ?? computeWithdrawalUntil(s.endDate, s.withdrawalDays),
    })),
  );
  for (const pigeonId of pigeonIds) {
    const own = sources.filter(
      (s) => s.isAllLoft || (Array.isArray(s.pigeonIds) && s.pigeonIds.includes(pigeonId)),
    );
    result.set(pigeonId, mergeWithdrawal(own, at));
  }
  return result;
}
