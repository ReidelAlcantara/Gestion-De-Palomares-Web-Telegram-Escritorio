// ============================================
// API: /api/health/stock — Botiquín de medicamentos (P2-3, V5 Fase C)
// ============================================
// GET  - Lotes activos del usuario con estado de vencimiento:
//        ok | expiring (<=30 días) | expired. Más resumen de alertas.
// POST - Abre un lote nuevo (función Pro: requireProFeature 'stock').
//        El consumo NO se hace aquí: se deriva de los tratamientos
//        registrados (consumeStockOnTreatment en la tx del tratamiento).
// Declaración offline (principio rector n.º 3): el botiquín es una
// función ONLINE (requiere conexión); los tratamientos siguen offline.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { isStockPresentation, STOCK_PRESENTATIONS } from '@/lib/medication-stock';

/** Días de margen para avisar «próximo a vencer». */
const EXPIRING_SOON_DAYS = 30;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const lots = await db.medicationStock.findMany({
      where: { userId, deletedAt: null },
      orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
    });

    const now = new Date();
    const expiringThreshold = new Date(now.getTime() + EXPIRING_SOON_DAYS * 86_400_000);
    const result = lots.map((lot) => {
      // Clasificación del lote: vencido / por vencer (<=30 días) / vigente
      let expiryStatus: 'ok' | 'expiring' | 'expired' = 'ok';
      if (lot.expiryDate) {
        if (lot.expiryDate.getTime() < now.getTime()) expiryStatus = 'expired';
        else if (lot.expiryDate.getTime() <= expiringThreshold.getTime())
          expiryStatus = 'expiring';
      }
      return {
        id: lot.id,
        medication: lot.medication,
        presentation: lot.presentation,
        quantity: lot.quantity,
        initialQuantity: lot.initialQuantity,
        expiryDate: lot.expiryDate ? lot.expiryDate.toISOString() : null,
        expiryStatus,
        notes: lot.notes,
        createdAt: lot.createdAt.toISOString(),
        updatedAt: lot.updatedAt.toISOString(),
      };
    });

    // Resumen de alertas del botiquín (tarjeta superior de la pestaña)
    const summary = {
      lots: result.length,
      expired: result.filter((l) => l.expiryStatus === 'expired').length,
      expiring: result.filter((l) => l.expiryStatus === 'expiring').length,
      lowStock: result.filter((l) => l.quantity > 0 && l.quantity <= 2).length,
      outOfStock: result.filter((l) => l.quantity <= 0).length,
    };

    return NextResponse.json({ lots: result, summary });
  } catch (error) {
    console.error('Error al listar el botiquín:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar el botiquín' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: auth fail-fast, luego guard Pro (P2-3 es función Pro).
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const proDeny = await requireProFeature(userId, 'stock');
    if (proDeny) return proDeny;

    const body = await request.json();
    const { medication, presentation, quantity, initialQuantity, expiryDate, notes } = body;

    if (!medication?.trim())
      return NextResponse.json({ error: 'El medicamento es obligatorio' }, { status: 400 });
    if (!isStockPresentation(presentation)) {
      return NextResponse.json(
        { error: `La presentación debe ser una de: ${STOCK_PRESENTATIONS.join(', ')}` },
        { status: 400 },
      );
    }
    const qty = Number(quantity ?? 0);
    if (!Number.isFinite(qty) || qty < 0 || qty > 10_000) {
      return NextResponse.json(
        { error: 'La cantidad debe ser entre 0 y 10000 unidades' },
        { status: 400 },
      );
    }
    const initialQty = Number(initialQuantity ?? qty);
    if (!Number.isFinite(initialQty) || initialQty < qty || initialQty > 10_000) {
      return NextResponse.json(
        { error: 'La cantidad inicial no puede ser menor que la actual' },
        { status: 400 },
      );
    }
    let expiry: Date | null = null;
    if (expiryDate) {
      expiry = new Date(String(expiryDate));
      if (Number.isNaN(expiry.getTime())) {
        return NextResponse.json({ error: 'La fecha de vencimiento no es válida' }, { status: 400 });
      }
    }

    const lot = await db.medicationStock.create({
      data: {
        userId,
        medication: String(medication).trim(),
        presentation: String(presentation),
        quantity: Math.floor(qty),
        initialQuantity: Math.floor(initialQty),
        expiryDate: expiry,
        notes: notes?.trim() ? String(notes).trim() : null,
      },
    });

    return NextResponse.json(
      {
        ...lot,
        expiryDate: lot.expiryDate ? lot.expiryDate.toISOString() : null,
        createdAt: lot.createdAt.toISOString(),
        updatedAt: lot.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear lote del botiquín:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al crear el lote' },
      { status: 500 },
    );
  }
}
