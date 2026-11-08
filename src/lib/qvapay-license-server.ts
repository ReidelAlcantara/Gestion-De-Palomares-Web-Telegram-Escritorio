// ============================================
// LICENCIA POR PAGO QVAPAY (server-only) - PalomaGest (Fase 4)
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
// (riesgo R9); este módulo solo toca la BD con el patrón idempotente
// probado del webhook de Telegram Stars.
// ============================================
import { randomInt } from 'crypto';
import { db } from '@/lib/db';
import { PRO_LICENSE_DAYS } from '@/lib/qvapay';

/** Clave de idempotencia global de un cargo QvaPay (License.notes). */
export function qvaPayChargeNotes(transactionUuid: string): string {
  return `qvapay_charge:${transactionUuid}`;
}

/**
 * ¿Este cargo ya activó una licencia? Búsqueda GLOBAL por notes: el
 * transaction_uuid es único en QvaPay, así que el mismo pago llegando
 * dos veces (reintento del webhook + consulta de estado, o el cargo
 * referenciado desde otra cuenta) jamás activa doble.
 */
export async function isQvaPayChargeProcessed(transactionUuid: string): Promise<boolean> {
  const found = await db.license.findFirst({
    where: { notes: qvaPayChargeNotes(transactionUuid) },
    select: { id: true },
  });
  return !!found;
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
 * Devuelve la fecha de vencimiento resultante (para responder a la
 * UI) o null si no se pudo leer.
 *
 * OJO: el chequeo de idempotencia NO está aquí dentro (las dos rutas
 * lo hacen ANTES con isQvaPayChargeProcessed para poder responder 2xx
 * rápido a QvaPay sin re-activar en reintentos).
 */
export async function activateQvaPayLicense(
  userId: string,
  transactionUuid: string
): Promise<Date | null> {
  const notes = qvaPayChargeNotes(transactionUuid);

  const existingLicense = await db.license.findFirst({ where: { userId } });

  if (existingLicense) {
    const base =
      existingLicense.expiresAt > new Date() ? existingLicense.expiresAt : new Date();
    const expiresAt = new Date(base);
    expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);

    await db.license.update({
      where: { id: existingLicense.id },
      data: {
        type: 'QVAPAY',
        isActive: true,
        activatedAt: new Date(),
        expiresAt,
        notes,
      },
    });
    return expiresAt;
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

  await db.license.create({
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
  return expiresAt;

  // Marcar solicitudes manuales pendientes como aprobadas: se hace en
  // cada ruta tras activar (ver webhook/status) — intencionalmente
  // fuera de esta función para mantenerla enfocada en la licencia.
}

/** Aprueba las solicitudes manuales pendientes tras un pago online. */
export async function approvePendingManualRequests(userId: string): Promise<void> {
  // El pago online supersede la solicitud manual si el usuario hizo ambas
  await db.licenseRequest.updateMany({
    where: { userId, status: 'PENDING' },
    data: { status: 'APPROVED' },
  });
}
