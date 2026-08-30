// ============================================
// API: SNAPSHOT MENSUAL DE ESTADÍSTICAS - PalomaGest
// GET /api/statistics/monthly-snapshot
// 
// Endpoint para cron job de Vercel. Se ejecuta el día 1 de cada mes.
// Calcula y guarda un snapshot de estadísticas del mes anterior.
// 
// Headers requeridos: Authorization: Bearer <CRON_SECRET>
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

// ============================================
// Secret de cron para proteger el endpoint
// ============================================
const CRON_SECRET = process.env.CRON_SECRET || '';

// ============================================
// GET - Generar snapshot del mes anterior
// ============================================
export async function GET(request: NextRequest) {
  // Verificar autorización (FAIL-CLOSED):
  // Si CRON_SECRET no está configurada, el endpoint queda bloqueado.
  // Vercel Cron Jobs envía automáticamente el header
  // `Authorization: Bearer $CRON_SECRET` cuando la variable existe.
  const authHeader = request.headers.get('Authorization');
  const expectedAuth = `Bearer ${CRON_SECRET}`;
  
  if (!CRON_SECRET || authHeader !== expectedAuth) {
    return NextResponse.json(
      { error: 'No autorizado' },
      { status: 401 }
    );
  }

  try {
    // Calcular mes anterior
    const now = new Date();
    const snapshotMonth = now.getMonth(); // 0-11 (enero = 0)
    const snapshotYear = now.getFullYear();
    
    // Si es enero, el mes anterior es diciembre del año pasado
    const targetMonth = snapshotMonth === 0 ? 11 : snapshotMonth - 1;
    const targetYear = snapshotMonth === 0 ? snapshotYear - 1 : snapshotYear;
    
    // Fechas de inicio y fin del mes objetivo
    const monthStart = new Date(targetYear, targetMonth, 1);
    const monthEnd = new Date(targetYear, targetMonth + 1, 0, 23, 59, 59);

    // Obtener todos los usuarios activos
    const users = await db.user.findMany();

    const results = {
      processed: 0,
      created: 0,
      updated: 0,
      errors: 0,
    };

    for (const user of users) {
      try {
        results.processed++;

        // Contar palomas al final del mes
        const totalPigeons = await db.pigeon.count({
          where: {
            userId: user.id,
            createdAt: {
              lte: monthEnd,
            },
          },
        });

        const activePigeons = await db.pigeon.count({
          where: {
            userId: user.id,
            status: 'ACTIVE',
            createdAt: {
              lte: monthEnd,
            },
          },
        });

        const inactivePigeons = await db.pigeon.count({
          where: {
            userId: user.id,
            status: 'INACTIVE',
            createdAt: {
              lte: monthEnd,
            },
          },
        });

        // Contar capturas del mes
        const totalCaptures = await db.capture.count({
          where: {
            userId: user.id,
            captureDate: {
              gte: monthStart,
              lte: monthEnd,
            },
          },
        });

        // Contar reproducciones
        const totalBreeding = await db.breeding.count({
          where: {
            userId: user.id,
            createdAt: {
              gte: monthStart,
              lte: monthEnd,
            },
          },
        });

        const completedBreeding = await db.breeding.count({
          where: {
            userId: user.id,
            state: 'COMPLETED',
            updatedAt: {
              gte: monthStart,
              lte: monthEnd,
            },
          },
        });

        // Contar tratamientos
        const totalTreatments = await db.treatment.count({
          where: {
            userId: user.id,
            createdAt: {
              gte: monthStart,
              lte: monthEnd,
            },
          },
        });

        // Calcular ingresos y gastos
        const transactions = await db.transaction.findMany({
          where: {
            userId: user.id,
            createdAt: {
              gte: monthStart,
              lte: monthEnd,
            },
          },
        });

        const totalIncome = transactions
          .filter(t => t.type === 'SALE')
          .reduce((sum, t) => sum + Number(t.value), 0);

        const totalExpenses = transactions
          .filter(t => t.type === 'PURCHASE')
          .reduce((sum, t) => sum + Number(t.value), 0);

        // Crear o actualizar snapshot
        await db.monthlyStatistics.upsert({
          where: {
            userId_year_month: {
              userId: user.id,
              year: targetYear,
              month: targetMonth + 1, // Guardar como 1-12
            },
          },
          update: {
            totalPigeons,
            activePigeons,
            inactivePigeons,
            totalCaptures,
            totalBreeding,
            completedBreeding,
            totalTreatments,
            totalIncome,
            totalExpenses,
            updatedAt: new Date(),
          },
          create: {
            userId: user.id,
            year: targetYear,
            month: targetMonth + 1, // Guardar como 1-12
            totalPigeons,
            activePigeons,
            inactivePigeons,
            totalCaptures,
            totalBreeding,
            completedBreeding,
            totalTreatments,
            totalIncome,
            totalExpenses,
          },
        });

        results.created++;

      } catch (error) {
        console.error(`Error procesando usuario ${user.id}:`, error);
        results.errors++;
      }
    }

    return NextResponse.json({
      success: true,
      message: `Snapshot del mes ${targetMonth + 1}/${targetYear} completado`,
      period: {
        year: targetYear,
        month: targetMonth + 1,
        start: monthStart.toISOString(),
        end: monthEnd.toISOString(),
      },
      results,
      timestamp: now.toISOString(),
    });

  } catch (error) {
    console.error('Error generando snapshot mensual:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
