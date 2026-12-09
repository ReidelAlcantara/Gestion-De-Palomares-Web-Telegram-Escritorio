// ============================================
// API: /api/seasons/[id]/enrollments — Anotaciones a temporada (P3-1)
// ============================================
// POST   - Anota un ejemplar a la temporada (opt-in del usuario).
// DELETE - Quita la anotación (?pigeonId=) — soft delete.
// Función declarada ONLINE (patrón Fase C para el contorno): la
// anotación es gestión de gabinete previa a la temporada, no registro
// de campo — el ciclo offline lo exigen jornada y captura (criterio de
// salida). El ranking computa la actividad real de capturas; la
// anotación añade contexto (qué seductores están «anotados»).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;

    const season = await db.season.findFirst({ where: { id, userId, deletedAt: null } });
    if (!season) {
      return NextResponse.json({ error: 'Temporada no encontrada' }, { status: 404 });
    }

    const body = await request.json();
    const pigeonId = body?.pigeonId;
    if (!pigeonId || typeof pigeonId !== 'string') {
      return NextResponse.json({ error: 'pigeonId es obligatorio' }, { status: 400 });
    }

    // La paloma debe ser del usuario (aislamiento por cuenta — la
    // anotación es un dato privado: jamás referencia palomas ajenas)
    const pigeon = await db.pigeon.findFirst({
      where: { id: pigeonId, userId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!pigeon) {
      return NextResponse.json({ error: 'La paloma no existe en tu palomar' }, { status: 404 });
    }

    // Upsert idempotente (unique season+pigeon): una anotación quitada
    // (soft delete) se re-anota reviviendo la fila original — sin
    // duplicados y sin historial fantasma.
    const existing = await db.seasonEnrollment.findUnique({
      where: { seasonId_pigeonId: { seasonId: id, pigeonId } },
    });
    const enrollment = existing
      ? await db.seasonEnrollment.update({
          where: { id: existing.id },
          data: { deletedAt: null, updatedAt: new Date() },
        })
      : await db.seasonEnrollment.create({
          data: { userId, seasonId: id, pigeonId },
        });

    return NextResponse.json(
      { ...enrollment, createdAt: enrollment.createdAt.toISOString(), updatedAt: enrollment.updatedAt.toISOString() },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al anotar ejemplar a temporada:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al anotar el ejemplar' },
      { status: 500 },
    );
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado: se requiere autenticación válida' }, { status: 401 });
    }
    const { id } = await params;
    const pigeonId = new URL(request.url).searchParams.get('pigeonId');
    if (!pigeonId) {
      return NextResponse.json({ error: 'pigeonId es obligatorio (query)' }, { status: 400 });
    }

    const enrollment = await db.seasonEnrollment.findFirst({
      where: { seasonId: id, pigeonId, userId, deletedAt: null },
    });
    if (!enrollment) {
      return NextResponse.json({ error: 'Anotación no encontrada' }, { status: 404 });
    }

    // Soft delete (la baja de la anotación se replique por pull delta y
    // la re-anotación revive la MISMA fila — upsert idempotente arriba)
    await db.seasonEnrollment.update({
      where: { id: enrollment.id },
      data: { deletedAt: new Date() },
    });
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('Error al quitar anotación:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al quitar la anotación' },
      { status: 500 },
    );
  }
}
