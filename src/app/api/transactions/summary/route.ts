// ============================================
// API: /api/transactions/summary - Resumen Financiero
// ============================================
// GET - Retorna resumen financiero del palomar:
//   - totalIncome: total de ingresos (ventas)
//   - totalExpenses: total de gastos (compras)
//   - netBalance: balance neto (ingresos - gastos)
//   - byCategory: desglose por categoría
//
// Parámetros de query opcionales:
//   - period: 'month' o 'year' (por defecto: 'all')
//   - date: fecha de referencia en formato ISO (por defecto: hoy)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkReportRateLimit, reportQuotaResponse } from '@/lib/rate-limit';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // Fase 3 (ítem 8): cuota por usuario antes de los groupBy del resumen
    const quota = await checkReportRateLimit(userId, 'transactions-summary');
    if (!quota.allowed) {
      return reportQuotaResponse(quota.retryAfter);
    }

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'all';
    const dateStr = searchParams.get('date');

    // Determinar el rango de fechas según el período
    const referenceDate = dateStr ? new Date(dateStr) : new Date();
    let startDate: Date | undefined;

    if (period === 'month') {
      // Primer día del mes
      startDate = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
    } else if (period === 'year') {
      // Primer día del año
      startDate = new Date(referenceDate.getFullYear(), 0, 1);
    }

    // Construir cláusula WHERE para rango de fechas
    const where: Record<string, unknown> = {
      userId, // filtro estricto por usuario (Fase 0)
      deletedAt: null, // soft delete (v3.8.0): excluir tumbas
    };
    if (startDate) {
      where.createdAt = { gte: startDate };
    }

    // v4.3.3 (P2-21 del informe): agregados en SQL en vez de findMany de
    // TODAS las filas — el resumen cargaba el historial completo en
    // memoria para calcular 6 números. groupBy devuelve solo los grupos
    // distintos (tipos y categorías), O(1) respecto al volumen.
    const [typeAgg, categoryAgg] = await Promise.all([
      // Por tipo (SALE/PURCHASE): suma, conteo y máximo
      db.transaction.groupBy({
        by: ['type'],
        where,
        _count: { _all: true },
        _sum: { value: true },
        _max: { value: true },
      }),
      // Por type+categoría: para el desglose con signo (ventas +, compras −)
      db.transaction.groupBy({
        by: ['type', 'itemType', 'articleCategory'],
        where,
        _sum: { value: true },
      }),
    ]);

    let totalIncome = 0;
    let totalExpenses = 0;
    let purchaseCount = 0;
    let saleCount = 0;
    let maxPurchase = 0;
    let maxSale = 0;

    for (const g of typeAgg) {
      const sum = Number(g._sum.value ?? 0);
      const max = Number(g._max.value ?? 0);
      if (g.type === 'SALE') {
        totalIncome = sum;
        saleCount = g._count._all;
        maxSale = max;
      } else {
        totalExpenses = sum;
        purchaseCount = g._count._all;
        maxPurchase = max;
      }
    }

    // Desglose por categoría: neto con signo por grupo type+categoría
    const categoryBreakdown: Record<string, number> = {};
    for (const g of categoryAgg) {
      const val = Number(g._sum.value ?? 0);
      const categoryKey =
        g.itemType === 'PIGEON' ? 'Paloma' : (g.articleCategory || 'Otros artículos');
      categoryBreakdown[categoryKey] = (categoryBreakdown[categoryKey] ?? 0) + (g.type === 'SALE' ? val : -val);
    }

    // Formatear desglose por categoría como array
    const byCategory = Object.entries(categoryBreakdown).map(
      ([name, amount]) => ({
        name,
        amount: Math.round(amount * 100) / 100,
        type: amount >= 0 ? 'income' : 'expense',
      })
    ).sort((a, b) => b.amount - a.amount);

    return NextResponse.json({
      totalIncome: Math.round(totalIncome * 100) / 100,
      totalExpenses: Math.round(totalExpenses * 100) / 100,
      netBalance: Math.round((totalIncome - totalExpenses) * 100) / 100,
      purchaseCount,
      saleCount,
      maxPurchase,
      maxSale,
      byCategory,
      period,
    });
  } catch (error) {
    console.error('Error al obtener resumen financiero:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener el resumen financiero' },
      { status: 500 }
    );
  }
}
