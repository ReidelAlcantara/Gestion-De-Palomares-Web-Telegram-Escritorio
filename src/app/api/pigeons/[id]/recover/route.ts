// ============================================
// API: /api/pigeons/[id]/recover - Recuperar Paloma Perdida
// ============================================
// POST - Recupera una paloma que fue dada de baja por PÉRDIDA.
//
// REGLAS CRÍTICAS:
//   - Solo funciona si bajaType es 'LOSS' (pérdida)
//   - Las palomas muertas (DEATH) NUNCA pueden recuperarse
//   - Las palomas vendidas (SALE) tienen su propio flujo de recuperación
//
// Al recuperar:
//   - status se restaura a 'ACTIVE'
//   - bajaType, bajaDate, bajaReason se limpian
//   - Se crea una entrada en PigeonProfileHistory
//   - Todos los registros previos se mantienen intactos
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    // Verificar que la paloma exista y pertenezca al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id } });
    if (!pigeon || (pigeon.userId !== userId)) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso para esta acción' },
        { status: 404 }
      );
    }

    // Verificar que la paloma esté inactiva
    if (pigeon.status !== 'INACTIVE') {
      return NextResponse.json(
        { error: 'La paloma ya está activa.' },
        { status: 400 }
      );
    }

    // CRÍTICO: Solo se puede recuperar si el tipo de baja es PÉRDIDA
    if (pigeon.bajaType !== 'LOSS') {
      const bajaLabels: Record<string, string> = {
        DEATH: 'fallecimiento',
        SALE: 'venta',
      };
      return NextResponse.json(
        { error: `No se puede recuperar una paloma dada de baja por ${bajaLabels[pigeon.bajaType || 'UNKNOWN'] ?? 'motivo desconocido'}. Las bajas por fallecimiento son permanentes.` },
        { status: 403 }
      );
    }

    // Restaurar la paloma a estado activo
    const updatedPigeon = await db.pigeon.update({
      where: { id },
      data: {
        status: 'ACTIVE',
        // Limpiar todos los campos de baja
        bajaType: null,
        bajaDate: null,
        bajaReason: null,
      },
    });

    // Registrar la recuperación en el historial permanente del perfil
    await db.pigeonProfileHistory.create({
      data: {
        pigeonId: pigeon.id,
        module: 'REACTIVATION',
        action: 'RECOVERED',
        summary: `"${pigeon.name}" recuperada tras pérdida`,
        metadata: JSON.stringify({
          previousBajaDate: pigeon.bajaDate?.toISOString() ?? null,
          previousBajaReason: pigeon.bajaReason,
          recoveryDate: new Date().toISOString(),
        }),
      },
    });

    return NextResponse.json({
      message: `"${pigeon.name}" ha sido recuperada exitosamente`,
      pigeon: {
        id: updatedPigeon.id,
        name: updatedPigeon.name,
        status: updatedPigeon.status,
        bajaType: updatedPigeon.bajaType,
      },
    });
  } catch (error) {
    console.error('Error al recuperar paloma:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al recuperar la paloma' },
      { status: 500 }
    );
  }
}
