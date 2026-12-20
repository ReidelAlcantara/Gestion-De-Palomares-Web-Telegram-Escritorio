// ============================================
// API: /api/v1/pigeons/[id] — Ficha de un ejemplar (P7-1)
// ============================================
// GET - Ficha de la paloma del dueño del token: campos del listado +
//       observaciones y genealogía (madre/padre por nombre). La ficha
//       es SOLO del dueño del token (verificación por fila).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { authenticateV1 } from '@/lib/api-v1';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await authenticateV1(request);
  if (!auth.ok) return auth.response;

  try {
    const { id } = await params;
    const pigeon = await db.pigeon.findFirst({
      where: { id, userId: auth.userId, deletedAt: null },
      include: {
        mother: { select: { id: true, name: true } },
        father: { select: { id: true, name: true } },
      },
    });
    if (!pigeon) {
      return NextResponse.json(
        { error: 'Paloma no encontrada', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      data: {
        id: pigeon.id,
        name: pigeon.name,
        ringNumber: pigeon.ringNumber,
        chipCode: pigeon.chipCode,
        sex: pigeon.sex,
        role: pigeon.role,
        status: pigeon.status,
        color: pigeon.color,
        breed: pigeon.breed,
        birthDate: pigeon.birthDate?.toISOString() ?? null,
        lineageName: pigeon.lineageName,
        eyeColor: pigeon.eyeColor,
        featherPattern: pigeon.featherPattern,
        coi: pigeon.coi,
        observations: pigeon.observations,
        mother: pigeon.mother ? { id: pigeon.mother.id, name: pigeon.mother.name } : null,
        father: pigeon.father ? { id: pigeon.father.id, name: pigeon.father.name } : null,
        createdAt: pigeon.createdAt.toISOString(),
        updatedAt: pigeon.updatedAt.toISOString(),
      },
    });
  } catch (error) {
    console.error('Error en /api/v1/pigeons/[id]:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al consultar la paloma' },
      { status: 500 },
    );
  }
}
