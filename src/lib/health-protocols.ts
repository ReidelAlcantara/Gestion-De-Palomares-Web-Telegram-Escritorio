// ============================================
// CALENDARIO SANITARIO ANUAL (V5 Fase C, P2-1, plan V5 §6.2)
// ============================================
// Protocolos preventivos recurrentes (vacunación anual, desparasitación
// pre-temporada, ciclos contra tricomoniasis): una plantilla con fecha
// ancla + periodicidad. Esta lib calcula las OCURRENCIAS y materializa
// los RECORDATORIOS como Notification (HEALTH_PROTOCOL) con scheduledAt
// futuro — el MISMO pipeline del bot (cron de GitHub cada 15 min →
// /api/notifications/process-pending) los entrega en la fecha. Así el
// criterio de la Fase C «calendario genera recordatorios en el bot
// existente» se cumple SIN infraestructura nueva (Vercel Hobby ya
// agota sus 2 crons en snapshot y recompute).
//
// Idempotencia (fundamental: el tick corre cada 15 min): cada ocurrencia
// se identifica con relatedId = `protocol:{id}:{YYYY-MM-DD}`; antes de
// crear se comprueba que NO exista ya una Notification con esa clave
// (ni PENDING ni SENT) — replays y solapamientos de ciclo no duplican.
// ============================================
import { db } from '@/lib/db';

// ============================================
// NÚCLEO PURO: ocurrencias de un protocolo
// ============================================

/**
 * Ocurrencias de la plantilla en la ventana pedida: anchor + k·interval
 * (k >= 0) dentro de [from, from + horizonDays]. La ventana mira al
 * FUTURO desde `from` (con margen hacia atrás de 1 día para que el tick
 * de 15 min materialice el recordatorio del día aunque el ciclo corra
 * justo después de medianoche).
 */
export function computeOccurrences(
  anchor: Date,
  intervalDays: number,
  from: Date,
  horizonDays: number,
  lookBackMs: number = 86_400_000,
): Date[] {
  const safeInterval = Math.max(1, Math.floor(intervalDays));
  const windowStart = from.getTime() - lookBackMs;
  const windowEnd = from.getTime() + Math.max(0, horizonDays) * 86_400_000;
  const occurrences: Date[] = [];
  // El ancla puede estar en el pasado lejano (protocolo anual empezado
  // hace años): el primer k relevante se DERIVA dividiendo el elapsed,
  // no iterando desde cero (protocolos de 30 días con ancla de 2024
  // necesitarían ~30 iteraciones inútiles).
  const elapsed = windowStart - anchor.getTime();
  let k = elapsed > 0 ? Math.floor(elapsed / (safeInterval * 86_400_000)) : 0;
  for (;;) {
    const t = anchor.getTime() + k * safeInterval * 86_400_000;
    if (t > windowEnd) break;
    if (t >= windowStart) occurrences.push(new Date(t));
    k++;
  }
  return occurrences;
}

/** Clave de dedupe de la ocurrencia (relatedId de la Notification). */
export function occurrenceKey(protocolId: string, date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `protocol:${protocolId}:${y}-${m}-${d}`;
}

/** Programación del recordatorio: 09:00 UTC del día de la ocurrencia. */
export function reminderScheduledAt(occurrence: Date): Date {
  const at = new Date(occurrence.getTime());
  at.setUTCHours(9, 0, 0, 0);
  return at;
}

// ============================================
// MATERIALIZACIÓN (base de datos, idempotente)
// ============================================

/** HORIZONTE de materialización: 3 días de ocurrencias futuras. */
export const MATERIALIZATION_HORIZON_DAYS = 3;

export interface MaterializeResult {
  protocolsScanned: number;
  remindersCreated: number;
}

/**
 * Materializa los recordatorios pendientes de TODOS los protocolos
 * activos de TODOS los usuarios (el tick es global, como el procesador
 * de notificaciones). Para cada ocurrencia en [ayer, hoy+3 días]:
 *   1. dedupe por relatedId = occurrenceKey (findFirst),
 *   2. crea Notification HEALTH_PROTOCOL con scheduledAt 09:00 UTC,
 *      título/cuerpo en español con el medicamento y el ámbito.
 * El bot la entrega cuando el pipeline la procese. Errores por protocolo
 * se registran y NO abortan el resto (un usuario con datos raros no
 * silencia el calendario de los demás).
 */
export async function materializeProtocolReminders(
  now: Date = new Date(),
): Promise<MaterializeResult> {
  const protocols = await db.healthProtocol.findMany({
    where: { active: true },
    select: {
      id: true,
      name: true,
      medication: true,
      dosage: true,
      intervalDays: true,
      anchorDate: true,
      isAllLoft: true,
      userId: true,
    },
  });

  let created = 0;
  for (const protocol of protocols) {
    try {
      const occurrences = computeOccurrences(
        protocol.anchorDate,
        protocol.intervalDays,
        now,
        MATERIALIZATION_HORIZON_DAYS,
      );
      for (const occurrence of occurrences) {
        const relatedId = occurrenceKey(protocol.id, occurrence);
        // Dedupe: una Notification existente con la misma clave (pendiente
        // o ya enviada) salta la creación — el tick es idempotente.
        const existing = await db.notification.findFirst({
          where: { relatedId },
          select: { id: true },
        });
        if (existing) continue;

        await db.notification.create({
          data: {
            userId: protocol.userId,
            type: 'HEALTH_PROTOCOL',
            title: `🗓️ Calendario sanitario: ${protocol.name}`,
            body:
              `Aplicación programada de ${protocol.medication}` +
              (protocol.dosage ? ` (${protocol.dosage})` : '') +
              (protocol.isAllLoft ? ' para todo el palomar.' : ' para el grupo del plan.') +
              ' Registra el tratamiento al aplicarlo.',
            actionUrl: null,
            relatedId,
            scheduledAt: reminderScheduledAt(occurrence),
            status: 'PENDING',
          },
        });
        created++;
      }
    } catch (err) {
      // Un protocolo con datos corruptos no aborta el calendario global
      // (auditoría de robustez del pipeline: el tick sigue con el resto).
      console.error(
        `[health-protocols] fallo materializando el protocolo ${protocol.id}:`,
        err,
      );
    }
  }

  return { protocolsScanned: protocols.length, remindersCreated: created };
}
