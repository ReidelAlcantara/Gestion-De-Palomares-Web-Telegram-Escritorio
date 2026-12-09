// ============================================
// API: /api/loft-profile — Perfil público del palomar (P6-1, V5 Fase F)
// ============================================
// GET    - El perfil público PROPIO (null si aún no ha optado).
// POST   - OPT-IN: crear el perfil (función Pro del plan §6.6 P6-1) —
//          el slug público se deriva saneado del nombre; collision →
//          409 (la página pública vive en /loft/[slug]).
// PATCH  - Editar el propio perfil (los ejemplares destacados deben
//          ser PROPIOS — verificado en servidor).
// DELETE - OPT-OUT: retirar el perfil público (borrado, no oculto:
//          la página /loft/[slug] pasa a 404 de inmediato).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireProFeature } from '@/lib/freemium';
import { sanitizeLoftSlug, validateLoftProfileInput, LOFT_SLUG_MAX } from '@/lib/loft-profile';
import { MAX_FEATURED_PIGEONS } from '@/lib/auctions';

/** Serialización canónica (misma forma para GET/POST/PATCH). */
function serialize(profile: {
  userId: string;
  slug: string;
  displayName: string;
  bio: string | null;
  coverUrl: string | null;
  featuredPigeons: unknown;
  showSeasonStats: boolean;
  createdAt: Date;
  updatedAt: Date;
}) {
  const featured = Array.isArray(profile.featuredPigeons)
    ? (profile.featuredPigeons as string[])
    : [];
  return {
    slug: profile.slug,
    displayName: profile.displayName,
    bio: profile.bio,
    coverUrl: profile.coverUrl,
    featuredPigeonIds: featured,
    showSeasonStats: profile.showSeasonStats,
    createdAt: profile.createdAt.toISOString(),
    updatedAt: profile.updatedAt.toISOString(),
  };
}

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const profile = await db.publicLoftProfile.findUnique({
      where: { userId },
    });
    return NextResponse.json(profile ? serialize(profile) : null);
  } catch (error) {
    console.error('Error al leer el perfil público:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al leer el perfil' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase F (P6-1): el perfil público del palomar es Pro según el
    // plan («Página opt-in /loft/[slug] … Plan: Pro»).
    const proDeny = await requireProFeature(userId, 'publicProfile');
    if (proDeny) return proDeny;

    // Solo un perfil por usuario (unique) — opt-in repetido → 409.
    const existing = await db.publicLoftProfile.findUnique({ where: { userId } });
    if (existing) {
      return NextResponse.json(
        { error: 'Ya tienes perfil público — edítalo o retíralo' },
        { status: 409 }
      );
    }

    const body = await request.json().catch(() => null);
    const displayName =
      typeof body?.displayName === 'string' ? body.displayName.trim() : '';
    const bio = typeof body?.bio === 'string' && body.bio.trim() ? body.bio.trim() : null;
    const coverUrl =
      typeof body?.coverUrl === 'string' && body.coverUrl ? body.coverUrl : null;
    const rawSlug = typeof body?.slug === 'string' ? body.slug : '';

    const validation = validateLoftProfileInput({ displayName, bio, featuredPigeonIds: body?.featuredPigeonIds });
    if (!validation.ok) {
      return NextResponse.json({ error: validation.message }, { status: 400 });
    }

    const slug = sanitizeLoftSlug(rawSlug || displayName);
    if (!slug || slug.length < 3) {
      return NextResponse.json(
        { error: `No se pudo derivar un slug válido del nombre (${LOFT_SLUG_MAX} máx) — elige otro` },
        { status: 400 }
      );
    }
    const collision = await db.publicLoftProfile.findUnique({ where: { slug } });
    if (collision) {
      return NextResponse.json(
        { error: 'Ese slug público ya está ocupado por otro palomar — elige otro' },
        { status: 409 }
      );
    }

    const profile = await db.publicLoftProfile.create({
      data: {
        userId,
        slug,
        displayName,
        bio,
        coverUrl,
        showSeasonStats: true,
      },
    });
    return NextResponse.json(serialize(profile), { status: 201 });
  } catch (error) {
    console.error('Error al crear el perfil público:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al crear el perfil' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const profile = await db.publicLoftProfile.findUnique({ where: { userId } });
    if (!profile) {
      return NextResponse.json(
        { error: 'No tienes perfil público — créalo primero' },
        { status: 404 }
      );
    }

    const body = await request.json().catch(() => null);
    const displayName =
      typeof body?.displayName === 'string' ? body.displayName.trim() : profile.displayName;
    const bio =
      typeof body?.bio === 'string'
        ? body.bio.trim() || null
        : profile.bio;
    const coverUrl =
      typeof body?.coverUrl === 'string'
        ? body.coverUrl || null
        : profile.coverUrl;
    const showSeasonStats =
      typeof body?.showSeasonStats === 'boolean' ? body.showSeasonStats : profile.showSeasonStats;

    const featuredPigeonIds =
      body?.featuredPigeonIds === undefined
        ? (Array.isArray(profile.featuredPigeons) ? (profile.featuredPigeons as string[]) : [])
        : Array.isArray(body.featuredPigeonIds)
          ? (body.featuredPigeonIds as string[])
          : null;
    if (featuredPigeonIds === null) {
      return NextResponse.json(
        { error: 'Los ejemplares destacados deben ser una lista de ids' },
        { status: 400 }
      );
    }

    const validation = validateLoftProfileInput({ displayName, bio, featuredPigeonIds });
    if (!validation.ok) {
      return NextResponse.json({ error: validation.message }, { status: 400 });
    }
    if (featuredPigeonIds.length > MAX_FEATURED_PIGEONS) {
      return NextResponse.json(
        { error: `Se destacan como máximo ${MAX_FEATURED_PIGEONS} ejemplares` },
        { status: 400 }
      );
    }

    // Los destacados deben ser PROPIOS y vivos (el control vive aquí,
    // no en la UI: presumir el palomar de otro no es opt-in).
    if (featuredPigeonIds.length > 0) {
      const ownCount = await db.pigeon.count({
        where: { id: { in: featuredPigeonIds }, userId, deletedAt: null },
      });
      if (ownCount !== featuredPigeonIds.length) {
        return NextResponse.json(
          { error: 'Algún ejemplar destacado no existe o no es tuyo' },
          { status: 400 }
        );
      }
    }

    const updated = await db.publicLoftProfile.update({
      where: { userId },
      data: {
        displayName,
        bio,
        coverUrl,
        showSeasonStats,
        featuredPigeons: featuredPigeonIds,
      },
    });
    return NextResponse.json(serialize(updated));
  } catch (error) {
    console.error('Error al editar el perfil público:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al editar el perfil' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // OPT-OUT: el perfil se BORRA (la página /loft/[slug] muere al
    // instante — sin cachés que la resuciten).
    await db.publicLoftProfile.deleteMany({ where: { userId } });
    return NextResponse.json({ removed: true });
  } catch (error) {
    console.error('Error al retirar el perfil público:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al retirar el perfil' },
      { status: 500 }
    );
  }
}
