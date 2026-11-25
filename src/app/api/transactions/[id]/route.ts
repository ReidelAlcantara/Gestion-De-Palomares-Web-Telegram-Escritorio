// ============================================
// API: /api/transactions/[id] - Detalle, Edición y Eliminación de Transacciones
// ============================================
// GET    - Obtener detalle de una transacción por ID
// PUT    - Actualizar notas/observaciones de una transacción
//          No permite cambiar el tipo de transacción
// DELETE - Eliminar una transacción
//          Si era venta de paloma, reactivar la paloma
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireActiveLicense } from '@/lib/license-guard';

// ============================================
// GET /api/transactions/[id] - Obtener detalle de transacción
// Incluye relación con paloma si aplica
// ============================================
export async function GET(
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

    const transaction = await db.transaction.findUnique({
      where: { id },
      include: {
        pigeon: {
          select: {
            id: true,
            name: true,
            color: true,
            role: true,
            sex: true,
            photo: true,
            status: true,
          },
        },
      },
    });

    if (!transaction || (transaction.userId !== userId) || transaction.deletedAt) { // v4.3.1: tumba → 404
      return NextResponse.json(
        { error: 'Transacción no encontrada o no tienes permiso para verla' },
        { status: 404 }
      );
    }

    return NextResponse.json(transaction);
  } catch (error) {
    console.error('Error al obtener transacción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}

// ============================================
// PUT /api/transactions/[id] - Actualizar transacción
// Campos editables:
//   - contact: contacto del vendedor/comprador
//   - observations: observaciones
//   - articleName, articleDescription, articleCategory (solo artículos)
//
// RESTRICCIÓN: No se permite cambiar el tipo de transacción
// (PURCHASE/SALE) ni el tipo de ítem (PIGEON/ARTICLE) después
// de la creación.
// ============================================
export async function PUT(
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

    // Verificar que la transacción existe y pertenece al usuario
    const existing = await db.transaction.findUnique({
      where: { id },
    });

    // v4.3.14 (P1-11, 3ª verificación): tumba → 404 también en PUT
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json(
        { error: 'Transacción no encontrada o no tienes permiso para editarla' },
        { status: 404 }
      );
    }

    // RESTRICCIÓN: No permitir cambiar tipo de transacción
    if (body.type && body.type !== existing.type) {
      return NextResponse.json(
        { error: 'No se puede cambiar el tipo de transacción después de la creación' },
        { status: 400 }
      );
    }

    // RESTRICCIÓN: No permitir cambiar tipo de ítem
    if (body.itemType && body.itemType !== existing.itemType) {
      return NextResponse.json(
        { error: 'No se puede cambiar el tipo de ítem después de la creación' },
        { status: 400 }
      );
    }

    // Construir datos de actualización (solo campos permitidos)
    const updateData: Record<string, unknown> = {};

    if (body.contact !== undefined) {
      updateData.contact = body.contact?.trim() || null;
    }

    if (body.observations !== undefined) {
      updateData.observations = body.observations?.trim() || null;
    }

    // Campos editables de artículos
    if (existing.itemType === 'ARTICLE') {
      if (body.articleName !== undefined) {
        updateData.articleName = body.articleName?.trim() || null;
      }
      if (body.articleDescription !== undefined) {
        updateData.articleDescription = body.articleDescription?.trim() || null;
      }
      if (body.articleCategory !== undefined) {
        updateData.articleCategory = body.articleCategory || null;
      }
    }

    // Actualizar la transacción
    const updated = await db.transaction.update({
      where: { id },
      data: updateData,
      include: {
        pigeon: {
          select: {
            id: true,
            name: true,
            color: true,
            role: true,
            sex: true,
            photo: true,
          },
        },
      },
    });

    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error al actualizar transacción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al actualizar la transacción' },
      { status: 500 }
    );
  }
}

// ============================================
// DELETE /api/transactions/[id] - Eliminar transacción
// Lógica especial:
//   - Si era VENTA + PALOMA: reactivar la paloma (volver a ACTIVE)
//   - Si era COMPRA + PALOMA: la paloma comprada NO se elimina
//     (ya pertenece al palomar y puede tener historial)
// ============================================
export async function DELETE(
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

    // Verificar que la transacción existe y pertenece al usuario
    const existing = await db.transaction.findUnique({
      where: { id },
    });

    // v4.3.14 (P1-11): tumba → 404 también en DELETE
    if (!existing || (existing.userId !== userId) || existing.deletedAt) {
      return NextResponse.json(
        { error: 'Transacción no encontrada o no tienes permiso para eliminarla' },
        { status: 404 }
      );
    }

    // Si era venta de paloma, reactivar la paloma
    if (existing.type === 'SALE' && existing.itemType === 'PIGEON' && existing.pigeonId) {
      await db.pigeon.update({
        where: { id: existing.pigeonId },
        data: {
          status: 'ACTIVE',
          bajaType: null,
          bajaDate: null,
          bajaReason: null,
        },
      });

      // Registrar en el historial que la paloma fue reincorporada
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: existing.pigeonId,
          module: 'PURCHASE',
          action: 'RECOVERED',
          summary: `Paloma reincorporada al palomar (venta anulada)`,
          metadata: JSON.stringify({
            reason: 'Transacción de venta eliminada',
            originalValue: existing.value,
          }),
        },
      });
    }

    // Eliminar la transacción
    // Soft delete (v3.8.0): tumba para el sync offline, nunca hard delete
    await db.transaction.update({
      where: { id },
      data: { deletedAt: new Date() },
    });

    return NextResponse.json({
      message: 'Transacción eliminada correctamente',
    });
  } catch (error) {
    console.error('Error al eliminar transacción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al eliminar la transacción' },
      { status: 500 }
    );
  }
}
