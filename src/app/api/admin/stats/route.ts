// ============================================
// API: /api/admin/stats - Estadísticas de Administrador
// ============================================
// GET - Obtiene estadísticas globales de la aplicación
// Solo accesible si el usuario es el administrador
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // 1. Extraer ID de usuario (que verifica token JWT o initData)
    const userId = await extractUserId(request);
    
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // 2. Verificar que el usuario exista
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { telegramId: true }
    });

    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // 3. Verificar permisos de administrador (v4.2.0, auditoría B1:
    // isAdminUser acepta ADMIN_TELEGRAM_ID y ADMIN_EMAIL — antes un
    // admin de correo no podía ver las estadísticas)
    if (!(await isAdminUser(userId))) {
      return NextResponse.json({ error: 'Forbidden. Solo administrador.' }, { status: 403 });
    }

    // 4. Si es admin, recopilar todas las estadísticas globales
    const [
      totalUsers,
      totalPigeons,
      totalBreedings,
      totalTreatments,
      totalCaptures,
      totalTransactions,
      totalPremiumUsers
    ] = await Promise.all([
      db.user.count(),
      db.pigeon.count(),
      db.breeding.count(),
      db.treatment.count(),
      db.capture.count(),
      db.transaction.count(),
      db.license.count({ where: { isActive: true } })
    ]);

    return NextResponse.json({
      success: true,
      stats: {
        totalUsers,
        totalPremiumUsers,
        totalPigeons,
        totalBreedings,
        totalTreatments,
        totalCaptures,
        totalTransactions
      }
    });

  } catch (error) {
    console.error('Error al obtener estadísticas de admin:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
