// ============================================
// API: /api/lineages — catálogo de linajes de cría (V5 Fase B, P1)
// ============================================
// GET  — lista los linajes del usuario (nombre, origen, año, nota y
//        cuántos ejemplares lo llevan — el conteo agrupa Pigeon por
//        lineageName del MISMO usuario: el nombre es la clave suave).
// POST — crea un linaje (nombre requerido, único por usuario, se
//        recorta y normaliza; los demás campos opcionales).
//
// El listado es PAGINADO por cursor (patrón PG-22 de la Fase 3:
// límite + cursor id) — un criador puede cargar 50 años de linajes.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

const PAGE_SIZE = 50;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get('search')?.trim();
    const cursor = searchParams.get('cursor');

    const where = {
      userId,
      ...(search ? { name: { contains: search, mode: 'insensitive' as const } } : {}),
    };

    const rows = await db.lineage.findMany({
      where,
      select: {
        id: true,
        name: true,
        origin: true,
        foundedYear: true,
        notes: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      take: PAGE_SIZE + 1,
    });

    // conteo de ejemplares por linaje (agregado agrupado, una sola query)
    const counts = await db.pigeon.groupBy({
      by: ['lineageName'],
      where: { userId, deletedAt: null, lineageName: { not: null } },
      _count: { _all: true },
    });
    const countByName = new Map(
      counts.map((c) => [c.lineageName as string, c._count._all])
    );

    const hasMore = rows.length > PAGE_SIZE;
    const page = rows.slice(0, PAGE_SIZE).map((r) => ({
      ...r,
      pigeonCount: countByName.get(r.name) ?? 0,
    }));

    return NextResponse.json({
      lineages: page,
      nextCursor: hasMore ? rows[PAGE_SIZE - 1]?.id ?? null : null,
    });
  } catch (error) {
    console.error('Error listando linajes:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    if (!name) {
      return NextResponse.json(
        { error: 'El nombre del linaje es requerido' },
        { status: 400 }
      );
    }
    if (name.length > 120) {
      return NextResponse.json(
        { error: 'El nombre del linaje no puede exceder 120 caracteres' },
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
    if (body?.foundedYear !== null && body?.foundedYear !== undefined) {
      const y = Number(body.foundedYear);
      if (!Number.isInteger(y) || y < 1800 || y > new Date().getFullYear()) {
        return NextResponse.json(
          { error: 'El año de fundación no es válido (1800–hoy)' },
          { status: 400 }
        );
      }
      foundedYear = y;
    }

    // único por usuario: la BD lo garantiza (unique [userId, name]) —
    // el 409 avisa antes de escribir
    const existing = await db.lineage.findUnique({
      where: { userId_name: { userId, name } },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'Ya existe un linaje con ese nombre' },
        { status: 409 }
      );
    }

    const lineage = await db.lineage.create({
      data: { userId, name, origin, foundedYear, notes },
      select: { id: true, name: true, origin: true, foundedYear: true, notes: true, createdAt: true },
    });
    return NextResponse.json(lineage, { status: 201 });
  } catch (error) {
    console.error('Error creando linaje:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
