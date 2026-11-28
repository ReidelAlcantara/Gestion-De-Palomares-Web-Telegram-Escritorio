// ============================================
// NOTIFICACIONES Y PLANES DE TRATAMIENTO - PalomaGest
// Utilidades compartidas para generar TreatmentPlan y Notification
// a partir de eventos del dominio (tratamientos, reproducciones).
//
// Los TreatmentPlan son recordatorios programados en el tiempo
// que el cron job de Vercel (/api/notifications/process-pending)
// procesa cada 15 minutos y envía vía Telegram Bot API.
//
// Las Notification son registros directos (envío inmediato o
// programado) que también procesa el cron job.
// ============================================

import { db } from '@/lib/db';
import { TreatmentPlanType, NotificationType } from '@/generated/prisma/client';

// ============================================
// Genera los TreatmentPlan + Notification para un tratamiento
// recién creado. Cubre los 4 tipos de plan:
//   - START_REMINDER: 0h (inmediato)
//   - DAILY_REMINDER: una por cada día de duración (a la hora especificada)
//   - END_NOTIFICATION: el último día
//   - MISSED_ALERT: no se genera aquí; se crea bajo demanda si el usuario
//     no marca una dosis como administrada (futuro)
//
// Todo se ejecuta dentro de una transacción para garantizar atomicidad.
// ============================================
export async function generateTreatmentPlans(
  treatmentId: string,
  userId: string,
  startDate: Date,
  endDate: Date,
  medication: string,
  disease: string,
  frequency: string
): Promise<{ plansCreated: number; notificationsCreated: number }> {
  const durationDays = Math.max(
    1,
    Math.ceil((endDate.getTime() - startDate.getTime()) / (1000 * 60 * 60 * 24))
  );

  // Hora por defecto para los recordatorios diarios: 09:00
  const defaultTime = '09:00';

  const plans: Array<{
    treatmentId: string;
    plannedDate: Date;
    plannedTime: string;
    type: TreatmentPlanType;
  }> = [];

  // 1. Recordatorio de inicio (inmediato, scheduledAt = startDate a las 09:00)
  const startReminder = new Date(startDate);
  startReminder.setHours(9, 0, 0, 0);
  plans.push({
    treatmentId,
    plannedDate: startReminder,
    plannedTime: defaultTime,
    type: 'START_REMINDER',
  });

  // 2. Recordatorios diarios (un plan por día intermedio)
  for (let i = 1; i < durationDays; i++) {
    const day = new Date(startDate);
    day.setDate(day.getDate() + i);
    day.setHours(9, 0, 0, 0);
    plans.push({
      treatmentId,
      plannedDate: day,
      plannedTime: defaultTime,
      type: 'DAILY_REMINDER',
    });
  }

  // 3. Notificación de fin del tratamiento
  const endNotification = new Date(endDate);
  endNotification.setHours(20, 0, 0, 0);
  plans.push({
    treatmentId,
    plannedDate: endNotification,
    plannedTime: '20:00',
    type: 'END_NOTIFICATION',
  });

  // 4. Crear los planes y las notificaciones asociadas en una transacción
  const result = await db.$transaction(async (tx) => {
    const createdPlans = await tx.treatmentPlan.createMany({
      data: plans,
    });

    // Generar Notification para cada plan (type GENERAL con metadata del plan)
    const notifications = plans.map((plan) => {
      const isStart = plan.type === 'START_REMINDER';
      const isEnd = plan.type === 'END_NOTIFICATION';

      const title = isStart
        ? `💊 Tratamiento iniciado: ${medication}`
        : isEnd
          ? `✅ Tratamiento finalizado: ${medication}`
          : `💊 Recordatorio: ${medication}`;

      const body = isStart
        ? `Hoy comienza el tratamiento para ${disease}. Frecuencia: ${frequency}.`
        : isEnd
          ? `El tratamiento para ${disease} (${medication}) ha finalizado hoy.`
          : `Dosis diaria de ${medication} para ${disease}.`;

      return {
        userId,
        type: isStart
          ? 'TREATMENT_START' as NotificationType
          : isEnd
            ? 'TREATMENT_END' as NotificationType
            : 'TREATMENT_DAILY' as NotificationType,
        title,
        body,
        actionUrl: `/treatment/${treatmentId}`,
        relatedId: treatmentId,
        scheduledAt: plan.plannedDate,
        status: 'PENDING' as const,
      };
    });

    const createdNotifications = await tx.notification.createMany({
      data: notifications,
    });

    return {
      plansCreated: createdPlans.count,
      notificationsCreated: createdNotifications.count,
    };
  });

  return result;
}

// ============================================
// Cancela todos los TreatmentPlan y Notification pendientes
// de un tratamiento (cuando se elimina o cancela el tratamiento).
// ============================================
export async function cancelTreatmentPlans(
  treatmentId: string,
  // v4.9.0 (PG-01, auditoría 2026-11-28): cliente opcional — el sync
  // push pasa su cliente transaccional para que la cancelación de
  // planes CONFIRME (o revierta) junto con la mutación de negocio,
  // en la misma transacción. Sin cliente, mantiene su propia tx.
  client?: import('@/generated/prisma/client').Prisma.TransactionClient
): Promise<{ plansCancelled: number; notificationsCancelled: number }> {
  const run = async (tx: import('@/generated/prisma/client').Prisma.TransactionClient) => {
    const plans = await tx.treatmentPlan.updateMany({
      where: {
        treatmentId,
        status: 'PENDING',
      },
      data: {
        status: 'CANCELLED',
      },
    });

    // Buscar el tratamiento para obtener userId (las notifications están vinculadas a userId)
    const treatment = await tx.treatment.findUnique({
      where: { id: treatmentId },
      select: { userId: true },
    });

    if (!treatment) {
      return { plansCancelled: plans.count, notificationsCancelled: 0 };
    }

    const notifications = await tx.notification.updateMany({
      where: {
        userId: treatment.userId,
        relatedId: treatmentId,
        status: 'PENDING',
      },
      data: {
        status: 'CANCELLED',
      },
    });

    return {
      plansCancelled: plans.count,
      notificationsCancelled: notifications.count,
    };
  };

  // Con cliente externo (sync push): YA estamos dentro de su tx —
  // ejecutar directo (una tx anidada abriría otra conexión y podría
  // interbloquear). Sin cliente: comportamiento histórico con tx propia.
  if (client) {
    return run(client);
  }
  return db.$transaction(run);
}

// ============================================
// Genera Notification para eventos de reproducción:
//   - BREEDING_EGG: cuando se registra el primer/segundo huevo
//   - BREEDING_HATCH: fecha esperada de eclosión (segundo huevo + 17 días)
//
// Las notificaciones se programan con scheduledAt en el futuro
// para que el cron job las envíe en el momento adecuado.
// ============================================
export async function generateBreedingNotifications(
  breedingId: string,
  userId: string,
  event: 'EGG_LAID' | 'HATCH_EXPECTED',
  data: {
    maleName: string;
    femaleName: string;
    eggNumber?: 1 | 2;
    expectedHatchDate?: Date;
  }
): Promise<void> {
  const now = new Date();

  let title: string;
  let body: string;
  let type: NotificationType;
  let scheduledAt: Date;

  if (event === 'EGG_LAID') {
    type = 'BREEDING_EGG';
    const eggNum = data.eggNumber === 2 ? 'segundo huevo' : 'primer huevo';
    title = `🥚 Huevo registrado: ${data.maleName} × ${data.femaleName}`;
    body = `Se ha registrado el ${eggNum} de la reproducción.`;
    // Notificación inmediata
    scheduledAt = now;
  } else {
    type = 'BREEDING_HATCH';
    title = `🐣 Eclosión esperada: ${data.maleName} × ${data.femaleName}`;
    body = `Hoy debería eclosionar el segundo huevo de esta reproducción.`;
    // Programada para la fecha esperada de eclosión
    scheduledAt = data.expectedHatchDate || now;
  }

  await db.notification.create({
    data: {
      userId,
      type,
      title,
      body,
      actionUrl: `/breeding/${breedingId}`,
      relatedId: breedingId,
      scheduledAt,
      status: 'PENDING',
    },
  });
}

// ============================================
// Notificación general inmediata (uso libre)
// ============================================
export async function sendGeneralNotification(
  userId: string,
  title: string,
  body: string,
  actionUrl?: string,
  relatedId?: string
): Promise<void> {
  await db.notification.create({
    data: {
      userId,
      type: 'GENERAL',
      title,
      body,
      actionUrl: actionUrl || null,
      relatedId: relatedId || null,
      scheduledAt: new Date(),
      status: 'PENDING',
    },
  });
}
