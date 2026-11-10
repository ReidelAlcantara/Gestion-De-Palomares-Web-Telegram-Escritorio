// ============================================
// API: /api/pigeons/[id]/baja - Registro de Baja
// ============================================
// POST - Registra la baja formal de una paloma.
//
// Tipos de baja soportados:
//   - DEATH (Fallecimiento): Requiere motivo. PERMANENTE, no hay recuperación.
//   - LOSS (Pérdida): Requiere motivo. Puede recuperarse vía /recover.
//   - SALE (Venta): No requiere motivo. Vinculado al módulo Compra Venta.
//
// Al dar de baja:
//   - status se establece a 'INACTIVE'
//   - bajaType se registra con el tipo correspondiente
//   - bajaDate se registra con la fecha actual
//   - bajaReason se guarda si se proporciona
//   - Se crea una entrada en PigeonProfileHistory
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
    const body = await request.json();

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

    // Validar el tipo de baja
    const { type, reason } = body;
    const validTypes = ['DEATH', 'LOSS', 'SALE'];

    if (!type || !validTypes.includes(type)) {
      return NextResponse.json(
        { error: 'Tipo de baja inválido. Debe ser DEATH, LOSS o SALE.' },
        { status: 400 }
      );
    }

    // El motivo es obligatorio para DEATH y LOSS
    if ((type === 'DEATH' || type === 'LOSS') && (!reason || !reason.trim())) {
      return NextResponse.json(
        { error: `El motivo es obligatorio para baja por ${type === 'DEATH' ? 'fallecimiento' : 'pérdida'}.` },
        { status: 400 }
      );
    }

    // Verificar que la paloma exista y pertenezca al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id } });
    if (!pigeon || (pigeon.userId !== userId)) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso para esta acción' },
        { status: 404 }
      );
    }

    // Verificar que la paloma esté activa
    if (pigeon.status !== 'ACTIVE') {
      return NextResponse.json(
        { error: 'La paloma ya está inactiva.' },
        { status: 400 }
      );
    }

    // Etiquetas descriptivas para el historial
    const bajaLabels: Record<string, string> = {
      DEATH: 'fallecimiento',
      LOSS: 'pérdida',
      SALE: 'venta',
    };

    // ============================================
    // Actualizar paloma + crear historial en una transacción
    // Garantiza atomicidad: si falla el historial, se hace rollback de la baja
    // ============================================
    const updatedPigeon = await db.$transaction(async (tx) => {
      const updated = await tx.pigeon.update({
        where: { id },
        data: {
          status: 'INACTIVE',
          bajaType: type,
          bajaDate: new Date(),
          bajaReason: reason?.trim() || null,
        },
      });

      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: pigeon.id,
          module: 'BAJA',
          action: `BAJA_${type}` as any,
          summary: `"${pigeon.name}" dada de baja por ${bajaLabels[type]}${reason ? `: ${reason.trim()}` : ''}`,
          metadata: JSON.stringify({
            type,
            reason: reason?.trim() || null,
            date: new Date().toISOString(),
          }),
        },
      });

      return updated;
    });

    return NextResponse.json({
      message: `Baja por ${bajaLabels[type]} registrada exitosamente`,
      pigeon: {
        id: updatedPigeon.id,
        name: updatedPigeon.name,
        status: updatedPigeon.status,
        bajaType: updatedPigeon.bajaType,
        bajaDate: updatedPigeon.bajaDate?.toISOString() ?? null,
      },
    });
  } catch (error) {
    console.error('Error al registrar baja:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al registrar la baja' },
      { status: 500 }
    );
  }
}
