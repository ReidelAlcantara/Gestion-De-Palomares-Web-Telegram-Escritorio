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

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Buscar el usuario específico o el primero (para compatibilidad)
    let user = userId 
      ? await db.user.findUnique({ where: { id: userId } })
      : await db.user.findFirst();

    if (!user) {
      // Si no hay usuario, devolver todo en cero/vacío
      return NextResponse.json({
        pigeonStats: { total: 0, active: 0, inactive: 0, bySex: {}, byRole: {}, byColor: {}, byBreed: {} },
        breedingStats: { total: 0, active: 0, completed: 0, failed: 0, successRate: 0, avgChicksPerBreeding: 0, topPairs: [] },
        treatmentStats: { total: 0, active: 0, completed: 0, mostCommonDiseases: [], mostUsedMedications: [] },
        captureStats: { total: 0, thisMonth: 0, topCaptors: [], byWeather: {}, byCapturedSex: {} },
        financialStats: { totalIncome: 0, totalExpenses: 0, netBalance: 0, biggestPurchase: null, biggestSale: null },
      });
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
      db.pigeon.count({ where: { userId: user.id } }),
      db.pigeon.count({ where: { userId: user.id, status: 'ACTIVE' } }),
      db.pigeon.count({ where: { userId: user.id, status: 'INACTIVE' } }),
      db.pigeon.findMany({
        where: { userId: user.id },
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
      db.breeding.count({ where: { userId: user.id } }),
      db.breeding.count({
        where: { userId: user.id, state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } },
      }),
      db.breeding.count({ where: { userId: user.id, state: 'COMPLETED' } }),
      db.breeding.count({ where: { userId: user.id, state: 'FAILED' } }),
      db.breeding.findMany({
        where: { userId: user.id, state: 'COMPLETED' },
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
      db.treatment.count({ where: { userId: user.id } }),
      db.treatment.findMany({
        where: { userId: user.id },
        select: { disease: true, medication: true, startDate: true, endDate: true },
      }),
    ]);

    // Contar activos (endDate > hoy) y completados (endDate <= hoy)
    let activeTreatments = 0;
    let completedTreatments = 0;
    const diseaseCount: Record<string, number> = {};
    const medicationCount: Record<string, number> = {};

    for (const t of allTreatments) {
      if (t.endDate > now) {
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
      completed: completedTreatments,
      mostCommonDiseases,
      mostUsedMedications,
    };

    // ============================================
    // 4. Estadísticas de Capturas
    // ============================================
    const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [totalCaptures, capturesThisMonth, allCaptures] = await Promise.all([
      db.capture.count({ where: { userId: user.id } }),
      db.capture.count({ where: { userId: user.id, captureDate: { gte: firstOfMonth } } }),
      db.capture.findMany({
        where: { userId: user.id },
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
      topCaptors,
      byWeather: weatherCount,
      byCapturedSex: sexCount,
    };

    // ============================================
    // 5. Estadísticas Financieras
    // ============================================
    const transactions = await db.transaction.findMany({
      where: { userId: user.id },
      select: { type: true, value: true, itemType: true, articleName: true, pigeonName: true },
      orderBy: { createdAt: 'desc' },
    });

    let totalIncome = 0;
    let totalExpenses = 0;
    let biggestPurchase: { value: number; name: string } | null = null;
    let biggestSale: { value: number; name: string } | null = null;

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
    }

    // Redondear a 2 decimales
    totalIncome = Math.round(totalIncome * 100) / 100;
    totalExpenses = Math.round(totalExpenses * 100) / 100;
    const netBalance = Math.round((totalIncome - totalExpenses) * 100) / 100;

    const financialStats = {
      totalIncome,
      totalExpenses,
      netBalance,
      biggestPurchase,
      biggestSale,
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
