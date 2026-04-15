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

    // Buscar el usuario específico o el primero (para compatibilidad)
    let user = userId 
      ? await db.user.findUnique({ where: { id: userId } })
      : await db.user.findFirst();

    if (!user) {
      // Si no hay usuario, devolver ceros
      return NextResponse.json({
        totalPigeons: 0,
        activePigeons: 0,
        activeBreedings: 0,
        recentTreatments: 0,
        capturesThisMonth: 0,
      });
    }

    // Ejecutar todas las consultas en paralelo para mejor rendimiento
    const [
      totalPigeons,
      activePigeons,
      activeBreedings,
      recentTreatments,
      capturesThisMonth,
    ] = await Promise.all([
      // Total de palomas (activas + inactivas)
      db.pigeon.count({
        where: { userId: user.id },
      }),

      // Palomas activas
      db.pigeon.count({
        where: { userId: user.id, status: 'ACTIVE' },
      }),

      // Reproducciones activas (no completadas ni fallidas)
      db.breeding.count({
        where: {
          userId: user.id,
          state: { in: ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'] },
        },
      }),

      // Tratamientos creados en los últimos 30 días
      db.treatment.count({
        where: {
          userId: user.id,
          createdAt: {
            gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
          },
        },
      }),

      // Capturas del mes actual
      db.capture.count({
        where: {
          userId: user.id,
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
