// ============================================
// API: /api/settings/reset - Reiniciar Todos los Datos
// ============================================
// POST - Elimina TODOS los datos del usuario.
//
// ⚠️ ESTA OPERACIÓN ES IRREVERSIBLE ⚠️
// Se requiere el parámetro "confirm" con valor "RESET" en el cuerpo.
// Elimina en orden correcto para respetar las restricciones FK:
//   1. Historial de perfil de palomas
//   2. Planes de tratamiento y asociaciones
//   3. Capturas, transacciones, notificaciones, licencias
//   4. Reproducciones, tratamientos
//   5. Palomas
//   6. Listas configurables
//   7. Estadísticas mensuales
//   8. Finalmente: el usuario
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();

    // Verificar confirmación
    if (!body.confirm || body.confirm !== 'RESET') {
      return NextResponse.json(
        { error: 'Se requiere confirmación. Envía { "confirm": "RESET" } en el cuerpo de la solicitud.' },
        { status: 400 }
      );
    }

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

    // ============================================
    // Eliminar datos en orden (respetando FK)
    // ============================================
    // 1. Historial de perfil (depende de palomas)
    await db.pigeonProfileHistory.deleteMany({
      where: { pigeon: { userId: user.id } },
    });

    // 2. Planes de tratamiento y asociaciones
    await db.treatmentPlan.deleteMany({
      where: { treatment: { userId: user.id } },
    });
    await db.treatmentPigeon.deleteMany({
      where: { treatment: { userId: user.id } },
    });

    // 3. Capturas, transacciones, notificaciones, licencias
    await Promise.all([
      db.capture.deleteMany({ where: { userId: user.id } }),
      db.transaction.deleteMany({ where: { userId: user.id } }),
      db.notification.deleteMany({ where: { userId: user.id } }),
      db.license.deleteMany({ where: { userId: user.id } }),
    ]);

    // 4. Reproducciones y tratamientos
    await Promise.all([
      db.breeding.deleteMany({ where: { userId: user.id } }),
      db.treatment.deleteMany({ where: { userId: user.id } }),
    ]);

    // 5. Palomas
    await db.pigeon.deleteMany({ where: { userId: user.id } });

    // 6. Listas configurables y estadísticas mensuales
    await Promise.all([
      db.configurableList.deleteMany({ where: { userId: user.id } }),
      db.monthlyStatistics.deleteMany({ where: { userId: user.id } }),
    ]);

    // 7. Estado de sync offline y log de operaciones (v3.8.0, sin FK a users)
    await Promise.all([
      db.syncState.deleteMany({ where: { userId: user.id } }),
      db.syncOpLog.deleteMany({ where: { userId: user.id } }),
    ]);

    // 8. Eliminar el usuario
    await db.user.delete({ where: { id: user.id } });

    return NextResponse.json({
      message: 'Todos los datos han sido eliminados exitosamente. La aplicación ha sido reiniciada a su estado inicial.',
      deletedUser: user.username,
    });
  } catch (error) {
    console.error('Error al reiniciar datos:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al reiniciar los datos' },
      { status: 500 }
    );
  }
}
