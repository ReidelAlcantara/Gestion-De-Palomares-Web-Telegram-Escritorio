// ============================================
// API: /api/statistics - Estadísticas Generales
// ============================================
// GET - Retorna estadísticas completas de todos los módulos.
//
// v4.9.0 (PG-20, auditoría 2026-11-28): AGREGACIONES EN LA BASE DE DATOS.
// ANTES el endpoint cargaba colecciones COMPLETAS (todas las palomas,
// todas las reproducciones completadas con sus crías, todos los
// tratamientos, todas las capturas y TODAS las transacciones) y las
// agregaba en JavaScript — latencia y memoria crecían linealmente con
// el historial del palomar. AHORA: count / groupBy / sum corren en
// PostgreSQL (índices de userId), los top-N se resuelven con
// groupBy + take, y la tendencia mensual con date_trunc. La forma de
// la respuesta es IDÉNTICA a la anterior (consumidores sin cambios).
//
// Incluye:
//   - pigeonStats: totales, activas, inactivas, por sexo, rol, color, raza
//   - breedingStats: totales, activas, completadas, fallidas, tasa éxito, promedio pichones
//   - treatmentStats: totales, activos, completados, enfermedades y medicamentos comunes
//   - captureStats: totales, del mes, mejores captores, por clima, por sexo capturado
//   - financialStats: ingresos, gastos, balance, mayor compra, mayor venta
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { checkReportRateLimit, reportQuotaResponse } from '@/lib/rate-limit';
// V5 Fase D (P3): motor puro de velocidad para la correlación clima
// (misma fórmula del cliente y del ranking de temporada — cero deriva)
import { computeVelocityMPerMin } from '@/lib/speed';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'Unauthorized' },
        { status: 401 }
      );
    }

    // Fase 3 (ítem 8 de la auditoría §7): cuota por usuario ANTES de
    // tocar la capa de datos — este reporte corre 15+ queries por carga
    // y es el vector de agotamiento más caro que tenía la app.
    const quota = await checkReportRateLimit(userId, 'statistics');
    if (!quota.allowed) {
      return reportQuotaResponse(quota.retryAfter);
    }

    // v4.7.0 (freemium): las Estadísticas avanzadas son del plan Pro
    // (el Dashboard con sus KPIs sigue siendo libre para todos)
    const proDeny = await requireProFeature(userId, 'estadisticas');
    if (proDeny) return proDeny;

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    const now = new Date();

    // ============================================
    // 1. Estadísticas de Palomas (groupBy en BD)
    // ============================================
    const [
      totalPigeons,
      activePigeons,
      inactivePigeons,
      bySexRows,
      byRoleRows,
      byColorRows,
      byBreedRows,
    ] = await Promise.all([
      db.pigeon.count({ where: { deletedAt: null, userId: user.id } }),
      db.pigeon.count({ where: { deletedAt: null, userId: user.id, status: 'ACTIVE' } }),
      db.pigeon.count({ where: { deletedAt: null, userId: user.id, status: 'INACTIVE' } }),
      db.pigeon.groupBy({ by: ['sex'], where: { deletedAt: null, userId: user.id }, _count: true }),
      db.pigeon.groupBy({ by: ['role'], where: { deletedAt: null, userId: user.id }, _count: true }),
      db.pigeon.groupBy({ by: ['color'], where: { deletedAt: null, userId: user.id }, _count: true }),
      db.pigeon.groupBy({ by: ['breed'], where: { deletedAt: null, userId: user.id }, _count: true }),
    ]);

    const bySex: Record<string, number> = {};
    for (const r of bySexRows) bySex[r.sex] = r._count;
    const byRole: Record<string, number> = {};
    for (const r of byRoleRows) byRole[r.role] = r._count;
    const byColor: Record<string, number> = {};
    for (const r of byColorRows) if (r.color !== null) byColor[r.color] = r._count;
    const byBreed: Record<string, number> = {};
    for (const r of byBreedRows) if (r.breed !== null) byBreed[r.breed] = r._count;

    const pigeonStats = {
      total: totalPigeons,
      active: activePigeons,
      inactive: inactivePigeons,
      bySex,
      byRole,
      byColor,
      byBreed,
    };

    // ============================================
    // 2. Estadísticas de Reproducción (counts + groupBy de crías)
    // ============================================
    const [
      totalBreedings,
      activeBreedings,
      completedBreedings,
      failedBreedings,
      // Crías de reproducciones completadas: count con filtro por la
      // relación (una sola query SQL — antes: findMany de TODAS las
      // reproducciones completas con include chicks)
      totalChicks,
      // Top parejas: groupBy de crías por birthBreedingId ordenado por
      // conteo (en BD), take 5 — antes: traer todas y ordenar en JS
      topChickGroups,
    ] = await Promise.all([
      db.breeding.count({ where: { deletedAt: null, userId: user.id } }),
      db.breeding.count({
        where: { deletedAt: null, userId: user.id, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
      }),
      db.breeding.count({ where: { deletedAt: null, userId: user.id, state: 'COMPLETED' } }),
      db.breeding.count({ where: { deletedAt: null, userId: user.id, state: 'FAILED' } }),
      db.pigeon.count({
        where: {
          deletedAt: null,
          birthBreeding: { userId: user.id, state: 'COMPLETED', deletedAt: null },
        },
      }),
      db.pigeon.groupBy({
        by: ['birthBreedingId'],
        where: {
          deletedAt: null,
          birthBreeding: { userId: user.id, state: 'COMPLETED', deletedAt: null },
        },
        _count: true,
        orderBy: { _count: { birthBreedingId: 'desc' } },
        take: 5,
      }),
    ]);

    // Calcular tasa de éxito: completadas / (completadas + fallidas)
    const totalTerminated = completedBreedings + failedBreedings;
    const successRate = totalTerminated > 0 ? Math.round((completedBreedings / totalTerminated) * 100) : 0;

    // Calcular promedio de pichones por reproducción completada
    const avgChicksPerBreeding = completedBreedings > 0 ? Math.round((totalChicks / completedBreedings) * 10) / 10 : 0;

    // Nombres de los padres de las top parejas (solo 5 filas)
    const topBreedingIds = topChickGroups
      .map((g) => g.birthBreedingId)
      .filter((id): id is string => !!id);
    const topBreedings = topBreedingIds.length
      ? await db.breeding.findMany({
          where: { id: { in: topBreedingIds }, deletedAt: null },
          select: { id: true, male: { select: { name: true } }, female: { select: { name: true } } },
        })
      : [];

    // Top parejas más productivas (el orden de conteo llega del groupBy)
    const topPairs = topChickGroups
      .map((g) => {
        const b = topBreedings.find((x) => x.id === g.birthBreedingId);
        if (!b) return null;
        return {
          pair: `${b.male.name} × ${b.female.name}`,
          chicks: g._count,
        };
      })
      .filter((p): p is { pair: string; chicks: number } => p !== null);

    const breedingStats = {
      total: totalBreedings,
      active: activeBreedings,
      completed: completedBreedings,
      failed: failedBreedings,
      successRate,
      avgChicksPerBreeding,
      topPairs,
    };

    // ============================================
    // 3. Estadísticas de Tratamientos (counts por fecha + groupBy)
    // ============================================
    // Categorías (paridad con la clasificación previa): activo =
    // startDate <= hoy <= endDate; programado = startDate > hoy;
    // completado = endDate < hoy.
    const [
      totalTreatments,
      activeTreatments,
      scheduledTreatments,
      completedTreatments,
      diseaseRows,
      medicationRows,
    ] = await Promise.all([
      db.treatment.count({ where: { deletedAt: null, userId: user.id } }),
      db.treatment.count({ where: { deletedAt: null, userId: user.id, startDate: { lte: now }, endDate: { gte: now } } }),
      db.treatment.count({ where: { deletedAt: null, userId: user.id, startDate: { gt: now } } }),
      db.treatment.count({ where: { deletedAt: null, userId: user.id, endDate: { lt: now } } }),
      db.treatment.groupBy({
        by: ['disease'],
        where: { deletedAt: null, userId: user.id },
        _count: true,
        orderBy: { _count: { disease: 'desc' } },
        take: 5,
      }),
      db.treatment.groupBy({
        by: ['medication'],
        where: { deletedAt: null, userId: user.id },
        _count: true,
        orderBy: { _count: { medication: 'desc' } },
        take: 5,
      }),
    ]);

    const treatmentStats = {
      total: totalTreatments,
      active: activeTreatments,
      scheduled: scheduledTreatments, // futuros, aparte de activos
      completed: completedTreatments,
      mostCommonDiseases: diseaseRows.map((r) => ({ name: r.disease, count: r._count })),
      mostUsedMedications: medicationRows.map((r) => ({ name: r.medication, count: r._count })),
    };

    // ============================================
    // 4. Estadísticas de Capturas (counts + groupBy)
    // ============================================
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    // v4.3.3 (P1-17 del informe): mes anterior para la tendencia REAL
    // del KPI "Capturas Mes" (antes el badge mostraba +25% hardcodeado)
    const firstOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [
      totalCaptures,
      capturesThisMonth,
      capturesLastMonth,
      topCaptorGroups,
      weatherRows,
      capturedSexRows,
    ] = await Promise.all([
      db.capture.count({ where: { deletedAt: null, userId: user.id } }),
      db.capture.count({ where: { deletedAt: null, userId: user.id, captureDate: { gte: firstOfMonth } } }),
      db.capture.count({
        where: {
          deletedAt: null,
          userId: user.id,
          captureDate: { gte: firstOfPrevMonth, lt: firstOfMonth },
        },
      }),
      db.capture.groupBy({
        by: ['capturerPigeonId'],
        where: { deletedAt: null, userId: user.id },
        _count: true,
        orderBy: { _count: { capturerPigeonId: 'desc' } },
        take: 5,
      }),
      db.capture.groupBy({
        by: ['weatherConditions'],
        where: { deletedAt: null, userId: user.id },
        _count: true,
      }),
      db.capture.groupBy({
        by: ['capturedSex'],
        where: { deletedAt: null, userId: user.id },
        _count: true,
      }),
    ]);

    // ============================================
    // V5 Fase D (P3-4, correlación clima + rivalidades + velocidad):
    // agregados de los campos pro de captura — CORRELACIÓN CLIMA (cada
    // condición: nº de capturas y velocidad PROMEDIO de las capturas con
    // jornada), RIVALIDADES (capturas frente a cada rival — opt-in del
    // usuario, texto) y la MEJOR VELOCIDAD global (foto del podio).
    // Método: las jornadas del usuario en UNA query (columnas justas) y
    // el join captura×jornada se computa en JS sobre el subconjunto con
    // jornada (filas chicas); los conteos agrupados siguen en BD.
    // ============================================
    const [rivalRows, velocityRows, userRounds] = await Promise.all([
      db.capture.groupBy({
        by: ['rival'],
        where: { deletedAt: null, userId: user.id, rival: { not: null } },
        _count: true,
        orderBy: { _count: { rival: 'desc' } },
        take: 10,
      }),
      db.capture.findMany({
        where: { deletedAt: null, userId: user.id, roundId: { not: null } },
        select: {
          weatherConditions: true,
          windDirection: true,
          capturerPigeonId: true,
          roundId: true,
          captureTime: true,
        },
      }),
      db.round.findMany({
        where: { deletedAt: null, userId: user.id },
        select: { id: true, distanceKm: true, releaseTime: true },
      }),
    ]);

    const roundById = new Map(userRounds.map((r) => [r.id, r]));
    const weatherVelocities = new Map<string, number[]>();
    const windVelocities = new Map<string, number[]>();
    const captorVelocities = new Map<string, number[]>();
    for (const c of velocityRows) {
      const round = c.roundId != null ? roundById.get(c.roundId) : undefined;
      if (!round) continue;
      const velocity = computeVelocityMPerMin(round.distanceKm, round.releaseTime, c.captureTime);
      if (velocity === null) continue;
      if (c.weatherConditions) {
        const list = weatherVelocities.get(c.weatherConditions) ?? [];
        list.push(velocity);
        weatherVelocities.set(c.weatherConditions, list);
      }
      if (c.windDirection) {
        const list = windVelocities.get(c.windDirection) ?? [];
        list.push(velocity);
        windVelocities.set(c.windDirection, list);
      }
      const captorList = captorVelocities.get(c.capturerPigeonId) ?? [];
      captorList.push(velocity);
      captorVelocities.set(c.capturerPigeonId, captorList);
    }
    const avg = (list: number[] | undefined): number | null =>
      list && list.length > 0 ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null;

    // Correlación clima: condición → capturas + velocidad promedio (el
    // cruce honesto: solo capturas con jornada y velocidad computable)
    const byWeatherWithVelocity: Record<string, { count: number; avgVelocity: number | null }> = {};
    for (const r of weatherRows) {
      if (r.weatherConditions === null) continue;
      byWeatherWithVelocity[r.weatherConditions] = {
        count: r._count,
        avgVelocity: avg(weatherVelocities.get(r.weatherConditions)),
      };
    }
    // Viento por dirección (la dimensión nueva de clima pro)
    const byWindDirection: Record<string, { count: number; avgVelocity: number | null }> = {};
    for (const [direction, list] of windVelocities) {
      byWindDirection[direction] = { count: list.length, avgVelocity: avg(list) };
    }
    // Rivalidades (opt-in): rival → capturas frente a él
    const byRival: Array<{ name: string; count: number }> = rivalRows
      .filter((r) => r.rival !== null)
      .map((r) => ({ name: String(r.rival), count: r._count }));

    // Mejor velocidad global + su captor (la foto del podio pro): el
    // NOMBRE se resuelve tras cargar los captores top (abajo) — si el
    // mejor captor no está en el top-5 de capturas, se consulta aparte.
    let bestVelocity: number | null = null;
    let bestVelocityCaptorId: string | null = null;
    for (const [captorId, list] of captorVelocities) {
      const best = Math.max(...list);
      if (bestVelocity === null || best > bestVelocity) {
        bestVelocity = best;
        bestVelocityCaptorId = captorId;
      }
    }

    // Nombres de los captores top (solo hasta 5 filas)
    const topCaptorIds = topCaptorGroups.map((g) => g.capturerPigeonId);
    const topCaptorPigeons = topCaptorIds.length
      ? await db.pigeon.findMany({
          where: { id: { in: topCaptorIds } },
          select: { id: true, name: true },
        })
      : [];

    const topCaptors = topCaptorGroups
      .map((g) => ({
        name: topCaptorPigeons.find((p) => p.id === g.capturerPigeonId)?.name ?? '—',
        count: g._count,
      }))
      .sort((a, b) => b.count - a.count);

    // V5 Fase D (P3): nombre del captor con la MEJOR VELOCIDAD (podio
    // pro) — resuelto tras los captores top; si no está entre ellos se
    // consulta su fila puntual (una query barata solo cuando aplica).
    let bestVelocityCaptorName: string | null = null;
    if (bestVelocityCaptorId) {
      bestVelocityCaptorName =
        topCaptorPigeons.find((p) => p.id === bestVelocityCaptorId)?.name ?? null;
      if (!bestVelocityCaptorName) {
        const bestCaptor = await db.pigeon.findUnique({
          where: { id: bestVelocityCaptorId },
          select: { name: true },
        });
        bestVelocityCaptorName = bestCaptor?.name ?? null;
      }
    }

    const byWeather: Record<string, number> = {};
    for (const r of weatherRows) if (r.weatherConditions !== null) byWeather[r.weatherConditions] = r._count;
    const byCapturedSex: Record<string, number> = {};
    for (const r of capturedSexRows) byCapturedSex[r.capturedSex] = r._count;

    const captureStats = {
      total: totalCaptures,
      thisMonth: capturesThisMonth,
      lastMonth: capturesLastMonth, // v4.3.3 (P1-17): tendencia real mes vs mes
      topCaptors,
      byWeather,
      byCapturedSex,
      // V5 Fase D (P3-4): correlación clima + rivalidades + velocidad
      weatherPerformance: byWeatherWithVelocity,
      windDirectionPerformance: byWindDirection,
      rivalries: byRival,
      bestVelocity,
      bestVelocityCaptorId,
      bestVelocityCaptorName,
    };

    // ============================================
    // 5. Estadísticas Financieras (sum en BD + date_trunc)
    // ============================================
    const typeAggRows = await db.transaction.groupBy({
      by: ['type'],
      where: { deletedAt: null, userId: user.id },
      _sum: { value: true },
    });
    let totalIncome = 0;
    let totalExpenses = 0;
    for (const row of typeAggRows) {
      const sum = row._sum.value ? Number(row._sum.value) : 0;
      if (row.type === 'SALE') totalIncome = sum;
      if (row.type === 'PURCHASE') totalExpenses = sum;
    }

    // Mayor venta / mayor compra: una fila por tipo (antes: todas las
    // transacciones ordenadas en memoria)
    const [biggestSaleRow, biggestPurchaseRow] = await Promise.all([
      db.transaction.findFirst({
        where: { deletedAt: null, userId: user.id, type: 'SALE' },
        orderBy: { value: 'desc' },
        select: { value: true, pigeonName: true, articleName: true },
      }),
      db.transaction.findFirst({
        where: { deletedAt: null, userId: user.id, type: 'PURCHASE' },
        orderBy: { value: 'desc' },
        select: { value: true, pigeonName: true, articleName: true },
      }),
    ]);
    const biggestSale = biggestSaleRow
      ? { value: Number(biggestSaleRow.value), name: biggestSaleRow.pigeonName || biggestSaleRow.articleName || 'N/A' }
      : null;
    const biggestPurchase = biggestPurchaseRow
      ? { value: Number(biggestPurchaseRow.value), name: biggestPurchaseRow.pigeonName || biggestPurchaseRow.articleName || 'N/A' }
      : null;

    // Tendencia mensual (últimos 6 meses) con date_trunc en PostgreSQL
    const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const trendNow = new Date();
    const monthlyMap = new Map<string, { income: number; expense: number }>();

    // Inicializar los últimos 6 meses (incluido el actual) en 0
    for (let i = 5; i >= 0; i--) {
      const d = new Date(trendNow.getFullYear(), trendNow.getMonth() - i, 1);
      monthlyMap.set(`${d.getFullYear()}-${d.getMonth()}`, { income: 0, expense: 0 });
    }

    // Agregación por mes y tipo en UNA query (antes: todas las filas en memoria)
    const trendStart = new Date(trendNow.getFullYear(), trendNow.getMonth() - 5, 1);
    const monthlyRows = await db.$queryRaw<Array<{ month: Date; type: string; total: unknown }>>`
      SELECT date_trunc('month', "createdAt") AS month, "type", SUM("value") AS total
      FROM "transactions"
      WHERE "userId" = ${user.id} AND "deletedAt" IS NULL AND "createdAt" >= ${trendStart}
      GROUP BY 1, 2`;
    for (const row of monthlyRows) {
      const d = new Date(row.month);
      const key = `${d.getFullYear()}-${d.getMonth()}`;
      const bucket = monthlyMap.get(key);
      if (!bucket) continue;
      const total = row.total === null ? 0 : Number(row.total);
      if (row.type === 'SALE') bucket.income += total;
      else if (row.type === 'PURCHASE') bucket.expense += total;
    }

    // Redondear a 2 decimales
    totalIncome = Math.round(totalIncome * 100) / 100;
    totalExpenses = Math.round(totalExpenses * 100) / 100;
    const netBalance = Math.round((totalIncome - totalExpenses) * 100) / 100;

    // Convertir el mapa a array ordenado por mes
    const monthlyTrend = Array.from(monthlyMap.entries()).map(([key, v]) => {
      const [year, month] = key.split('-').map(Number);
      return {
        name: MONTH_LABELS[month],
        income: Math.round(v.income * 100) / 100,
        expense: Math.round(v.expense * 100) / 100,
        year,
        month: month + 1,
      };
    });

    const financialStats = {
      totalIncome,
      totalExpenses,
      netBalance,
      biggestPurchase,
      biggestSale,
      monthlyTrend,
    };

    return NextResponse.json({
      pigeonStats,
      breedingStats,
      treatmentStats,
      captureStats,
      financialStats,
    });
  } catch (error) {
    console.error('Error al obtener estadísticas generales:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener las estadísticas' },
      { status: 500 }
    );
  }
}
