// ============================================
// API: /api/clubs — Clubes digitales (P4-1, V5 Fase E, plan V5 §6.4)
// ============================================
// GET  - Clubs donde el usuario es miembro activo (fundados + invitado)
//        y sus roles; incluye el conteo de miembros por club.
// POST - Fundar un club: nombre + slug público saneado + reglamento.
//        Cuota «Free básico / Club completo»: 1 club por usuario Free
//        (requireFreeTierQuota reutiliza el mismo guard de fases
//        previas); la membresía del fundador (ORGANIZER) se crea en la
//        MISMA transacción — un club sin organizador no puede existir.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';
import { sanitizeClubSlug } from '@/lib/clubs';

/** Tope de clubs fundados por usuario (cuota Free; Pro ilimitado). */
const FREE_CLUB_LIMIT = 1;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    // Membresías activas del usuario con el club y conteo de co-miembros
    const memberships = await db.clubMembership.findMany({
      where: { userId, status: 'ACTIVE' },
      include: {
        club: {
          select: {
            id: true,
            name: true,
            slug: true,
            logo: true,
            location: true,
            deletedAt: true,
            _count: { select: { memberships: { where: { status: 'ACTIVE' } } } },
          },
        },
      },
      orderBy: { joinedAt: 'asc' },
    });

    const result = memberships
      .filter((m) => m.club.deletedAt === null)
      .map((m) => ({
        id: m.club.id,
        name: m.club.name,
        slug: m.club.slug,
        logo: m.club.logo,
        location: m.club.location,
        role: m.role,
        memberCount: m.club._count.memberships,
        joinedAt: m.joinedAt.toISOString(),
      }));

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error al listar clubs del usuario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar clubs' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD (orden del repo): auth fail-fast, luego cuota Free.
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase E (P4-1): clubes «Free básico / Club completo» — Free
    // funda 1 club; Pro (licencia) ilimitado. Mismo guard de fases B-D.
    const quotaDeny = await requireFreeTierQuota(userId, 'club');
    if (quotaDeny) return quotaDeny;

    const body = await request.json().catch(() => null);
    const name = typeof body?.name === 'string' ? body.name.trim() : '';
    const rawSlug = typeof body?.slug === 'string' ? body.slug : '';
    const rules = typeof body?.rules === 'string' ? body.rules.trim() : '';
    const location = typeof body?.location === 'string' ? body.location.trim() : '';

    // Validaciones (mensajes en español, D1)
    if (!name || name.length < 3 || name.length > 60) {
      return NextResponse.json(
        { error: 'El nombre del club es obligatorio (3-60 caracteres)' },
        { status: 400 },
      );
    }
    const slug = sanitizeClubSlug(rawSlug || name);
    if (!slug || slug.length < 3) {
      return NextResponse.json(
        { error: 'No se pudo derivar un slug válido del nombre (mínimo 3 caracteres)' },
        { status: 400 },
      );
    }

    // Slug único: collision → 409 con explicación (la página pública
    // del club vive en /club/<slug> — dos clubs no pueden compartirlo)
    const existing = await db.club.findUnique({ where: { slug }, select: { id: true } });
    if (existing) {
      return NextResponse.json(
        { error: 'Ese slug público ya está ocupado por otro club — elige otro' },
        { status: 409 },
      );
    }

    // TRANSACCIÓN: club + membresía ORGANIZER del fundador (atómica —
    // un club sin organizador jamás llega a existir)
    const club = await db.$transaction(async (tx) => {
      const created = await tx.club.create({
        data: {
          ownerId: userId,
          name,
          slug,
          rules: rules || null,
          location: location || null,
        },
      });
      await tx.clubMembership.create({
        data: {
          clubId: created.id,
          userId,
          role: 'ORGANIZER',
          status: 'ACTIVE',
        },
      });
      return created;
    });

    return NextResponse.json(
      {
        id: club.id,
        name: club.name,
        slug: club.slug,
        rules: club.rules,
        location: club.location,
        role: 'ORGANIZER',
        memberCount: 1,
        createdAt: club.createdAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al fundar club:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al fundar el club' },
      { status: 500 },
    );
  }
}

