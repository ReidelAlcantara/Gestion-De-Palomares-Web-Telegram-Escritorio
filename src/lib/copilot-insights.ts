// ============================================
// COPILOTO IA — HALLAZGOS SEMANALES (V5 Fase G, P5-2, plan V5 §6.5)
// ============================================
// «Informe semanal automático por bot con TRES señales accionables:
// tendencia de capturas, alerta de consanguinidad, retiradas próximas».
//
// DECISIONES DEL PLAN AQUÍ APLICADAS:
//   1. «Se generan una vez por palomar, no por usuario conectado»:
//      la cache copilot_insights es UNA fila por usuario, refrescada
//      solo cuando cambia la semana ISO — el tick del cron de 15 min
//      la materializa idempotentemente (relatedId
//      `copilot-insights:{userId}:{isoWeek}` — mismo patrón del
//      calendario sanitario y del cierre de subastas).
//   2. Viaja por el MISMO pipeline del bot: Notification
//      COPILOT_INSIGHTS con scheduledAt 09:00 UTC del LUNES de la
//      semana en curso — /api/notifications/process-pending la
//      entrega al chat del usuario como cualquier recordatorio.
//   3. Las señales son AGREGACIONES (nada de PII): conteos, deltas
//      semanales y umbrales explicados — jamás el rival, el punto de
//      captura ni datos del rival (plan §7.4).
// ============================================

import { db } from '@/lib/db';

/** Milisegundos de un día. */
const DAY_MS = 24 * 60 * 60 * 1000;

/** Retención del registro de consultas (plan: «retención corta»). */
export const COPILOT_QUERY_RETENTION_DAYS = 90;

/**
 * Semana ISO «YYYY-Www» del momento dado (lunes como primer día —
 * estándar ISO 8601: la semana del informe del plan).
 */
export function isoWeekOf(now: Date): string {
  // Normaliza al JUEVES de esta semana ISO (el día que define el año
  // ISO de la semana entera — ancla clásica del algoritmo).
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const dayNum = (d.getUTCDay() + 6) % 7; // lunes=0 … domingo=6
  d.setUTCDate(d.getUTCDate() - dayNum + 3);

  // Jueves de la semana 1 del año ISO de d: el jueves de la semana
  // que contiene el 4 de enero (la semana 1 SIEMPRE contiene Jan 4).
  const isoYear = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4DayNum = (jan4.getUTCDay() + 6) % 7;
  const week1Thursday = new Date(jan4);
  week1Thursday.setUTCDate(jan4.getUTCDate() - jan4DayNum + 3);

  // Semanas COMPLETAS entre ambos jueves + 1 (la semana 1 es la base)
  const week = Math.round((d.getTime() - week1Thursday.getTime()) / (7 * DAY_MS)) + 1;
  return `${isoYear}-W${String(week).padStart(2, '0')}`;
}

/** Lunes 09:00 UTC de la semana ISO en curso (hora de entrega). */
export function monday9UTC(now: Date): Date {
  const dayNum = (now.getUTCDay() + 6) % 7; // lunes=0
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dayNum, 9, 0, 0));
  return monday;
}

/** Interface de una señal del informe (texto accionable). */
export interface InsightSignals {
  capturesTrend: string;
  inbreedingAlert: string;
  withdrawalAlert: string;
}

/**
 * Calcula las TRES señales del plan con datos reales del usuario.
 * Puro-DB (agregaciones): ningún PII sale en los textos.
 */
export async function computeInsightSignals(userId: string): Promise<InsightSignals> {
  const now = new Date();
  const weekAgo = new Date(now.getTime() - 7 * DAY_MS);
  const twoWeeksAgo = new Date(now.getTime() - 14 * DAY_MS);

  const [thisWeek, prevWeek, activePairs, withdrawals, expiring] = await Promise.all([
    // Señal 1: tendencia de capturas (esta semana vs la anterior)
    db.capture.count({ where: { userId, captureDate: { gte: weekAgo } } }),
    db.capture.count({ where: { userId, captureDate: { gte: twoWeeksAgo, lt: weekAgo } } }),
    // Señal 2: consanguinidad — parejas activas que comparten ancestro
    // (COI del par calculado sobre el pedigrí real de cada pareja)
    db.breeding.findMany({
      where: { userId, deletedAt: null, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
      select: { maleId: true, femaleId: true },
    }),
    // Señal 3a: retiradas próximas (ventana de la compuerta sanitaria)
    db.treatment.count({
      where: { userId, deletedAt: null, withdrawalUntil: { gte: now, lte: addDays(now, 7) } },
    }),
    // Señal 3b: lotes del botiquín que vencen en ≤30 días
    db.medicationStock.count({
      where: { userId, deletedAt: null, expiryDate: { lte: addDays(now, 30) } },
    }),
  ]);

  // Señal 1: tendencia con texto accionable
  const delta = thisWeek - prevWeek;
  let capturesTrend: string;
  if (thisWeek === 0 && prevWeek === 0) {
    capturesTrend = 'Sin capturas en las últimas dos semanas — si la temporada está abierta, revisa las jornadas pendientes.';
  } else if (delta > 0) {
    capturesTrend = `Capturas al alza: ${thisWeek} esta semana frente a ${prevWeek} de la anterior — buen ritmo de temporada.`;
  } else if (delta < 0) {
    capturesTrend = `Capturas a la baja: ${thisWeek} esta semana frente a ${prevWeek} de la anterior — revisa si faltó alguna jornada por registrar.`;
  } else {
    capturesTrend = `Ritmo estable: ${thisWeek} capturas esta semana, igual que la anterior.`;
  }

  // Señal 2: consanguinidad de parejas activas — reutiliza el motor
  // de COI de la Fase B (computePairCoi sobre el pedigrí REAL de cada
  // pareja activa; umbral de alerta = «línea» 6.25 % de genetics.ts).
  let inbreedingAlert = 'Ninguna pareja activa con consanguinidad registrada en su pedigrí común.';
  let inbreedingCount = 0;
  if (activePairs.length > 0) {
    const { loadPedigreeMap } = await import('@/lib/genetics-db');
    const { computePairCoi } = await import('@/lib/genetics');
    const flagged: string[] = [];
    for (const pair of activePairs) {
      if (!pair.maleId || !pair.femaleId) continue;
      try {
        const byId = await loadPedigreeMap(pair.maleId, userId);
        // El pedigrí del macho ya trae los ancestros; el de la hembra
        // se necesita conjunto — se carga aparte y se fusiona.
        const femaleMap = await loadPedigreeMap(pair.femaleId, userId);
        for (const [k, v] of femaleMap) {
          if (!byId.has(k)) byId.set(k, v);
        }
        const result = computePairCoi(pair.maleId, femaleId2(pair), byId);
        if (result.expectedCoi >= 0.0625) {
          inbreedingCount++;
          if (flagged.length < 3) {
            flagged.push(`${result.expectedCoi * 100 > 12.5 ? 'COI ALTO' : 'COI moderado'} (${(result.expectedCoi * 100).toFixed(2)} %)`);
          }
        }
      } catch {
        // Pedigrí corrupto/incompleto: la señal NO bloquea el informe
      }
    }
    if (inbreedingCount > 0) {
      inbreedingAlert =
        `${inbreedingCount} de tus ${activePairs.length} pareja(s) activa(s) comparten ancestros: ${flagged.join(', ')} — ` +
        'revisa el planificador de cruces antes de la próxima postura.';
    } else if (activePairs.length > 0) {
      inbreedingAlert = `Tus ${activePairs.length} pareja(s) activa(s) no comparten ancestros conocidos en 5 generaciones.`;
    }
  }

  // Señal 3: retiradas + botiquín (accionable de verdad)
  const parts: string[] = [];
  if (withdrawals > 0) {
    parts.push(`${withdrawals} tratamiento(s) con PERÍODO DE RETIRADA que termina en ≤7 días — marca el alta a tiempo`);
  }
  if (expiring > 0) {
    parts.push(`${expiring} lote(s) del botiquín vencen en ≤30 días`);
  }
  const withdrawalAlert = parts.length > 0
    ? parts.join('; ') + '.'
    : 'Ninguna retirada activa ni lote del botiquín por vencer — todo en orden.';

  return { capturesTrend, inbreedingAlert, withdrawalAlert };
}

/** femaleId helper (evita string|null en el loop). */
function femaleId2(pair: { femaleId: string | null }): string {
  return pair.femaleId as string;
}

/**
 * MATERIALIZE (tick del cron de 15 min, idempotente):
 *   1. Actualiza copilot_insights para la semana ISO en curso si
 *      cambió la semana (una vez por palomar por semana).
 *   2. Crea la Notification COPILOT_INSIGHTS (relatedId
 *      `copilot-insights:{userId}:{isoWeek}` — replays del tick no
 *      duplican) con scheduledAt = lunes 09:00 UTC.
 *   3. Purga el registro de consultas con más de 90 días.
 */
export async function materializeCopilotInsights(
  now = new Date()
): Promise<{ updated: number; notified: number; purged: number }> {
  const isoWeek = isoWeekOf(now);
  const deliverAt = monday9UTC(now);

  // Usuarios con actividad reciente (palomares «vivos»: con palomas
  // activas y login en los últimos 30 días — un informe de un palomar
  // abandonado es ruido, no valor; el plan dice «una vez por palomar»).
  const users = await db.user.findMany({
    where: { pigeons: { some: { deletedAt: null, status: 'ACTIVE' } }, updatedAt: { gte: addDays(now, -30) } },
    select: { id: true },
  });

  let updated = 0;
  let notified = 0;
  for (const u of users) {
    // Cache: solo se recalcula si la semana cambió
    const existing = await db.copilotInsight.findUnique({ where: { userId: u.id } });
    if (existing?.isoWeek === isoWeek) continue;

    const signals = await computeInsightSignals(u.id);
    await db.copilotInsight.upsert({
      where: { userId: u.id },
      create: { userId: u.id, isoWeek, ...signals },
      update: { isoWeek, ...signals, generatedAt: new Date(), updatedAt: new Date() },
    });
    updated++;

    // Notificación idempotente (relatedId por usuario+semana)
    const relatedId = `copilot-insights:${u.id}:${isoWeek}`;
    const already = await db.notification.findFirst({ where: { relatedId } });
    if (!already) {
      await db.notification.create({
        data: {
          userId: u.id,
          type: 'COPILOT_INSIGHTS',
          title: '📊 Informe semanal de tu palomar',
          body: buildInsightBody(signals),
          actionUrl: '/?screen=estadisticas',
          relatedId,
          scheduledAt: deliverAt,
        },
      });
      notified++;
    }
  }

  // Purga de retención corta (plan §7.4 «retención corta»)
  const purged = await db.copilotQuery.deleteMany({
    where: { createdAt: { lt: addDays(now, -COPILOT_QUERY_RETENTION_DAYS) } },
  });

  return { updated, notified, purged: purged.count ?? 0 };
}

/** Cuerpo del informe para el bot (texto plano multi-línea). */
export function buildInsightBody(signals: InsightSignals): string {
  return [
    'Tres señales accionables de esta semana:',
    '',
    `🎯 ${signals.capturesTrend}`,
    `🧬 ${signals.inbreedingAlert}`,
    `⏳ ${signals.withdrawalAlert}`,
  ].join('\n');
}

/** Helper puro de días. */
function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}
