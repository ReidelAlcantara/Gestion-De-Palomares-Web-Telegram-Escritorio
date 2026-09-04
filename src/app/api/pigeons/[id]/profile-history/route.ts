// ============================================
// API: /api/pigeons/[id]/profile-history - Historial del Perfil
// ============================================
// GET - Retorna TODAS las entradas del historial permanente
//        de una paloma, ordenadas por fecha descendente
//        (más reciente primero).
//
// Este historial incluye TODOS los eventos de la vida de
// la paloma y NUNCA se elimina. Es el "documento de
// identidad" permanente de cada paloma.
//
// Tipos de módulos: GENERAL, BREEDING, TREATMENT, CAPTURE,
//                   BAJA, REACTIVATION, PURCHASE, SALE
// Tipos de acciones: CREATED, UPDATED, DELETED, BAJA_DEATH,
//                    BAJA_LOSS, BAJA_SALE, RECOVERED, BORN
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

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

    // Verificar que la paloma exista y pertenezca al usuario
    const pigeon = await db.pigeon.findUnique({ where: { id } });
    if (!pigeon || (pigeon.userId !== userId)) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso para ver este historial' },
        { status: 404 }
      );
    }

    // Obtener todo el historial permanente ordenado por fecha descendente
    const history = await db.pigeonProfileHistory.findMany({
      where: { pigeonId: id },
      orderBy: { createdAt: 'desc' },
    });

    return NextResponse.json(history.map((entry) => ({
      id: entry.id,
      pigeonId: entry.pigeonId,
      module: entry.module,
      action: entry.action,
      summary: entry.summary,
      metadata: entry.metadata,
      relatedId: entry.relatedId,
      createdAt: entry.createdAt.toISOString(),
    })));
  } catch (error) {
    console.error('Error al obtener historial del perfil:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al obtener el historial' },
      { status: 500 }
    );
  }
}
