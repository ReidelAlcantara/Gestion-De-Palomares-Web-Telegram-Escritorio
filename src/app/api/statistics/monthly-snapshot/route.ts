// ============================================
// API: SNAPSHOT MENSUAL DE ESTADÍSTICAS - PalomaGest
// GET /api/statistics/monthly-snapshot
//
// Endpoint para cron job de Vercel. Se ejecuta el día 1 de cada mes.
// Calcula y guarda un snapshot de estadísticas del mes anterior.
//
// Headers requeridos: Authorization: Bearer <CRON_SECRET>
//
// P1-16 (I-4, auditoría 2026-11-10): antes cargaba TODOS los usuarios
// de una vez y ejecutaba 9 queries por usuario sin límite (N+1 sin
// techo). Ahora:
//   - Usuarios por LOTES (take 50 + cursor): memoria acotada
//   - groupBy: los 3 counts de palomas → 1 query; las transacciones
//     se agregan en la BD en vez de traer todas las filas a JS
//   - PRESUPUESTO DE TIEMPO: si el lote va a agotar el maxDuration
//     (30 s), se detiene con stoppedEarly:true — los usuarios que
//     falten se completan en cualquier rerun (el upsert por
//     (userId, year, month) es idempotente y el rango del mes no
//     cambia)
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

// ============================================
// Secret de cron para proteger el endpoint
// ============================================
const CRON_SECRET = process.env.CRON_SECRET || '';

// Lote de usuarios por iteración y presupuesto de tiempo (el
// maxDuration de vercel.json es 30 s — margen para serializar la
// respuesta y el cold start)
const USER_BATCH = 50;
const TIME_BUDGET_MS = 24_000;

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

    const results = {
      processed: 0,
      created: 0,
      skipped: 0, // v4.3.14 (P1-19): snapshot ya existente — conservado
      errors: 0,
      stoppedEarly: false, // P1-16: presupuesto de tiempo agotado
    };

    const startedAt = Date.now();
    let cursor: string | undefined = undefined;

    // P1-16: lotes con take + cursor (antes: findMany sin límite)
    for (;;) {
      const users = await db.user.findMany({
        take: USER_BATCH,
        ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
        select: { id: true },
        orderBy: { id: 'asc' },
      });
      if (users.length === 0) break;
      cursor = users[users.length - 1].id;

      for (const user of users) {
        try {
          results.processed++;

          // P1-16: los 3 counts de palomas en UN groupBy (antes: 3
          // counts separados por estado)
          // v4.3.14 (P1-19, 3ª verificación externa): snapshot histórico
          // REAL, corregido según el informe. El criterio v4.3.13
          // (groupBy por status actual + OR de bajaDate) estaba MAL:
          // una paloma creada en enero y vendida en marzo DESAPARECÍA
          // del snapshot de enero (status INACTIVE actual + bajaDate >
          // fin de enero → ninguna rama del OR) cuando en enero estaba
          // activa. Criterio correcto, independiente del status actual:
          //   ACTIVA al cierre  = createdAt <= fin  Y  (bajaDate nula O bajaDate > fin)
          //   INACTIVA al cierre = bajaDate <= fin  (ya estaba dada de baja)
          // Decisión sobre borradas definitivas (deletedAt): NO cuentan
          // (se excluyen) — una paloma hard-deleted deja de existir en
          // el histórico; las bajas (INACTIVE) sí cuentan como estaban.
          // Se implementan como DOS counts (el groupBy no puede
          // expresar "bajaDate nula o > fin" por el status actual).
          const pigeonBase = {
            userId: user.id,
            createdAt: { lte: monthEnd },
            deletedAt: null,
          };
          const [activePigeons, inactivePigeons] = await Promise.all([
            db.pigeon.count({
              where: {
                ...pigeonBase,
                OR: [{ bajaDate: null }, { bajaDate: { gt: monthEnd } }],
              },
            }),
            db.pigeon.count({
              where: {
                ...pigeonBase,
                bajaDate: { lte: monthEnd },
              },
            }),
          ]);
          const totalPigeons = activePigeons + inactivePigeons;

          // Contar capturas del mes
          // v4.3.19 (P1-19, 5ª verificación): deletedAt: null en los cinco
          // conteos/groupBy — las estadísticas vivas ya filtraban tumbas;
          // el snapshot contaba capturas/cruces/tratamientos borrados y
          // SUMABA transacciones borradas a ingresos/gastos. Al ser
          // create-only, el error quedaba congelado en el mes.
          const totalCaptures = await db.capture.count({
            where: {
              userId: user.id,
              deletedAt: null,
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
              deletedAt: null,
              createdAt: {
                gte: monthStart,
                lte: monthEnd,
              },
            },
          });

          const completedBreeding = await db.breeding.count({
            where: {
              userId: user.id,
              deletedAt: null,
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
              deletedAt: null,
              createdAt: {
                gte: monthStart,
                lte: monthEnd,
              },
            },
          });

          // P1-16: ingresos/gastos agregados EN LA BD (antes: findMany
          // de todas las transacciones del mes a JS para sumarlas)
          const txGroups = await db.transaction.groupBy({
            by: ['type'],
            where: {
              userId: user.id,
              deletedAt: null,
              createdAt: {
                gte: monthStart,
                lte: monthEnd,
              },
            },
            _sum: { value: true },
          });
          const totalIncome = Number(txGroups.find((g) => g.type === 'SALE')?._sum.value ?? 0);
          const totalExpenses = Number(txGroups.find((g) => g.type === 'PURCHASE')?._sum.value ?? 0);

          // v4.3.14 (P1-19, 3ª verificación): CREAR-ÚNICAMENTE. El
          // upsert con update:{} recalculaba snapshots ya creados y un
          // rerun del cron REESCRIBÍA la foto original con datos
          // actuales (p.ej. tras una venta, los meses previos
          // "perdían" esa paloma). Un snapshot existente queda
          // congelado: la historia no se reescribe. Pendientes de un
          // run cortado por presupuesto se completan en el rerun
          // (cada usuario cae en create O en "ya existe", nunca en
          // update).
          try {
            await db.monthlyStatistics.create({
              data: {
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
          } catch (createError) {
            const message = createError instanceof Error ? createError.message : String(createError);
            const alreadyExists =
              message.includes('Unique constraint') || message.includes('P2002');
            if (alreadyExists) {
              results.skipped++;
            } else {
              throw createError;
            }
          }
        } catch (error) {
          // B3 (item 7): sin user.id — el error conserva el contexto operativo
          // (usuario del bucle identificado por fila en BD), el log no filtra.
          console.error('Error procesando usuario en el snapshot mensual:', error);
          results.errors++;
        }
      }

      // P1-16: presupuesto de tiempo — cortar ANTES de agotar el
      // maxDuration; lo que falte se completa en cualquier rerun
      // (upsert idempotente, rango del mes inmutable)
      if (Date.now() - startedAt > TIME_BUDGET_MS) {
        results.stoppedEarly = true;
        break;
      }
    }

    return NextResponse.json({
      success: true,
      message: `Snapshot del mes ${targetMonth + 1}/${targetYear} ${
        results.stoppedEarly ? 'PARCIAL (presupuesto de tiempo — rerun para completar)' : 'completado'
      } — ${results.created} creados, ${results.skipped} ya existentes (conservados sin recálculo)`,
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
