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

    // Obtener todas las transacciones del período
    const transactions = await db.transaction.findMany({
      where,
      select: {
        type: true,
        itemType: true,
        value: true,
        articleCategory: true,
      },
    });

    // Calcular totales
    let totalIncome = 0;
    let totalExpenses = 0;

    // Desglose por categoría
    const categoryBreakdown: Record<string, number> = {};

    for (const t of transactions) {
      const val = Number(t.value); // Convertir Decimal a number
      if (t.type === 'SALE') {
        totalIncome += val;
      } else {
        totalExpenses += val;
      }

      // Clave de categoría para el desglose
      const categoryKey = t.itemType === 'PIGEON'
        ? `Paloma`
        : (t.articleCategory || 'Otros artículos');

      if (!categoryBreakdown[categoryKey]) {
        categoryBreakdown[categoryKey] = 0;
      }

      // Ingreso o gasto por categoría
      if (t.type === 'SALE') {
        categoryBreakdown[categoryKey] += val;
      } else {
        categoryBreakdown[categoryKey] -= val;
      }
    }

    // Formatear desglose por categoría como array
    const byCategory = Object.entries(categoryBreakdown).map(
      ([name, amount]) => ({
        name,
        amount: Math.round(amount * 100) / 100,
        type: amount >= 0 ? 'income' : 'expense',
      })
    ).sort((a, b) => b.amount - a.amount);

    // Contar transacciones por tipo
    const purchaseCount = transactions.filter(t => t.type === 'PURCHASE').length;
    const saleCount = transactions.filter(t => t.type === 'SALE').length;

    // Mayor compra y mayor venta
    const purchases = transactions.filter(t => t.type === 'PURCHASE');
    const sales = transactions.filter(t => t.type === 'SALE');

    const maxPurchase = purchases.length > 0
      ? Math.max(...purchases.map(t => Number(t.value)))
      : 0;
    const maxSale = sales.length > 0
      ? Math.max(...sales.map(t => Number(t.value)))
      : 0;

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
