// ============================================
// API: /api/admin/stats v2 — Panel Super Admin
// ============================================
// GET - Recopila TODAS las estadísticas y configuraciones del
// ecosistema PalomaGest para el panel del dueño:
//
//   1. Comunidad: usuarios totales/nuevos (7d y 30d), premium,
//      verificados por email, con identidad Telegram vs QvaPay.
//   2. Datos: palomas (activas/bajas, por sexo), reproducciones
//      (por estado), tratamientos (activos/históricos), capturas
//      (totales/mes), transacciones (compras/ventas + volumen
//      económico agregado).
//   3. Negocio: licencias activas/expiradas por tipo, solicitudes
//      pendientes de aprobación, cargos QvaPay/Stars, mercado
//      (publicaciones activas/vendidas + GMV).
//   4. Gamificación: competiciones por estado, resultados subidos,
//      puntos emitidos/canjeados.
//   5. Sistema: notificaciones por estado, planes de tratamiento
//      pendientes, salud de la BD (latencia del ping), estado del
//      canal de Telegram, versión de la app.
//   6. Actividad reciente: últimos eventos de los usuarios (para
//      el feed "últimos registros").
//
// Solo accesible si el usuario es el administrador
// (ADMIN_TELEGRAM_ID o ADMIN_EMAIL — ver src/lib/auth.ts).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { APP_VERSION } from '@/lib/version';
import { checkReportRateLimit, reportQuotaResponse } from '@/lib/rate-limit';

// Ventanas de actividad
const DAY_MS = 24 * 60 * 60 * 1000;

export async function GET(request: NextRequest) {
  try {
    // 1. Extraer ID de usuario (verifica token JWT o initData)
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Verificar que el usuario exista
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { telegramId: true },
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // 3. Verificar permisos de administrador
    if (!(await isAdminUser(userId))) {
      return NextResponse.json({ error: 'Forbidden. Solo administrador.' }, { status: 403 });
    }

    // Fase 3 (ítem 8): cuota por administrador ANTES de la batería de
    // counts (40+ queries por carga del panel admin)
    const quota = await checkReportRateLimit(userId, 'admin-stats');
    if (!quota.allowed) {
      return reportQuotaResponse(quota.retryAfter);
    }

    const now = new Date();
    const now7d = new Date(now.getTime() - 7 * DAY_MS);
    const now30d = new Date(now.getTime() - 30 * DAY_MS);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    // ============================================
    // 4. Comunidad + Datos + Negocio + Gamificación
    //    (una tanda de counts paralelos)
    // ============================================
    const [
      // Comunidad
      totalUsers,
      newUsers7d,
      newUsers30d,
      telegramUsers,
      qvaPayUsers,
      emailAccounts,
      // Palomas
      totalPigeons,
      activePigeons,
      inactivePigeons,
      malePigeons,
      femalePigeons,
      // Reproducciones
      totalBreedings,
      breedingsInCourse,
      breedingsCompleted,
      breedingsFailed,
      chicksBorn,
      // Tratamientos
      totalTreatments,
      activeTreatments,
      // Capturas
      totalCaptures,
      capturesThisMonth,
      // Transacciones
      totalTransactions,
      purchases,
      sales,
      // Licencias
      activeLicenses,
      expiredLicenses,
      pendingLicenseRequests,
      starsLicenses,
      qvapayLicenses,
      giftLicenses,
      manualLicenses,
      qvapayCharges,
      // Mercado
      activeListings,
      soldListings,
      // Gamificación
      totalCompetitions,
      scheduledCompetitions,
      inProgressCompetitions,
      completedCompetitions,
      competitionResults,
      usersWithPoints,
      // Sistema
      pendingNotifications,
      sentNotifications,
      failedNotifications,
      pendingTreatmentPlans,
    ] = await Promise.all([
      // Comunidad
      db.user.count(),
      db.user.count({ where: { createdAt: { gte: now7d } } }),
      db.user.count({ where: { createdAt: { gte: now30d } } }),
      db.user.count({ where: { NOT: { telegramId: null } } }),
      db.user.count({ where: { NOT: { qvaPayUuid: null } } }),
      db.emailAccount.count(),
      // Palomas
      db.pigeon.count({ where: { deletedAt: null } }),
      db.pigeon.count({ where: { deletedAt: null, status: 'ACTIVE' } }),
      db.pigeon.count({ where: { deletedAt: null, status: 'INACTIVE' } }),
      db.pigeon.count({ where: { deletedAt: null, sex: 'MALE' } }),
      db.pigeon.count({ where: { deletedAt: null, sex: 'FEMALE' } }),
      // Reproducciones
      db.breeding.count({ where: { deletedAt: null } }),
      db.breeding.count({ where: { state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] } } }),
      db.breeding.count({ where: { state: 'COMPLETED' } }),
      db.breeding.count({ where: { state: 'FAILED' } }),
      db.pigeon.count({ where: { deletedAt: null, role: 'CHICK' } }),
      // Tratamientos
      db.treatment.count({ where: { deletedAt: null } }),
      db.treatment.count({ where: { deletedAt: null, startDate: { lte: now }, endDate: { gte: now } } }),
      // Capturas
      db.capture.count({ where: { deletedAt: null } }),
      db.capture.count({ where: { deletedAt: null, captureDate: { gte: monthStart } } }),
      // Transacciones
      db.transaction.count({ where: { deletedAt: null } }),
      db.transaction.count({ where: { deletedAt: null, type: 'PURCHASE' } }),
      db.transaction.count({ where: { deletedAt: null, type: 'SALE' } }),
      // Licencias
      db.license.count({ where: { isActive: true, expiresAt: { gte: now } } }),
      db.license.count({ where: { OR: [{ isActive: false }, { expiresAt: { lt: now } }] } }),
      db.licenseRequest.count({ where: { status: 'PENDING' } }),
      db.license.count({ where: { type: 'STARS' } }),
      db.license.count({ where: { type: 'QVAPAY' } }),
      db.license.count({ where: { type: 'GIFT' } }),
      db.license.count({ where: { type: 'MANUAL' } }),
      db.qvaPayCharge.count(),
      // Mercado
      db.marketListing.count({ where: { status: 'ACTIVE' } }),
      db.marketListing.count({ where: { status: 'SOLD' } }),
      // Gamificación
      db.competition.count(),
      db.competition.count({ where: { status: 'SCHEDULED' } }),
      db.competition.count({ where: { status: 'IN_PROGRESS' } }),
      db.competition.count({ where: { status: 'COMPLETED' } }),
      db.competitionResult.count(),
      db.userPoints.count(),
      // Sistema
      db.notification.count({ where: { status: 'PENDING' } }),
      db.notification.count({ where: { status: 'SENT' } }),
      db.notification.count({ where: { status: 'FAILED' } }),
      db.treatmentPlan.count({ where: { status: 'PENDING' } }),
    ]);

    // ============================================
    // 5. Agregados económicos (aggregate: sum de Decimal)
    // ============================================
    const [purchaseVolume, salesVolume, marketVolume, pointsAgg] = await Promise.all([
      db.transaction.aggregate({ _sum: { value: true }, where: { deletedAt: null, type: 'PURCHASE' } }),
      db.transaction.aggregate({ _sum: { value: true }, where: { deletedAt: null, type: 'SALE' } }),
      db.marketListing.aggregate({ _sum: { price: true }, where: { status: 'SOLD' } }),
      db.userPoints.aggregate({ _sum: { totalPoints: true, pointsRedeemed: true } }),
    ]);

    // Usuarios premium = usuarios con al menos una licencia activa no expirada
    const premiumUsers = await db.license
      .findMany({
        where: { isActive: true, expiresAt: { gte: now }, userId: { not: null } },
        select: { userId: true },
        distinct: ['userId'],
      })
      .then((rows) => new Set(rows.map((r) => r.userId)).size)
      .catch(() => 0);

    // ============================================
    // 6. Actividad reciente global: últimos 8 usuarios + últimos
    //    eventos por entidad (para el feed del panel)
    // ============================================
    const [recentUsers, recentPigeons, recentBreedings, recentTreatments, recentCaptures, recentSalesTx] =
      await Promise.all([
        db.user.findMany({
          orderBy: { createdAt: 'desc' },
          take: 8,
          select: {
            id: true,
            username: true,
            loftName: true,
            telegramId: true,
            qvaPayUuid: true,
            createdAt: true,
          },
        }),
        db.pigeon.findMany({
          orderBy: { createdAt: 'desc' },
          take: 6,
          where: { deletedAt: null },
          select: { name: true, createdAt: true, user: { select: { username: true, loftName: true } } },
        }),
        db.breeding.findMany({
          orderBy: { createdAt: 'desc' },
          take: 6,
          where: { deletedAt: null },
          select: { state: true, createdAt: true, user: { select: { username: true, loftName: true } } },
        }),
        db.treatment.findMany({
          orderBy: { createdAt: 'desc' },
          take: 6,
          where: { deletedAt: null },
          select: { disease: true, createdAt: true, user: { select: { username: true, loftName: true } } },
        }),
        db.capture.findMany({
          orderBy: { createdAt: 'desc' },
          take: 6,
          where: { deletedAt: null },
          select: { capturedName: true, captureDate: true, user: { select: { username: true, loftName: true } } },
        }),
        db.transaction.findMany({
          orderBy: { createdAt: 'desc' },
          take: 6,
          where: { deletedAt: null },
          select: { type: true, itemType: true, value: true, createdAt: true, user: { select: { username: true, loftName: true } } },
        }),
      ]);

    // ============================================
    // 7. Salud del sistema: ping a la BD con latencia
    // ============================================
    const healthStart = Date.now();
    let dbLatencyMs: number;
    let dbOk = true;
    try {
      await db.$queryRaw`SELECT 1`;
      dbLatencyMs = Date.now() - healthStart;
    } catch {
      dbOk = false;
      dbLatencyMs = Date.now() - healthStart;
    }

    // Estado del canal de Telegram (solo si está configurado — no
    // enviamos nada, solo reportamos la configuración presente)
    const telegramConfigured = !!(process.env.TELEGRAM_BOT_TOKEN && process.env.ADMIN_TELEGRAM_ID);

    // Licencias que expiran en los próximos 30 días (alerta temprana)
    const expiringLicenses = await db.license
      .count({ where: { isActive: true, expiresAt: { gte: now, lte: new Date(now.getTime() + 30 * DAY_MS) } } })
      .catch(() => 0);

    return NextResponse.json({
      success: true,
      generatedAt: new Date().toISOString(),
      appVersion: APP_VERSION,
      stats: {
        // --- Comunidad ---
        totalUsers,
        newUsers7d,
        newUsers30d,
        premiumUsers,
        telegramUsers,
        qvaPayUsers,
        emailAccounts,
        // --- Palomas ---
        totalPigeons,
        activePigeons,
        inactivePigeons,
        malePigeons,
        femalePigeons,
        // --- Reproducciones ---
        totalBreedings,
        breedingsInCourse,
        breedingsCompleted,
        breedingsFailed,
        chicksBorn,
        // --- Tratamientos ---
        totalTreatments,
        activeTreatments,
        // --- Capturas ---
        totalCaptures,
        capturesThisMonth,
        // --- Transacciones ---
        totalTransactions,
        purchases,
        sales,
        purchaseVolume: purchaseVolume._sum.value?.toString() ?? '0',
        salesVolume: salesVolume._sum.value?.toString() ?? '0',
        // --- Licencias / Negocio ---
        activeLicenses,
        expiredLicenses,
        pendingLicenseRequests,
        expiringLicenses,
        starsLicenses,
        qvapayLicenses,
        giftLicenses,
        manualLicenses,
        qvapayCharges,
        // --- Mercado ---
        activeListings,
        soldListings,
        marketVolume: marketVolume._sum.price?.toString() ?? '0',
        // --- Gamificación ---
        totalCompetitions,
        scheduledCompetitions,
        inProgressCompetitions,
        completedCompetitions,
        competitionResults,
        usersWithPoints,
        pointsInCirculation: pointsAgg._sum.totalPoints ?? 0,
        pointsRedeemed: pointsAgg._sum.pointsRedeemed ?? 0,
        // --- Sistema ---
        pendingNotifications,
        sentNotifications,
        failedNotifications,
        pendingTreatmentPlans,
        dbLatencyMs,
        dbOk,
        telegramConfigured,
      },
      activity: {
        recentUsers: recentUsers.map((u) => ({
          username: u.username,
          loftName: u.loftName,
          identity: u.telegramId ? 'Telegram' : u.qvaPayUuid ? 'QvaPay' : 'Local',
          createdAt: u.createdAt,
        })),
        recentPigeons: recentPigeons.map((p) => ({
          name: p.name,
          owner: p.user.loftName || p.user.username,
          createdAt: p.createdAt,
        })),
        recentBreedings: recentBreedings.map((b) => ({
          state: b.state,
          owner: b.user.loftName || b.user.username,
          createdAt: b.createdAt,
        })),
        recentTreatments: recentTreatments.map((t) => ({
          disease: t.disease,
          owner: t.user.loftName || t.user.username,
          createdAt: t.createdAt,
        })),
        recentCaptures: recentCaptures.map((c) => ({
          capturedName: c.capturedName,
          owner: c.user.loftName || c.user.username,
          captureDate: c.captureDate,
        })),
        recentSalesTx: recentSalesTx.map((t) => ({
          type: t.type,
          itemType: t.itemType,
          value: t.value?.toString() ?? '0',
          owner: t.user.loftName || t.user.username,
          createdAt: t.createdAt,
        })),
      },
    });
  } catch (error) {
    console.error('Error al obtener estadísticas de admin:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
