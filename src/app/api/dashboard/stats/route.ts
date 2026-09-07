// ============================================
// API: /api/dashboard/stats - Estadísticas del Dashboard
// ============================================
// GET - Retorna estadísticas generales para el dashboard.
//
// Incluye:
//   - totalPigeons: Total de palomas registradas (activas + inactivas)
//   - activePigeons: Palomas actualmente activas
//   - activeBreedings: Reproducciones activas (no completadas ni fallidas)
//   - recentTreatments: Tratamientos creados en los últimos 30 días
//   - capturesThisMonth: Capturas realizadas en el mes actual
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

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

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json(
        { error: 'User not found' },
        { status: 404 }
      );
    }

    // Ejecutar todas las consultas en paralelo para mejor rendimiento
    const [
      totalPigeons,
      activePigeons,
      activeBreedings,
      recentTreatments,
      capturesThisMonth,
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

      // Tratamientos creados en los últimos 30 días
      db.treatment.count({
        where: {
          userId: user.id,
          deletedAt: null,
          createdAt: {
            gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          },
        },
      }),

      // Capturas del mes actual
      db.capture.count({
        where: {
          userId: user.id,
          deletedAt: null,
          captureDate: {
            gte: new Date(new Date().getFullYear(), new Date().getMonth(), 1),
          },
        },
      }),
    ]);

    return NextResponse.json({
      totalPigeons,
      activePigeons,
      activeBreedings,
      recentTreatments,
      capturesThisMonth,
    });
  } catch (error) {
    console.error('Error al obtener estadísticas:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener las estadísticas' },
      { status: 500 }
    );
  }
}
