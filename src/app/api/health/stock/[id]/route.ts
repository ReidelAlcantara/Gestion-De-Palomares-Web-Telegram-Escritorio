// ============================================
// API: /api/health/stock/[id] — Editar / retirar lote del botiquín (P2-3)
// ============================================
// PATCH  - Corregir cantidad (recuento físico), vencimiento, notas.
//          El consumo derivado de tratamientos toca `quantity` por su
//          lado; el recuento manual aquí lo alinea con la realidad.
// DELETE - Baja lógica (deletedAt): el lote sale del botiquín activo
//          sin romper el historial de consumos ya descontados.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { isStockPresentation } from '@/lib/medication-stock';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const lot = await db.medicationStock.findUnique({ where: { id } });
    if (!lot || lot.userId !== userId || lot.deletedAt) {
      return NextResponse.json({ error: 'Lote no encontrado' }, { status: 404 });
    }

    const body = await request.json();
    const { quantity, expiryDate, notes, presentation } = body;

    const data: Record<string, unknown> = {};
    if (quantity !== undefined) {
      const qty = Number(quantity);
      if (!Number.isFinite(qty) || qty < 0 || qty > 10_000) {
        return NextResponse.json(
          { error: 'La cantidad debe ser entre 0 y 10000 unidades' },
          { status: 400 },
        );
      }
      data.quantity = Math.floor(qty);
    }
    if (presentation !== undefined) {
      if (!isStockPresentation(presentation)) {
        return NextResponse.json({ error: 'Presentación no válida' }, { status: 400 });
      }
      data.presentation = String(presentation);
    }
    if (expiryDate !== undefined) {
      if (expiryDate === null || expiryDate === '') {
        data.expiryDate = null;
      } else {
        const expiry = new Date(String(expiryDate));
        if (Number.isNaN(expiry.getTime())) {
          return NextResponse.json(
            { error: 'La fecha de vencimiento no es válida' },
            { status: 400 },
          );
        }
        data.expiryDate = expiry;
      }
    }
    if (notes !== undefined) data.notes = String(notes).trim() || null;

    const updated = await db.medicationStock.update({ where: { id }, data });
    return NextResponse.json({
      ...updated,
      expiryDate: updated.expiryDate ? updated.expiryDate.toISOString() : null,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (error) {
    console.error('Error al editar lote del botiquín:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al editar el lote' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const lot = await db.medicationStock.findUnique({ where: { id } });
    if (!lot || lot.userId !== userId || lot.deletedAt) {
      return NextResponse.json({ error: 'Lote no encontrado' }, { status: 404 });
    }

    // Baja lógica: conserva la fila para que los consumos descontados de
    // este lote sigan explicándose en el historial de tratamientos.
    await db.medicationStock.update({
      where: { id },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error al retirar lote del botiquín:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al retirar el lote' },
      { status: 500 },
    );
  }
}
