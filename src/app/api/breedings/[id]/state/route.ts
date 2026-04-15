// ============================================
// API: /api/breedings/[id]/state - Transición de Estado de Reproducción
// ============================================
// PATCH - Transicionar el estado de una reproducción.
//
// Transiciones válidas:
//   CROSS_REGISTERED → EGGS_LAID
//   EGGS_LAID → INCUBATING
//   INCUBATING → CHICKS_BORN
//   CHICKS_BORN → COMPLETED
//   Cualquier estado activo → FAILED
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

// ============================================
// Mapa de transiciones válidas de estado
// ============================================
const VALID_TRANSITIONS: Record<string, string[]> = {
  CROSS_REGISTERED: ['EGGS_LAID', 'FAILED'],
  EGGS_LAID: ['INCUBATING', 'FAILED'],
  INCUBATING: ['CHICKS_BORN', 'FAILED'],
  CHICKS_BORN: ['COMPLETED', 'FAILED'],
};

// ============================================
// Etiquetas en español para cada estado
// ============================================
const STATE_LABELS: Record<string, string> = {
  CROSS_REGISTERED: 'Cruce Registrado',
  EGGS_LAID: 'Huevos Puestos',
  INCUBATING: 'Incubando',
  CHICKS_BORN: 'Pichones Nacidos',
  COMPLETED: 'Completada',
  FAILED: 'Fallida',
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { state: newState } = body;

    if (!newState || !STATE_LABELS[newState]) {
      return NextResponse.json(
        { error: `Estado inválido. Estados válidos: ${Object.keys(STATE_LABELS).join(', ')}` },
        { status: 400 }
      );
    }

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Verificar que la reproducción existe y pertenece al usuario
    const breeding = await db.breeding.findUnique({ where: { id } });
    if (!breeding || (userId && breeding.userId !== userId)) {
      return NextResponse.json({ error: 'Reproducción no encontrada o no tienes permiso' }, { status: 404 });
    }

    // Verificar que la transición es válida
    const currentState = breeding.state;
    const allowedTransitions = VALID_TRANSITIONS[currentState];

    if (!allowedTransitions || !allowedTransitions.includes(newState)) {
      return NextResponse.json(
        {
          error: `No se puede transicionar de "${STATE_LABELS[currentState]}" a "${STATE_LABELS[newState]}". Transiciones permitidas: ${allowedTransitions?.map((s) => STATE_LABELS[s]).join(', ') || 'ninguna (estado terminal)'}`,
        },
        { status: 400 }
      );
    }

    // Datos de actualización
    const updateData: Record<string, unknown> = { state: newState };

    // Si la transición es a FAILED, guardar motivo si se proporciona
    if (newState === 'FAILED') {
      updateData.failedReason = body.failedReason?.trim() || 'Reproducción marcada como fallida por el usuario';
    }

    // Si la transición es a COMPLETED, registrar en historiales
    if (newState === 'COMPLETED') {
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: breeding.maleId,
          module: 'BREEDING',
          action: 'UPDATED',
          summary: `Reproducción completada exitosamente`,
          relatedId: id,
        },
      });
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: breeding.femaleId,
          module: 'BREEDING',
          action: 'UPDATED',
          summary: `Reproducción completada exitosamente`,
          relatedId: id,
        },
      });
    }

    // Actualizar estado
    const updated = await db.breeding.update({
      where: { id },
      data: updateData,
    });

    return NextResponse.json({
      id: updated.id,
      state: updated.state,
      previousState: currentState,
      stateLabel: STATE_LABELS[newState],
      message: `Estado cambiado de "${STATE_LABELS[currentState]}" a "${STATE_LABELS[newState]}"`,
    });
  } catch (error) {
    console.error('Error al cambiar estado de reproducción:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
