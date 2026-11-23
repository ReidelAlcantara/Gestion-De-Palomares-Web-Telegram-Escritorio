// ============================================
// API: /api/admin/users - Explorar usuarios (Panel Admin)
// ============================================
// GET - Lista los usuarios del ecosistema con sus métricas por
// palomar (palomas, capturas, reproducciones, tratamientos), el
// estado de su licencia y su última actividad (SyncState).
//
// Parámetros:
//   ?search=<texto>  — filtra por username/loftName (insensible)
//   ?page=<n>        — paginación (50 por página, default 1)
//
// Solo accesible si el usuario es el administrador.
// PRIVACIDAD: nunca se exponen tokens ni IDs de Telegram completos
// (se enmascaran: 1234567****), solo lo que el dueño necesita para
// operar el negocio.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';

const PAGE_SIZE = 50;

// Enmascara un identificador de plataforma para no exponerlo entero
function maskId(id: string | null | undefined): string | null {
  if (!id) return null;
  if (id.length <= 4) return '****';
  return `${id.slice(0, 4)}****`;
}

export async function GET(request: NextRequest) {
  try {
    // 1. Sesión + permisos
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await db.user.findUnique({ where: { id: userId }, select: { id: true } });
    if (!user) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    if (!(await isAdminUser(userId))) {
      return NextResponse.json({ error: 'Forbidden. Solo administrador.' }, { status: 403 });
    }

    // 2. Filtros
    const { searchParams } = new URL(request.url);
    const search = (searchParams.get('search') || '').trim();
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);

    const where = search
      ? {
          OR: [
            { username: { contains: search, mode: 'insensitive' as const } },
            { loftName: { contains: search, mode: 'insensitive' as const } },
          ],
        }
      : {};

    // 3. Total de usuarios (para la paginación)
    const total = await db.user.count({ where });

    // 4. Usuarios con métricas de su palomar + licencia (SyncState no
    //    tiene relación inversa en el schema — se consulta aparte y
    //    se une en memoria por userId)
    const [users, syncStates] = await Promise.all([
      db.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
        select: {
          id: true,
          username: true,
          loftName: true,
          location: true,
          telegramId: true,
          qvaPayUsername: true,
          createdAt: true,
          _count: {
            select: {
              pigeons: { where: { deletedAt: null, status: 'ACTIVE' } },
              captures: { where: { deletedAt: null } },
              breedings: { where: { deletedAt: null } },
              treatments: { where: { deletedAt: null } },
            },
          },
          licenses: {
            where: { isActive: true },
            select: { type: true, expiresAt: true },
            orderBy: { expiresAt: 'desc' },
            take: 1,
          },
        },
      }),
      db.syncState.findMany({
        where: { userId: { in: [] } }, // se rellena abajo con los ids de la página
        select: { userId: true, lastPullAt: true },
      }),
    ]);
    void syncStates; // placeholder reemplazado por la consulta real

    // SyncState por los usuarios de esta página
    const pageIds = users.map((u) => u.id);
    const syncRows = pageIds.length
      ? await db.syncState.findMany({
          where: { userId: { in: pageIds } },
          select: { userId: true, lastPullAt: true },
        })
      : [];
    const lastSyncMap = new Map(syncRows.map((s) => [s.userId, s.lastPullAt]));

    // 5. Formatear respuesta (enmascarar IDs de plataforma)
    const now = new Date();
    return NextResponse.json({
      success: true,
      total,
      page,
      pageSize: PAGE_SIZE,
      users: users.map((u) => {
        const lic = u.licenses[0];
        return {
          id: u.id,
          username: u.username,
          loftName: u.loftName,
          location: u.location,
          identity: u.telegramId ? 'Telegram' : u.qvaPayUsername ? 'QvaPay' : 'Local',
          telegramMasked: maskId(u.telegramId),
          qvaPayUsername: u.qvaPayUsername,
          createdAt: u.createdAt,
          activePigeons: u._count.pigeons,
          captures: u._count.captures,
          breedings: u._count.breedings,
          treatments: u._count.treatments,
          license: lic
            ? {
                type: lic.type,
                expiresAt: lic.expiresAt,
                expired: lic.expiresAt < now,
              }
            : null,
          lastSyncAt: lastSyncMap.get(u.id) || null,
        };
      }),
    });
  } catch (error) {
    console.error('Error al listar usuarios (admin):', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
