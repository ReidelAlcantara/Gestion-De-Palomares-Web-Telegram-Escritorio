// ============================================
// API: /api/statistics - Estadísticas Generales
// ============================================
// GET - Retorna estadísticas completas de todos los módulos.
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

    // ============================================
    // 1. Estadísticas de Palomas
    // ============================================
    const [
      totalPigeons,
      activePigeons,
      inactivePigeons,
      allPigeons,
    ] = await Promise.all([
      db.pigeon.count({ where: { deletedAt: null, userId: user.id } }),
      db.pigeon.count({ where: { deletedAt: null, userId: user.id, status: 'ACTIVE' } }),
      db.pigeon.count({ where: { deletedAt: null, userId: user.id, status: 'INACTIVE' } }),
      db.pigeon.findMany({
        where: { deletedAt: null, userId: user.id },
        select: { sex: true, role: true, color: true, breed: true },
      }),
    ]);

    // Agrupar palomas por sexo, rol, color y raza
    const bySex: Record<string, number> = {};
    const byRole: Record<string, number> = {};
    const byColor: Record<string, number> = {};
    const byBreed: Record<string, number> = {};

    for (const p of allPigeons) {
      bySex[p.sex] = (bySex[p.sex] || 0) + 1;
      byRole[p.role] = (byRole[p.role] || 0) + 1;
      if (p.color) byColor[p.color] = (byColor[p.color] || 0) + 1;
      if (p.breed) byBreed[p.breed] = (byBreed[p.breed] || 0) + 1;
    }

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
    // 2. Estadísticas de Reproducción
    // ============================================
    const [
      totalBreedings,
      activeBreedings,
      completedBreedings,
      failedBreedings,
      completedBreedingsWithChicks,
    ] = await Promise.all([
      db.breeding.count({ where: { deletedAt: null, userId: user.id } }),
      db.breeding.count({
        where: { deletedAt: null, userId: user.id, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
      }),
      db.breeding.count({ where: { deletedAt: null, userId: user.id, state: 'COMPLETED' } }),
      db.breeding.count({ where: { deletedAt: null, userId: user.id, state: 'FAILED' } }),
      db.breeding.findMany({
        where: { deletedAt: null, userId: user.id, state: 'COMPLETED' },
        include: { chicks: true, male: { select: { name: true } }, female: { select: { name: true } } },
      }),
    ]);

    // Calcular tasa de éxito: completadas / (completadas + fallidas)
    const totalTerminated = completedBreedings + failedBreedings;
    const successRate = totalTerminated > 0 ? Math.round((completedBreedings / totalTerminated) * 100) : 0;

    // Calcular promedio de pichones por reproducción completada
    const totalChicks = completedBreedingsWithChicks.reduce((sum, b) => sum + b.chicks.length, 0);
    const avgChicksPerBreeding = completedBreedings > 0 ? Math.round((totalChicks / completedBreedings) * 10) / 10 : 0;

    // Top parejas más productivas
    const topPairs = completedBreedingsWithChicks
      .map((b) => ({
        pair: `${b.male.name} × ${b.female.name}`,
        chicks: b.chicks.length,
      }))
      .sort((a, b) => b.chicks - a.chicks)
      .slice(0, 5);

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
    // 3. Estadísticas de Tratamientos
    // ============================================
    const now = new Date();
    const [totalTreatments, allTreatments] = await Promise.all([
      db.treatment.count({ where: { deletedAt: null, userId: user.id } }),
      db.treatment.findMany({
        where: { deletedAt: null, userId: user.id },
        select: { disease: true, medication: true, startDate: true, endDate: true },
      }),
    ]);

    // v4.3.13 (P1-09, verificación externa 2026-11-24): un tratamiento
    // PROGRAMADO para el futuro (startDate > hoy) ya no cuenta como
    // "activo" — antes solo se miraba endDate > now, así que uno que
    // empieza el mes que venía figuraba como activo HOY. Categorías:
    // activo = startDate <= now <= endDate; programado = startDate > now
    // (nueva, para que la UI pueda mostrarla); completado = endDate < now.
    let activeTreatments = 0;
    let scheduledTreatments = 0;
    let completedTreatments = 0;
    const diseaseCount: Record<string, number> = {};
    const medicationCount: Record<string, number> = {};

    for (const t of allTreatments) {
      const start = t.startDate as unknown as Date;
      const end = t.endDate as unknown as Date;
      if (start > now) {
        scheduledTreatments++;
      } else if (end >= now) {
        activeTreatments++;
      } else {
        completedTreatments++;
      }
      diseaseCount[t.disease] = (diseaseCount[t.disease] || 0) + 1;
      medicationCount[t.medication] = (medicationCount[t.medication] || 0) + 1;
    }

    // Top 5 enfermedades más comunes
    const mostCommonDiseases = Object.entries(diseaseCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    // Top 5 medicamentos más usados
    const mostUsedMedications = Object.entries(medicationCount)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 5)
      .map(([name, count]) => ({ name, count }));

    const treatmentStats = {
      total: totalTreatments,
      active: activeTreatments,
      scheduled: scheduledTreatments, // v4.3.13 (P1-09): futuros, aparte de activos
      completed: completedTreatments,
      mostCommonDiseases,
      mostUsedMedications,
    };

    // ============================================
    // 4. Estadísticas de Capturas
    // ============================================
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    // v4.3.3 (P1-17 del informe): mes anterior para la tendencia REAL
    // del KPI "Capturas Mes" (antes el badge mostraba +25% hardcodeado)
    const firstOfPrevMonth = new Date(now.getFullYear(), now.getMonth() - 1, 1);

    const [totalCaptures, capturesThisMonth, capturesLastMonth, allCaptures] = await Promise.all([
      db.capture.count({ where: { deletedAt: null, userId: user.id } }),
      db.capture.count({ where: { deletedAt: null, userId: user.id, captureDate: { gte: firstOfMonth } } }),
      db.capture.count({
        where: {
          deletedAt: null,
          userId: user.id,
          captureDate: { gte: firstOfPrevMonth, lt: firstOfMonth },
        },
      }),
      db.capture.findMany({
        where: { deletedAt: null, userId: user.id },
        select: {
          capturerPigeonId: true,
          weatherConditions: true,
          capturedSex: true,
          capturerPigeon: { select: { name: true } },
        },
      }),
    ]);

    // Top captores (top 5)
    const captorCount: Record<string, { name: string; count: number }> = {};
    const weatherCount: Record<string, number> = {};
    const sexCount: Record<string, number> = {};

    for (const c of allCaptures) {
      const captorId = c.capturerPigeonId;
      if (!captorCount[captorId]) {
        captorCount[captorId] = { name: c.capturerPigeon.name, count: 0 };
      }
      captorCount[captorId].count++;

      if (c.weatherConditions) {
        weatherCount[c.weatherConditions] = (weatherCount[c.weatherConditions] || 0) + 1;
      }
      sexCount[c.capturedSex] = (sexCount[c.capturedSex] || 0) + 1;
    }

    const topCaptors = Object.values(captorCount)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const captureStats = {
      total: totalCaptures,
      thisMonth: capturesThisMonth,
      lastMonth: capturesLastMonth, // v4.3.3 (P1-17): tendencia real mes vs mes
      topCaptors,
      byWeather: weatherCount,
      byCapturedSex: sexCount,
    };

    // ============================================
    // 5. Estadísticas Financieras
    // ============================================
    const transactions = await db.transaction.findMany({
      where: { deletedAt: null, userId: user.id },
      select: { type: true, value: true, itemType: true, articleName: true, pigeonName: true, createdAt: true },
      orderBy: { createdAt: 'desc' },
    });

    let totalIncome = 0;
    let totalExpenses = 0;
    let biggestPurchase: { value: number; name: string } | null = null;
    let biggestSale: { value: number; name: string } | null = null;

    // ============================================
    // Tendencia mensual (últimos 6 meses) con datos REALES
    // (antes el gráfico del frontend usaba datos mock)
    // ============================================
    const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
    const trendNow = new Date();
    const monthlyMap = new Map<string, { income: number; expense: number }>();

    // Inicializar los últimos 6 meses (incluido el actual) en 0
    for (let i = 5; i >= 0; i--) {
      const d = new Date(trendNow.getFullYear(), trendNow.getMonth() - i, 1);
      monthlyMap.set(`${d.getFullYear()}-${d.getMonth()}`, { income: 0, expense: 0 });
    }

    for (const t of transactions) {
      const val = Number(t.value); // Convertir Decimal a number
      if (t.type === 'SALE') {
        totalIncome += val;
        if (!biggestSale || val > biggestSale.value) {
          biggestSale = { value: val, name: t.pigeonName || t.articleName || 'N/A' };
        }
      } else if (t.type === 'PURCHASE') {
        totalExpenses += val;
        if (!biggestPurchase || val > biggestPurchase.value) {
          biggestPurchase = { value: val, name: t.pigeonName || t.articleName || 'N/A' };
        }
      }

      // Acumular en el bucket del mes correspondiente (si cae en la ventana)
      const created = new Date(t.createdAt);
      const key = `${created.getFullYear()}-${created.getMonth()}`;
      const bucket = monthlyMap.get(key);
      if (bucket) {
        if (t.type === 'SALE') bucket.income += val;
        else bucket.expense += val;
      }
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
