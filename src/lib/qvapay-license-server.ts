// ============================================
// LICENCIA POR PAGO QVAPAY (server-only) - PalomaGest (Fase 4 + F5)
// ============================================
// Activación idempotente de la licencia Pro por un pago QvaPay,
// compartida por las DOS vías de entrega del producto (doc oficial
// §Cobros: "entrega el producto únicamente cuando llegue el webhook
// firmado o cuando tu servidor consulte la factura"):
//   1. /api/webhooks/qvapay            (vía principal — webhook firmado)
//   2. /api/license/qvapay-payment/status (respaldo — consulta
//      servidor-a-servidor de la factura con credenciales de App)
//
// El acceso a la API de QvaPay queda aislado en src/lib/qvapay.ts
// (riesgo R9); este módulo solo toca la BD.
//
// IDEMPOTENCIA (F5, dos capas):
//   1. licenses.notes = 'qvapay_charge:<uuid>' (F4): fast-path de
//      lectura para responder 2xx rápido a reintentos del webhook.
//      DEBILIDAD conocida: la factura siguiente SOBRESCRIBE notes.
//   2. Tabla qvapay_charges (F5, autoritativa): cada uuid se RECLAMA
//      una sola vez (unique constraint decide la carrera). Cierra el
//      caso límite de dos facturas + reintento tardío (deuda F4).
//
// P1-9 (auditoría 2026-11-10, T-1b): la MISMA tabla reclama también
// los cargos de Telegram Stars, con la clave prefijada `stars:<id>`.
// Antes la idempotencia de Stars dependía SOLO de licenses.notes — un
// segundo pago (o cualquier activación que sobrescribiera notes)
// dejaba sin llave al primero y un reintento tardío del webhook
// re-extendía +1 año duplicado (exactamente la deuda F4, pero en el
// canal Stars). El reclamo atómico es la autoridad; notes queda como
// trazabilidad legible.
// ============================================
import { randomInt, randomUUID } from 'crypto';
import { db } from '@/lib/db';
import { PRO_LICENSE_DAYS } from '@/lib/qvapay';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';

/** Clave de idempotencia de un cargo QvaPay (License.notes). */
export function qvaPayChargeNotes(transactionUuid: string): string {
  return `qvapay_charge:${transactionUuid}`;
}

/**
 * ¿Este cargo ya activó una licencia? Búsqueda GLOBAL por notes: el
 * transaction_uuid es único en QvaPay, así que el mismo pago llegando
 * dos veces (reintento del webhook + consulta de estado, o el cargo
 * referenciado desde otra cuenta) jamás activa doble. Es el fast-path
 * de lectura (F4); la garantía fuerte la da claimQvaPayCharge (F5).
 */
export async function isQvaPayChargeProcessed(transactionUuid: string): Promise<boolean> {
  const found = await db.license.findFirst({
    where: { notes: qvaPayChargeNotes(transactionUuid) },
    select: { id: true },
  });
  if (found) return true;
  // Cargos procesados con la tabla de F5 (notes pudo ser sobreescrito
  // por una factura posterior — el caso límite de la deuda de F4)
  const claimed = await db.qvaPayCharge.findUnique({
    where: { transactionUuid },
    select: { id: true },
  });
  return !!claimed;
}

/**
 * Reclama UNA VEZ una clave de cargo (INSERT con unique constraint en
 * transactionUuid). Solo la primera carrera gana; las demás reciben
 * false. Usada por QvaPay (uuid tal cual) y por Stars (prefijo stars:).
 * v4.3.14: usa ON CONFLICT DO NOTHING — sin excepciones, sin abortos
 * de transacción (mismo criterio que claimChargeOnceTx).
 */
async function claimChargeOnce(claimKey: string, userId: string, importe?: ClaimImporte): Promise<boolean> {
  return claimChargeOnceTx(db as ClaimTxClient, claimKey, userId, importe);
}

/**
 * v4.3.13 (P0-2): variante con cliente de transacción — el reclamo
 * vive DENTRO de la $transaction del grant, así el claim revierte con
 * el grant si algo falla (atomicidad claim+licencia en un solo paso).
 * v4.3.14 (P0-2 salvedad, 3ª verificación externa): el INSERT se hace
 * ahora con `ON CONFLICT DO NOTHING` vía $executeRaw — el INSERT
 * normal de Prisma, al chocar con el unique constraint, ABORTA la
 * transacción de PostgreSQL ("current transaction is aborted") y la
 * consulta posterior de la rama "ya reclamado" lanzaba 500. Con ON
 * CONFLICT DO NOTHING la sentencia NO falla: devuelve 0 filas (ya
 * reclamado) o 1 (reclamado ahora), y la tx sigue viva para leer la
 * expiración vigente y devolverla sin extender.
 *
 * v4.3.19 (P0-2, 5ª verificación externa): el SQL usaba columnas
 * snake_case inexistentes (`transaction_uuid`, `user_id`, `created_at`)
 * sobre la tabla real camelCase de la migración (SQLSTATE 42703) y
 * omitía `"id"` (TEXT NOT NULL sin DEFAULT de BD — el cuid() de
 * Prisma es default del CLIENTE, no de la base; SQLSTATE 23502). El
 * claim NO podía persistir: el pago se cobraba y la licencia jamás
 * se entregaba. Corregido: identificadores camelCase entre comillas,
 * `"id"` generado con randomUUID() en la app y ON CONFLICT sobre
 * "transactionUuid" (el índice unique real). Cubierto por
 * qvapay-claim-sql.test.ts, que valida el SQL contra la migración.
 */
export type ClaimTxClient = Pick<typeof db, 'qvaPayCharge' | 'license'> & {
  $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<number>;
};

/**
 * v4.23.0 (plan §7-F9, contabilidad): importe y moneda congelados al
 * momento del cobro. `importe` llega YA VALIDADO por el canal (el
 * webhook QvaPay y la consulta de factura comprueban amount == 4 qUSD;
 * el webhook de Stars comprueba total_amount == 200 XTR) — aquí no se
 * vuelve a validar, se registra tal cual para el cierre fiscal. Opcional:
 * los reclamos de tests y los históricos pueden omitirlo (NULL).
 */
export interface ClaimImporte {
  importe?: number;
  moneda?: 'QUSD' | 'STARS';
}

export async function claimChargeOnceTx(
  tx: ClaimTxClient,
  claimKey: string,
  userId: string,
  { importe, moneda }: ClaimImporte = {}
): Promise<boolean> {
  const inserted = await tx.$executeRaw`
    INSERT INTO "qvapay_charges" ("id", "transactionUuid", "userId", "importe", "moneda", "createdAt")
    VALUES (${randomUUID()}, ${claimKey}, ${userId}, ${importe ?? null}, ${moneda ?? null}, NOW())
    ON CONFLICT ("transactionUuid") DO NOTHING
  `;
  // 1 fila insertada → reclamo ganado; 0 → ya estaba reclamado
  return inserted === 1;
}

/** Clave de reclamo de un cargo Stars en la tabla de cargos (T-1b). */
export function starsChargeClaimKey(chargeId: string): string {
  return `stars:${chargeId}`;
}

/**
 * Reclama atómicamente un cargo de Telegram Stars (P1-9). El
 * telegram_payment_charge_id es único por pago, igual que el
 * transaction_uuid de QvaPay — el unique constraint de la tabla
 * decide la carrera webhook-reintento sin depender de notes.
 */
export async function claimStarsCharge(
  chargeId: string,
  userId: string,
  importe?: ClaimImporte
): Promise<boolean> {
  return claimChargeOnce(starsChargeClaimKey(chargeId), userId, importe);
}

/**
 * ¿Este cargo Stars ya fue procesado? Ruta legible para el webhook:
 * primero el reclamo atómico (autoridad) y, como respaldo, el rastro
 * histórico en licenses.notes (pagos procesados ANTES de P1-9, cuyo
 * reclamo no existe en la tabla — un reintento tardío de esos cargos
 * no debe re-extender).
 */
export async function isStarsChargeProcessed(chargeId: string): Promise<boolean> {
  const legacyNote = await db.license.findFirst({
    where: { notes: `stars_charge:${chargeId}` },
    select: { id: true },
  });
  if (legacyNote) return true;
  const claimed = await db.qvaPayCharge.findUnique({
    where: { transactionUuid: starsChargeClaimKey(chargeId) },
    select: { id: true },
  });
  return !!claimed;
}

/**
 * Reclama el cargo ATÓMICAMENTE para su primera vía de entrega
 * (webhook o consulta de estado). Un INSERT con unique constraint
 * en transactionUuid: solo una de las carreras concurrentes gana;
 * las demás reciben false y NO extienden la licencia.
 *
 * F5 — cierre de la deuda técnica de F4: aunque licenses.notes ya no
 * referencie este uuid (sobreescrito por una factura posterior), el
 * reclamo sigue fallando → el reintento tardío del webhook no puede
 * re-extender un año extra.
 */
export async function claimQvaPayCharge(
  transactionUuid: string,
  userId: string,
  importe?: ClaimImporte
): Promise<boolean> {
  return claimChargeOnce(transactionUuid, userId, importe);
}

/**
 * Activa (o renueva) la licencia Pro de 1 año por un pago QvaPay.
 * Espejo del activateLicense del webhook de Telegram (patrón Stars
 * probado en producción) con las mejoras del plan (§7-F4):
 *  - type: 'QVAPAY'
 *  - notes: 'qvapay_charge:<transaction_uuid>' (idempotencia)
 *  - herencia de extensión: si la licencia aún no vence, el año nuevo
 *    se suma DESDE expiresAt (renovación temprana sin perder días);
 *    si ya venció, desde hoy.
 *
 * F5 — el reclamo (qvapay_charges) es lo PRIMERO que se hace: si el
 * cargo ya fue reclamado (reintento, carrera con la otra vía, o notes
 * sobreescrito por una factura posterior), NO se extiende y se
 * devuelve la expiración VIGENTE (el pago ya surtió efecto antes).
 *
 * Devuelve la fecha de vencimiento resultante (para responder a la
 * UI) o null si no se pudo leer.
 */
export async function activateQvaPayLicense(
  userId: string,
  transactionUuid: string,
  // v4.23.0 (F9): el importe validado del canal queda registrado en el
  // reclamo para la contabilidad; opcional por retrocompatibilidad con
  // tests y llamadas sin dato.
  { importe, moneda }: ClaimImporte = {}
): Promise<Date | null> {
  // v4.3.13 (P0-2, verificación externa 2026-11-24): reclamo y grant
  // en la MISMA transacción. Antes el claim (INSERT con unique) vivía
  // FUERA: un crash del proceso entre claim y licencia, o un fallo del
  // delete de compensación, dejaba el pago "procesado" sin licencia.
  // Ahora: si el grant revierte, el claim revierte CON él (atomicidad
  // real); la carrera webhook-vs-status la sigue decidiendo el unique
  // constraint del INSERT dentro de la transacción.
  const notes = qvaPayChargeNotes(transactionUuid);
  let granted: Date | null | undefined;

  try {
    await db.$transaction(async (tx) => {
      // ── Reclamo atómico (F5) DENTRO de la transacción ──
      const claimed = await claimChargeOnceTx(tx, transactionUuid, userId, { importe, moneda });
      if (!claimed) {
        // Ya reclamado antes: devolver la expiración VIGENTE sin tocar
        // nada (el pago ya surtió efecto en su momento).
        const current = await tx.license.findFirst({
          where: { userId },
          orderBy: { expiresAt: 'desc' },
          select: { expiresAt: true },
        });
        granted = current?.expiresAt ?? null;
        return;
      }

      const existingLicense = await tx.license.findFirst({
        where: { userId },
        orderBy: { expiresAt: 'desc' }, // la más vigente
      });

      if (existingLicense) {
        const base =
          existingLicense.expiresAt > new Date() ? existingLicense.expiresAt : new Date();
        const expiresAt = new Date(base);
        expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);

        await tx.license.update({
          where: { id: existingLicense.id },
          data: {
            type: 'QVAPAY',
            isActive: true,
            activatedAt: new Date(),
            expiresAt,
            notes,
          },
        });
        granted = expiresAt;
        return;
      }

      // Clave generada con PRNG criptográfico (mismo formato que Stars:
      // XXXX-XXXX-XXXX-XXXX)
      const randomKey = Array.from({ length: 16 }, () =>
        randomInt(0, 32).toString(32).padStart(1, '0')
      )
        .join('')
        .slice(0, 16)
        .replace(/(.{4})(?=.)/g, '$1-')
        .toUpperCase();

      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);

      await tx.license.create({
        data: {
          userId,
          licenseKey: randomKey,
          type: 'QVAPAY',
          isActive: true,
          activatedAt: new Date(),
          expiresAt,
          notes,
        },
      });
      granted = expiresAt;
    });
  } finally {
    // P0-C3: el usuario ya es Pro (o la transacción confirmó) → fuera
    // de la caché del guard de escrituras. Se ejecuta SIEMPRE que la
    // transacción terminó (éxito o no) — si falló, el claim revirtió
    // y el reintento podrá otorgar; la caché no debe quedarse vieja.
    invalidateLicenseGuardCache(userId);
  }

  return granted ?? null;
}

/** Aprueba las solicitudes manuales pendientes tras un pago online. */
export async function approvePendingManualRequests(userId: string): Promise<void> {
  // El pago online supersede la solicitud manual si el usuario hizo ambas
  await db.licenseRequest.updateMany({
    where: { userId, status: 'PENDING' },
    data: { status: 'APPROVED' },
  });
}
