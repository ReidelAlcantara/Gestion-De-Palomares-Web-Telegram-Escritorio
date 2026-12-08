// ============================================
// STOCK DE MEDICAMENTOS (V5 Fase C, P2-3, plan V5 §6.2)
// ============================================
// Inventario de frascos y sobres con vencimiento. El CONSUMO se deriva de
// los tratamientos: al crear un tratamiento se descuenta 1 unidad del
// lote más próximo a vencer que coincida por medicamento (convención
// documentada en el modelo MedicationStock: un curso de tratamiento
// consume un frasco/sobre — el criador ajusta la cantidad a mano si su
// formato difiere). Escribir el consumo DENTRO de la misma transacción
// que crea el tratamiento garantiza que no se pierdan descuentos si el
// resto de la operación falla.
// ============================================
import type { Prisma } from '@/generated/prisma/client';

type TxLike = Prisma.TransactionClient;

// ============================================
// Presentaciones válidas (lista cerrada documentada en el modelo)
// ============================================
export const STOCK_PRESENTATIONS = ['FRASCO', 'SOBRE', 'TABLETA', 'OTRO'] as const;
export type StockPresentation = (typeof STOCK_PRESENTATIONS)[number];

export function isStockPresentation(value: unknown): value is StockPresentation {
  return typeof value === 'string' && (STOCK_PRESENTATIONS as readonly string[]).includes(value);
}

// ============================================
// Consumo derivado (dentro de la tx del tratamiento)
// ============================================
/**
 * Descuenta 1 unidad del lote vigente que case con el medicamento del
 * tratamiento (mismo userId, sin tumba, con existencias; el más próximo
 * a vencer primero — FEFO). Sin lote que case: no consume nada (el
 * stock del botiquín es opcional por medicamento). Nunca baja de 0.
 *
 * IMPORTANTE: se llama con el cliente transaccional de la CREACIÓN del
 * tratamiento (POST REST y sync push) — el consumo confirma o revierte
 * junto con el tratamiento.
 */
export async function consumeStockOnTreatment(
  tx: TxLike,
  userId: string,
  medication: string,
): Promise<{ consumed: boolean; stockId?: string }> {
  if (!medication?.trim()) return { consumed: false };
  // FEFO: caducan primero. expiryDate null = sin fecha → al final.
  const lot = await tx.medicationStock.findFirst({
    where: {
      userId,
      deletedAt: null,
      quantity: { gt: 0 },
      medication: { equals: medication.trim(), mode: 'insensitive' },
    },
    orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
    select: { id: true, quantity: true },
  });
  if (!lot) return { consumed: false };
  await tx.medicationStock.update({
    where: { id: lot.id },
    data: { quantity: { decrement: 1 } },
  });
  return { consumed: true, stockId: lot.id };
}
