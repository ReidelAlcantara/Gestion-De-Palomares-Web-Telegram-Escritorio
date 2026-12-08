// ============================================
// API: /api/lineages/[id] — edición de un linaje (V5 Fase B, P1)
// ============================================
// PATCH  — renombra/edita origen, año y nota. El RENOMBRADO propaga
//          el nuevo nombre a los ejemplares que llevaban el viejo
//          (Pigeon.lineageName, misma transacción: sin huérfanos
//          entre el catálogo y los ejemplares).
// DELETE — borra el linaje del catálogo y LIMPIA lineageName de los
//          ejemplares que lo llevaban (no borra ejemplares: jamás).
//          Las parejas cacheadas no se tocan (la cache vence por
//          sellos, no por linaje).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

async function findOwned(id: string, userId: string) {
  return db.lineage.findFirst({ where: { id, userId }, select: { id: true, name: true } });
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const owned = await findOwned(id, userId);
    if (!owned) {
      return NextResponse.json({ error: 'Linaje no encontrado' }, { status: 404 });
    }

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : owned.name;
    if (!name || name.length > 120) {
      return NextResponse.json(
        { error: 'El nombre del linaje es requerido (máx. 120 caracteres)' },
        { status: 400 }
      );
    }
    const origin = typeof body?.origin === 'string' && body.origin.trim()
      ? body.origin.trim().slice(0, 300)
      : null;
    const notes = typeof body?.notes === 'string' && body.notes.trim()
      ? body.notes.trim().slice(0, 1000)
      : null;
    let foundedYear: number | null = null;
    if (body?.foundedYear !== null && body?.foundedYear !== undefined && body.foundedYear !== '') {
      const y = Number(body.foundedYear);
      if (!Number.isInteger(y) || y < 1800 || y > new Date().getFullYear()) {
        return NextResponse.json(
          { error: 'El año de fundación no es válido (1800–hoy)' },
          { status: 400 }
        );
      }
      foundedYear = y;
    }

    // nombre nuevo en conflicto con otro linaje del usuario
    if (name !== owned.name) {
      const clash = await db.lineage.findUnique({
        where: { userId_name: { userId, name } },
        select: { id: true },
      });
      if (clash && clash.id !== owned.id) {
        return NextResponse.json(
          { error: 'Ya existe otro linaje con ese nombre' },
          { status: 409 }
        );
      }
    }

    // transacción: editar el catálogo + propagar el nombre a los
    // ejemplares que llevaban el VIEJO (referencia suave consistente)
    const updated = await db.$transaction(async (tx) => {
      if (name !== owned.name) {
        await tx.pigeon.updateMany({
          where: { userId, lineageName: owned.name, deletedAt: null },
          data: { lineageName: name },
        });
      }
      return tx.lineage.update({
        where: { id: owned.id },
        data: { name, origin, foundedYear, notes },
        select: { id: true, name: true, origin: true, foundedYear: true, notes: true },
      });
    });
    return NextResponse.json(updated);
  } catch (error) {
    console.error('Error editando linaje:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }
    const owned = await findOwned(id, userId);
    if (!owned) {
      return NextResponse.json({ error: 'Linaje no encontrado' }, { status: 404 });
    }

    // transacción: quitar el nombre de los ejemplares + borrar del
    // catálogo. Los EJEMPLARES no se tocan más allá del nombre.
    await db.$transaction([
      db.pigeon.updateMany({
        where: { userId, lineageName: owned.name, deletedAt: null },
        data: { lineageName: null },
      }),
      db.lineage.delete({ where: { id: owned.id } }),
    ]);
    return NextResponse.json({ deleted: true, id: owned.id });
  } catch (error) {
    console.error('Error borrando linaje:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
