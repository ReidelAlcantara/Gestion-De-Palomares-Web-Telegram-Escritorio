// ============================================
// API: /api/settings/export - Exportar Datos
// ============================================
// POST - Exporta todos los datos del usuario como JSON.
//
// Incluye: palomas, reproducciones, tratamientos, capturas,
// transacciones, listas configurables y estadísticas mensuales.
// Se usa para crear respaldos completos del palomar.
// v4.3.14 (P1-07, 3ª verificación externa): STEP-UP — el cuerpo debe
// llevar { code }: el código de un solo uso que crea
// POST /api/settings/export/challenge y el usuario re-introduce en la
// UI. Sin código válido → 401 STEP_UP_REQUIRED / 400 con reason.
// Cada acceso queda registrado (userId + timestamp) en el log.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { extractUserId } from '@/lib/auth';
import { verifyExportCode } from '@/lib/export-stepup';
import { requireProFeature } from '@/lib/freemium';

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

    // v4.7.0 (freemium): exportar el respaldo completo es una función
    // del plan Pro (los datos SIEMPRE son del usuario; puede liberar
    // cupos borrando registros y pedir su copia al soporte)
    const proDeny = await requireProFeature(userId, 'export');
    if (proDeny) return proDeny;

    // ── Step-up (P1-07): código de un solo uso obligatorio ──
    let code = '';
    try {
      const body = (await request.json()) as { code?: unknown };
      code = typeof body?.code === 'string' ? body.code : '';
    } catch {
      // cuerpo vacío/no-JSON → sin código
    }
    if (!code) {
      return NextResponse.json(
        {
          error: 'Requiere confirmación: solicita el código en «Exportar datos» y reintrodúcelo',
          code: 'STEP_UP_REQUIRED',
        },
        { status: 401 }
      );
    }
    const verdict = verifyExportCode(userId, code);
    if (!verdict.ok) {
      const messages: Record<typeof verdict.reason, string> = {
        'no-challenge': 'No hay código activo: pide uno nuevo e inténtalo de nuevo',
        expired: 'El código caducó (10 min): pide uno nuevo',
        'too-many': 'Demasiados intentos fallidos: pide un código nuevo',
        mismatch: 'Código incorrecto',
      };
      return NextResponse.json(
        { error: messages[verdict.reason], code: 'STEP_UP_' + verdict.reason.toUpperCase() },
        { status: 400 }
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
      // (1 = respaldos pre-v4.3.3 sin schemaVersion, 2 = sin anilla,
      // 3 = incluye Pigeon.ringNumber — v4.3.19, N-01)
      schemaVersion: 3,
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
