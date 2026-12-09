// ============================================
// API: /api/lost-alerts — Alerta comunitaria «se busca» (P6-5, V5 Fase F)
// ============================================
// GET  - La tira comunitaria: alertas ACTIVAS de TODOS los usuarios
//        (ordenadas por recencia, tope 30 — la comunidad «recibe» la
//        alerta al abrirla) + las mías con su estado.
//        Privacidad (regla del plan §6.6): la zona es TEXTO libre del
//        autor, foto y fecha — el punto de captura JAMÁS se publica.
// POST - Publicar alerta: cuota Free 2 ACTIVAS (encontrar/cancelar
//        libera el cupo); el ejemplar referenciado debe ser propio.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';

/** Tope de la tira comunitaria (gasto acotado por lectura). */
const FEED_LIMIT = 30;

/** Validación del cuerpo de la alerta (mensajes en español, D1). */
function validateAlertInput(body: unknown): { ok: true } | { ok: false; message: string } {
  const zone = typeof (body as { zone?: unknown })?.zone === 'string'
    ? (body as { zone: string }).zone.trim()
    : '';
  const ringNumber =
    typeof (body as { ringNumber?: unknown })?.ringNumber === 'string'
      ? (body as { ringNumber: string }).ringNumber.trim()
      : '';
  const color =
    typeof (body as { color?: unknown })?.color === 'string'
      ? (body as { color: string }).color.trim()
      : '';
  const notes =
    typeof (body as { notes?: unknown })?.notes === 'string'
      ? (body as { notes: string }).notes.trim()
      : '';

  if (zone.length < 2 || zone.length > 80) {
    return { ok: false, message: 'La zona donde se perdió es obligatoria (2-80 caracteres)' };
  }
  if (ringNumber.length > 30) {
    return { ok: false, message: 'El número de anillo no puede superar 30 caracteres' };
  }
  if (color.length > 40) {
    return { ok: false, message: 'El color/plumaje no puede superar 40 caracteres' };
  }
  if (notes.length > 280) {
    return { ok: false, message: 'Las notas no pueden superar 280 caracteres' };
  }
  // Identificable: o el anillo o el color — si no, «una paloma gris en La
  // Habana» no es localizable ni útil para la comunidad.
  if (!ringNumber && !color) {
    return { ok: false, message: 'Indica el anillo o al menos el color/plumaje de la paloma' };
  }
  return { ok: true };
}

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Tira comunitaria: activas de todos (la zona como texto público).
    const active = await db.lostAlert.findMany({
      where: { status: 'ACTIVE' },
      include: {
        user: { select: { id: true, username: true, loftName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: FEED_LIMIT,
    });

    const mine = await db.lostAlert.findMany({
      where: { userId },
      include: { pigeon: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
      take: FEED_LIMIT,
    });

    return NextResponse.json({
      active: active.map((a) => ({
        id: a.id,
        ringNumber: a.ringNumber,
        color: a.color,
        zone: a.zone,
        photoUrl: a.photoUrl,
        lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
        notes: a.notes,
        createdAt: a.createdAt.toISOString(),
        author: {
          username: a.user.username,
          loftName: a.user.loftName,
        },
        isMine: a.userId === userId,
      })),
      mine: mine.map((a) => ({
        id: a.id,
        ringNumber: a.ringNumber,
        color: a.color,
        zone: a.zone,
        photoUrl: a.photoUrl,
        status: a.status,
        lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
        pigeonName: a.pigeon?.name ?? null,
        createdAt: a.createdAt.toISOString(),
      })),
    });
  } catch (error) {
    console.error('Error al listar alertas «se busca»:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar alertas' },
      { status: 500 }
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

    // V5 Fase F (P6-5): Free mantiene 2 alertas ACTIVAS; encontrar o
    // retirar libera el cupo. Pro ilimitado.
    const quotaDeny = await requireFreeTierQuota(userId, 'lostAlert');
    if (quotaDeny) return quotaDeny;

    const body = await request.json().catch(() => null);
    const validation = validateAlertInput(body);
    if (!validation.ok) {
      return NextResponse.json({ error: validation.message }, { status: 400 });
    }

    const pigeonId =
      typeof body?.pigeonId === 'string' && body.pigeonId ? body.pigeonId : null;
    const photoUrl =
      typeof body?.photoUrl === 'string' && body.photoUrl ? body.photoUrl : null;
    const lastSeenAtRaw =
      typeof body?.lastSeenAt === 'string' && body.lastSeenAt ? body.lastSeenAt : null;
    const lastSeenAt = lastSeenAtRaw ? new Date(lastSeenAtRaw) : null;
    if (lastSeenAt && Number.isNaN(lastSeenAt.getTime())) {
      return NextResponse.json({ error: 'La fecha de última vista no es válida' }, { status: 400 });
    }

    // El ejemplar referenciado debe ser PROPIO (el control vive en el
    // servidor: publicar la paloma de otro no es opt-in).
    if (pigeonId) {
      const own = await db.pigeon.findFirst({
        where: { id: pigeonId, userId, deletedAt: null },
        select: { id: true, name: true },
      });
      if (!own) {
        return NextResponse.json(
          { error: 'El ejemplar no existe o no es tuyo' },
          { status: 400 }
        );
      }
    }

    const alert = await db.lostAlert.create({
      data: {
        userId,
        pigeonId,
        ringNumber: typeof body?.ringNumber === 'string' ? body.ringNumber.trim() || null : null,
        zone: body.zone.trim(),
        color: typeof body?.color === 'string' ? body.color.trim() || null : null,
        photoUrl,
        lastSeenAt,
        notes: typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null,
        status: 'ACTIVE',
      },
    });

    return NextResponse.json(
      { id: alert.id, status: alert.status, createdAt: alert.createdAt.toISOString() },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al publicar alerta «se busca»:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al publicar la alerta' },
      { status: 500 }
    );
  }
}
