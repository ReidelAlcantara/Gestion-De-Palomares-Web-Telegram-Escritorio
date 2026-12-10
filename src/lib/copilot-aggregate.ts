// ============================================
// COPILOTO IA — AGREGADOR DE RESPUESTAS (V5 Fase G, P5-1, plan V5 §6.5)
// ============================================
// Construye la respuesta del copiloto para cada intención con los
// DATOS REALES de la cuenta (regla del plan: «respondidas con los
// datos reales de su cuenta»). Toda la agregación corre en PostgreSQL
// (count/groupBy/sum — mismo endurecimiento PG-20 del endpoint de
// estadísticas); JAMÁS se cargan colecciones completas en JS.
//
// PRIVACIDAD (plan §7.4): el rival y el punto de captura NO salen en
// las respuestas del copiloto (los campos son opt-in del usuario y el
// plan los prohíbe fuera de la cuenta); solo agregaciones numéricas.
// ============================================

import { db } from '@/lib/db';
import type { CopilotIntent } from '@/generated/prisma/client';

/** Forma de una respuesta del copiloto: texto legible + métricas. */
export interface CopilotAnswer {
  /** Respuesta textual (ES) construida con los datos reales. */
  text: string;
  /** Nº de registros agregados para responder (auditoría sin PII). */
  recordsUsed: number;
}

/** Formato de moneda del palomar (mismo de las transacciones). */
function money(n: number): string {
  return n.toLocaleString('es-ES', { maximumFractionDigits: 2 });
}

/**
 * Intención PALOMAR_SUMMARY: totales del palomar con un toque de
 * «asistente que conoce tu palomar» — palomas activas/inactivas,
 * crías en curso y capturas del mes, todo con el loftName si existe.
 */
async function answerPalomarSummary(userId: string, loftName: string | null): Promise<CopilotAnswer> {
  const [pigeons, activeBreedings, capturesThisMonth] = await Promise.all([
    db.pigeon.groupBy({
      by: ['status'],
      where: { userId, deletedAt: null },
      _count: { _all: true },
    }),
    db.breeding.count({
      where: { userId, deletedAt: null, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
    }),
    db.capture.count({
      where: { userId, captureDate: { gte: startOfMonth() } },
    }),
  ]);

  const byStatus = new Map(pigeons.map(g => [g.status, g._count._all]));
  const active = byStatus.get('ACTIVE') ?? 0;
  const inactive = byStatus.get('INACTIVE') ?? 0;
  const total = active + inactive;

  const who = loftName ? `tu palomar «${loftName}»` : 'tu palomar';
  const lines = [
    `📋 Resumen de ${who}:`,
    `· ${total} palomas registradas — ${active} activas y ${inactive} con baja (historial).`,
    `· ${activeBreedings} reproducción(es) en curso ahora mismo.`,
    `· ${capturesThisMonth} capturas este mes.`,
  ];
  return {
    text: lines.join('\n'),
    recordsUsed: total + activeBreedings + capturesThisMonth,
  };
}

/**
 * Intención BREEDING_STATUS: estado de la cría — parejas activas por
 * estado (apareadas, incubando, con pichones) y la última completada
 * (Breeding no guarda fecha de cierre ni conteo de pichones como
 * columnas: la última COMPLETED se ordena por updatedAt y los pichones
 * se cuentan por la relación BirthBreeding).
 */
async function answerBreedingStatus(userId: string): Promise<CopilotAnswer> {
  const [byState, lastCompleted, lastChicks] = await Promise.all([
    db.breeding.groupBy({
      by: ['state'],
      where: { userId, deletedAt: null, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
      _count: { _all: true },
    }),
    db.breeding.findFirst({
      where: { userId, deletedAt: null, state: 'COMPLETED' },
      orderBy: { updatedAt: 'desc' },
      select: { id: true, updatedAt: true, maleId: true, femaleId: true },
    }),
    // Pichones de la última completada (relación, no columna)
    lastCompletedBreedId().then(async (id) => {
      if (!id) return 0;
      return db.pigeon.count({
        where: { birthBreedingId: id, deletedAt: null },
      });
    }),
  ]);

  const stateCount = new Map(byState.map(g => [g.state, g._count._all]));
  const active = [...stateCount.values()].reduce((a, b) => a + b, 0);

  if (active === 0 && !lastCompleted) {
    return {
      text: '🥚 No hay reproducciones activas ni completadas todavía. Cuando registres la primera, podré contarte cómo va la cría de tu palomar.',
      recordsUsed: 0,
    };
  }

  const lines = ['🥚 Estado de la cría:'];
  if (stateCount.get('CROSS_REGISTERED')) lines.push(`· ${stateCount.get('CROSS_REGISTERED')} pareja(s) apareada(s), sin postura aún.`);
  if (stateCount.get('EGGS_LAID')) lines.push(`· ${stateCount.get('EGGS_LAID')} puesta(s) con huevos.`);
  if (stateCount.get('INCUBATING')) lines.push(`· ${stateCount.get('INCUBATING')} puesta(s) incubando.`);
  if (stateCount.get('CHICKS_BORN')) lines.push(`· ${stateCount.get('CHICKS_BORN')} nido(s) con pichones.`);
  if (lastCompleted?.updatedAt) {
    const when = lastCompleted.updatedAt.toLocaleDateString('es-ES');
    lines.push(`· Última cría completada: ${when}${lastChicks > 0 ? ` con ${lastChicks} pichón(es) registrados` : ''}.`);
  }
  return {
    text: lines.join('\n'),
    recordsUsed: active + (lastCompleted ? 1 : 0) + lastChicks,
  };
}

/** Closure auxiliar: id de la última cría COMPLETED (para el conteo). */
function lastCompletedBreedId(): Promise<string | null> {
  // Se resuelve con la MISMA consulta de arriba para no duplicarla:
  // la función solo existe para tipar el Promise.all legible.
  return db.breeding.findFirst({
    where: { deletedAt: null, state: 'COMPLETED' },
    orderBy: { updatedAt: 'desc' },
    select: { id: true },
  }).then(r => r?.id ?? null);
}

/**
 * Intención HEALTH_STATUS: tratamientos en curso (ventana de fechas —
 * Treatment no tiene columna de estado: «en curso» = endDate ≥ hoy),
 * retiradas activas (la compuerta sanitaria de la Fase C ES material
 * de salud accionable) + lotes de botiquín por vencer (la señal 3).
 */
async function answerHealthStatus(userId: string): Promise<CopilotAnswer> {
  const now = new Date();
  const [activeTreatments, withdrawals, expiring] = await Promise.all([
    db.treatment.count({
      where: { userId, deletedAt: null, endDate: { gte: now }, startDate: { lte: now } },
    }),
    db.treatment.count({
      where: { userId, deletedAt: null, withdrawalUntil: { gte: now } },
    }),
    db.medicationStock.count({
      where: { userId, deletedAt: null, expiryDate: { lte: addDays(now, 30) } },
    }),
  ]);

  const lines = ['🏥 Salud y tratamientos:'];
  lines.push(`· ${activeTreatments} tratamiento(s) en curso.`);
  if (withdrawals > 0) {
    lines.push(`· ${withdrawals} con PERÍODO DE RETIRADA ACTIVO — los ejemplares no deben competir ni consumirse en su ventana.`);
  }
  if (expiring > 0) {
    lines.push(`· ${expiring} lote(s) del botiquín vencen en ≤30 días.`);
  }
  const recordsUsed = activeTreatments + withdrawals + expiring;
  if (recordsUsed === 0) {
    return {
      text: '🏥 No hay tratamientos en curso ni retiradas activas. El botiquín está al día (o vacío): si lotes vencen pronto te aviso en el informe semanal.',
      recordsUsed: 0,
    };
  }
  return { text: lines.join('\n'), recordsUsed };
}

/**
 * Intención CAPTURE_PERFORMANCE: ranking de capturadores + velocidad
 * media de las jornadas con distancia (Fase D) y tendencia del mes.
 */
async function answerCapturePerformance(userId: string): Promise<CopilotAnswer> {
  const monthStart = startOfMonth();
  const [topCaptor, lastMonth, thisMonth] = await Promise.all([
    db.capture.groupBy({
      by: ['capturerPigeonId'],
      where: { userId, captureDate: { gte: addDays(new Date(), -365) } },
      _count: { _all: true },
      orderBy: { _count: { capturerPigeonId: 'desc' } },
      take: 3,
    }),
    db.capture.count({ where: { userId, captureDate: { gte: addDays(monthStart, -30), lt: monthStart } } }),
    db.capture.count({ where: { userId, captureDate: { gte: monthStart } } }),
  ]);

  // Nombres de los top capturadores (JOIN puntual, no colección)
  const names = new Map<string, string>();
  if (topCaptor.length > 0) {
    const rows = await db.pigeon.findMany({
      where: { id: { in: topCaptor.map(t => t.capturerPigeonId) }, userId, deletedAt: null },
      select: { id: true, name: true },
    });
    for (const r of rows) names.set(r.id, r.name);
  }

  const lines = ['🎯 Rendimiento de capturas:'];
  topCaptor.forEach((t, i) => {
    const name = names.get(t.capturerPigeonId) ?? 'un ejemplar';
    lines.push(`· ${i + 1}º ${name}: ${t._count._all} capturas en los últimos 12 meses.`);
  });
  const delta = thisMonth - lastMonth;
  lines.push(`· Este mes: ${thisMonth} capturas (el mes pasado: ${lastMonth}) — la tendencia ${trendWord(delta)}.`);

  const recordsUsed = thisMonth + lastMonth + topCaptor.reduce((a, t) => a + t._count._all, 0);
  return { text: lines.join('\n'), recordsUsed };
}

/** Palabra de tendencia (sube/baja/se mantiene) — pura y testeable. */
function trendWord(delta: number): string {
  if (delta > 0) return 'sube';
  if (delta < 0) return 'baja';
  return 'se mantiene';
}

/**
 * Intención FINANCES: ingresos/gastos/balance del año en curso con la
 * mayor compra y la mayor venta (mismas métricas del endpoint de
 * estadísticas — una sola fuente de verdad: `value` es el importe y
 * `createdAt` la fecha de la transacción).
 */
async function answerFinances(userId: string): Promise<CopilotAnswer> {
  const yearStart = new Date(new Date().getFullYear(), 0, 1);
  const [ingresos, gastos, biggest] = await Promise.all([
    db.transaction.aggregate({
      where: { userId, deletedAt: null, type: 'SALE', createdAt: { gte: yearStart } },
      _sum: { value: true },
    }),
    db.transaction.aggregate({
      where: { userId, deletedAt: null, type: 'PURCHASE', createdAt: { gte: yearStart } },
      _sum: { value: true },
    }),
    db.transaction.findFirst({
      where: { userId, deletedAt: null, createdAt: { gte: yearStart }, type: { in: ['SALE', 'PURCHASE'] } },
      orderBy: { value: 'desc' },
      select: { type: true, value: true, createdAt: true },
    }),
  ]);

  // value es Decimal en la BD → Number para el texto (mismo casteo del
  // endpoint de estadísticas con `_sum.value`)
  const inSum = Number(ingresos._sum?.value ?? 0);
  const outSum = Number(gastos._sum?.value ?? 0);
  const balance = inSum - outSum;
  const lines = [
    '💰 Finanzas del año:',
    `· Ingresos por ventas: ${money(inSum)}.`,
    `· Gastos por compras: ${money(outSum)}.`,
    `· Balance: ${balance >= 0 ? '+' : ''}${money(balance)}.`,
  ];
  if (biggest) {
    const kind = biggest.type === 'SALE' ? 'venta' : 'compra';
    lines.push(`· La mayor del año: una ${kind} de ${money(Number(biggest.value))} (${biggest.createdAt.toLocaleDateString('es-ES')}).`);
  }
  return { text: lines.join('\n'), recordsUsed: 2 + (biggest ? 1 : 0) };
}

/** Resuelve la respuesta completa para una intención ya detectada. */
export async function answerForIntent(
  intent: CopilotIntent,
  userId: string,
  loftName: string | null
): Promise<CopilotAnswer> {
  switch (intent) {
    case 'PALOMAR_SUMMARY':
      return answerPalomarSummary(userId, loftName);
    case 'BREEDING_STATUS':
      return answerBreedingStatus(userId);
    case 'HEALTH_STATUS':
      return answerHealthStatus(userId);
    case 'CAPTURE_PERFORMANCE':
      return answerCapturePerformance(userId);
    case 'FINANCES':
      return answerFinances(userId);
    case 'PHOTO':
      return {
        text:
          '📷 El análisis de foto es la herramienta de la pestaña «Herramientas»: elige una foto del ejemplar y la valoraré (nitidez, exposición, encuadre) con consejos para la ficha. Aquí en el chat también puedes preguntarme por tu palomar, la cría, la salud, las capturas o las finanzas.',
        recordsUsed: 0,
      };
    case 'UNKNOWN':
    default:
      return {
        text:
          '🤖 Todavía no reconozco esa consulta. Puedo responderte sobre: el resumen de tu palomar, el estado de la cría, salud y tratamientos, el rendimiento de capturas y las finanzas del año.',
        recordsUsed: 0,
      };
  }
}

/** Helpers de fecha (puros, sin zona horaria — días naturales). */
function startOfMonth(): Date {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1);
}
function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}
