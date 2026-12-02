// ============================================
// API: /api/dashboard/stats - Estadísticas del Dashboard
// ============================================
// GET - Retorna estadísticas generales para el dashboard.
//
// Incluye:
//   - totalPigeons: Total de palomas registradas (activas + inactivas)
//   - activePigeons: Palomas actualmente activas
//   - activeBreedings: Reproducciones activas (no completadas ni fallidas)
//   - activeTreatments: Tratamientos VIGENTES hoy (startDate <= hoy
//     <= endDate). v4.3.0: sustituye a recentTreatments (creados en 30
//     días), que seguía sumando tratamientos ya terminados e ignoraba
//     los vigentes iniciados antes de la ventana — el KPI "Salud" no
//     decía la verdad.
//   - capturesThisMonth: Capturas realizadas en el mes actual
//   - upcomingHatches: Eclosiones esperadas en los próximos 7 días
//     (expectedHatchDate en [hoy, hoy+7]), estados no cerrados
//   - overdueHatches: Eclosiones ATRASADAS (expectedHatchDate < hoy y
//     la cría sigue en EGGS_LAID/INCUBATING) — el palomero debe
//     actualizar el estado ("¿nacieron?")
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkReportRateLimit, reportQuotaResponse } from '@/lib/rate-limit';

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

    // Fase 3 (ítem 8): cuota por usuario antes de los 7 counts del KPI
    const quota = await checkReportRateLimit(userId, 'dashboard-stats');
    if (!quota.allowed) {
      return reportQuotaResponse(quota.retryAfter);
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Ventanas temporales (día completo: un tratamiento que termina hoy
    // sigue contando a las 23:59; uno que empieza hoy cuenta desde las 00:00)
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
    const inSevenDays = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);

    // Ejecutar todas las consultas en paralelo para mejor rendimiento
    const [
      totalPigeons,
      activePigeons,
      activeBreedings,
      activeTreatments,
      capturesThisMonth,
      upcomingHatches,
      overdueHatches,
    ] = await Promise.all([
      // Total de palomas (activas + inactivas) — v4.2.0 (auditoría B7):
      // respetar las tumbas del sync (antes los totales del Dashboard
      // no cuadraban con Estadísticas tras bajas offline)
      db.pigeon.count({
        where: { userId: user.id, deletedAt: null },
      }),

      // Palomas activas
      db.pigeon.count({
        where: { userId: user.id, status: 'ACTIVE', deletedAt: null },
      }),

      // Reproducciones activas (no completadas ni fallidas)
      db.breeding.count({
        where: {
          userId: user.id,
          deletedAt: null,
          state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] },
        },
      }),

      // Tratamientos vigentes HOY (v4.3.0: sustituye a "creados en 30 días")
      db.treatment.count({
        where: {
          userId: user.id,
          deletedAt: null,
          startDate: { lte: endOfToday },
          endDate: { gte: startOfToday },
        },
      }),

      // Capturas del mes actual
      db.capture.count({
        where: {
          userId: user.id,
          deletedAt: null,
          captureDate: {
            gte: new Date(now.getFullYear(), now.getMonth(), 1),
          },
        },
      }),

      // Eclosiones esperadas en los próximos 7 días. Solo se cierra con
      // COMPLETED/FAILED (CHICKS_BORN con fecha futura es raro pero
      // informativo: el usuario marcó nacimientos antes de lo previsto).
      db.breeding.count({
        where: {
          userId: user.id,
          deletedAt: null,
          state: { notIn: ['COMPLETED', 'FAILED'] },
          expectedHatchDate: { gte: startOfToday, lte: inSevenDays },
        },
      }),

      // Eclosiones atrasadas: la fecha esperada ya pasó y la cría sigue
      // en huevos/incubación — la acción del usuario es actualizar estado
      db.breeding.count({
        where: {
          userId: user.id,
          deletedAt: null,
          state: { in: ['EGGS_LAID', 'INCUBATING'] },
          expectedHatchDate: { lt: startOfToday },
        },
      }),
    ]);

    return NextResponse.json({
      totalPigeons,
      activePigeons,
      activeBreedings,
      activeTreatments,
      capturesThisMonth,
      upcomingHatches,
      overdueHatches,
    });
  } catch (error) {
    console.error('Error al obtener estadísticas:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener las estadísticas' },
      { status: 500 }
    );
  }
}
