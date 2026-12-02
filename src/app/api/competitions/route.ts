// ============================================
// API: /api/competitions - Competiciones Globales
// ============================================
// GET  - Lista TODAS las competiciones (visible para todos los usuarios)
//        Sprint 2 (auditoría 2026-11-14): paginación limit/offset
//        opcional — sin ?limit se devuelve el listado completo (volumen
//        bajo: solo el admin crea competiciones).
// POST - Crea una competición (SOLO admin)
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from '@/lib/pagination';


export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const status = searchParams.get('status');

    // Sprint 2: paginación limit/offset/cursor.
    // Fase 3 (PG-21): defaultLimit — sin ?limit la ruta responde 100
    // filas + x-next-cursor (feed global de competiciones)
    const pagination = parseListPagination(searchParams, {
      defaultLimit: DEFAULT_LIST_LIMIT,
    });
    if (!pagination.ok) {
      return NextResponse.json({ error: pagination.error }, { status: 400 });
    }

    const where: any = {};
    if (status) where.status = status;

    // Fase 3 (PG-21): keyset por (date, id) — feed global ordenado por fecha
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, 'date'),
      ];
    }

    const competitions = await db.competition.findMany({
      where,
      include: {
        results: {
          orderBy: { position: 'asc' },
        },
        createdBy: { select: { username: true, loftName: true } },
      },
      // Orden estable (Fase 3): date desc + id desc (keyset)
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: pagination.take,
      skip: pagination.skip,
    });

    const result = competitions.map(c => ({
      ...c,
      date: c.date.toISOString(),
      createdAt: c.createdAt.toISOString(),
      updatedAt: c.updatedAt.toISOString(),
      results: c.results.map(r => ({ ...r, createdAt: r.createdAt.toISOString() })),
    }));

    // Fase 3 (PG-21): header x-next-cursor cuando la página salió llena
    const nextCursor = buildNextListCursor(competitions, pagination.take, 'date');
    const response = NextResponse.json(result);
    if (nextCursor) {
      response.headers.set('x-next-cursor', nextCursor);
    }
    return response;
  } catch (error) {
    console.error('Error al listar competiciones:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    // 2026-11-14 (auditoría S-2): el admin se comprueba ANTES que la
    // licencia — la administración no depende de la licencia del propio
    // dueño (mismo orden que rankings/award; antes, un admin con trial
    // vencido recibía 402 y no podía administrar)
    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador puede crear competiciones.' }, { status: 403 });
    }


    const body = await request.json();
    const { name, type, date, location, distance, weather, notes, imageUrl } = body;

    if (!name?.trim()) return NextResponse.json({ error: 'El nombre es obligatorio' }, { status: 400 });
    if (!type) return NextResponse.json({ error: 'El tipo es obligatorio' }, { status: 400 });
    if (!date) return NextResponse.json({ error: 'La fecha es obligatoria' }, { status: 400 });

    const competition = await db.competition.create({
      data: {
        createdById: userId,
        name: name.trim(),
        type,
        date: new Date(date),
        location: location?.trim() || null,
        distance: distance ? parseFloat(distance) : null,
        weather: weather?.trim() || null,
        notes: notes?.trim() || null,
        imageUrl: imageUrl?.trim() || null,
      },
    });

    return NextResponse.json({
      ...competition,
      date: competition.date.toISOString(),
      createdAt: competition.createdAt.toISOString(),
      updatedAt: competition.updatedAt.toISOString(),
    }, { status: 201 });
  } catch (error) {
    console.error('Error al crear competición:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
