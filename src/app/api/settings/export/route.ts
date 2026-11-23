// ============================================
// API: /api/settings/export - Exportar Datos
// ============================================
// POST - Exporta todos los datos del usuario como JSON.
//
// Incluye: palomas, reproducciones, tratamientos, capturas,
// transacciones, listas configurables y estadísticas mensuales.
// Se usa para crear respaldos completos del palomar.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { extractUserId } from '@/lib/auth';

export async function POST(request: NextRequest) {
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

    // Consultar todos los datos del usuario en paralelo
    const [
      pigeons,
      breedings,
      treatments,
      treatmentPigeons,
      captures,
      transactions,
      configurableLists,
      monthlyStatistics,
      notifications,
      licenses,
      profileHistory,
    ] = await Promise.all([
      db.pigeon.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
      db.breeding.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
      db.treatment.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { createdAt: 'asc' },
      }),
      db.treatmentPigeon.findMany({
        where: { treatment: { userId: user.id } },
        orderBy: { createdAt: 'asc' },
      }),
      db.capture.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { captureDate: 'desc' },
      }),
      db.transaction.findMany({
        where: { userId: user.id, deletedAt: null },
        orderBy: { createdAt: 'desc' },
      }),
      db.configurableList.findMany({
        where: { userId: user.id },
        orderBy: { listType: 'asc', sortOrder: 'asc' },
      }),
      db.monthlyStatistics.findMany({
        where: { userId: user.id },
        orderBy: [{ year: 'asc' }, { month: 'asc' }],
      }),
      // v4.3.3 (P1-07 del informe): límites en las secciones de historial
      // que crecen sin techo — el resto (palomas, crías, tratamientos…)
      // son los datos que el usuario necesita restaurar y van completos.
      db.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      // v4.3.3 (P1-07): SIN licenseKey ni notes — el licenseKey es un
      // secreto (compartir el respaldo no debe regalar la clave) y notes
      // guarda referencias internas de cobros ('qvapay_charge:…'). El
      // import no restaura licencias, así que no se pierde nada útil.
      db.license.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          isActive: true,
          activatedAt: true,
          expiresAt: true,
          createdAt: true,
          updatedAt: true,
        },
      }),
      db.pigeonProfileHistory.findMany({
        where: { pigeon: { userId: user.id } },
        orderBy: { createdAt: 'desc' },
        take: 1000,
      }),
    ]);

    // Construir el objeto de exportación
    const exportData = {
      // Metadatos de la exportación
      exportDate: new Date().toISOString(),
      appVersion: APP_VERSION, // v4.2.0 (auditoría B16): versión real de la app
      appName: 'PalomaGest',
      // v4.3.3 (P1-22): versión del ESQUEMA de respaldo — el import la
      // valida para rechazar formatos incompatibles con un mensaje claro
      // (1 = respaldos pre-v4.3.3 sin schemaVersion, 2 = actual)
      schemaVersion: 2,
      // Datos del usuario
      user: {
        username: user.username,
        loftName: user.loftName,
        location: user.location,
        loftPhoto: user.loftPhoto,
      },
      // Módulos principales
      pigeons,
      breedings,
      treatments,
      treatmentPigeons,
      captures,
      transactions,
      // Configuración
      configurableLists,
      monthlyStatistics,
      notifications,
      licenses,
      profileHistory,
    };

    return NextResponse.json(exportData);
  } catch (error) {
    console.error('Error al exportar datos:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al exportar los datos' },
      { status: 500 }
    );
  }
}
