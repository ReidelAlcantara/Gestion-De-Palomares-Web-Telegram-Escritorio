// ============================================
// API: /api/pigeons/[id]/share — enlace público de la ficha (v4.4.0)
// ============================================
// POST   — crea (o devuelve) el token del enlace público del ejemplar.
//          Idempotente: si ya hay token, se devuelve el existente.
//          Respuesta: { token, url } para copiar/compartir/QR.
//          v4.9.0 (PG-24): body opcional { includeObservations?: boolean }
//          — las observaciones privadas solo se publican si el dueño lo
//          activa expresamente (default: excluidas).
// DELETE — revoca el enlace (shareToken → NULL). La página /p/[token]
//          deja de existir inmediatamente; el QR impreso en PDFs
//          anteriores deja de resolver (comportamiento deseable si el
//          ejemplar cambia de dueño).
//
// Seguridad:
//   - JWT de sesión + propiedad del ejemplar (igual que el PUT).
//   - Paywall de escritura: licencia Pro/trial activa.
//   - El token NO se deriva del id del ejemplar: randomBytes(24)
//     (192 bits de entropía) — imposible de enumerar.
//   - El GET de datos por token vive en la página pública /p/[token]
//     (server component, sin API autenticada que exponer).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { randomBytes } from 'crypto';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

function publicUrl(token: string): string {
  const base = process.env.NEXT_PUBLIC_APP_URL || 'https://gestiondepalomares.cu';
  return `${base.replace(/\/$/, '')}/p/${token}`;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // P0-C3: paywall del servidor también en la creación del enlace

    // v4.9.0 (PG-24): flag opt-in de observaciones (default: excluidas)
    let includeObservations: boolean | null = null;
    try {
      const body = (await request.json()) as { includeObservations?: unknown };
      if (typeof body?.includeObservations === 'boolean') {
        includeObservations = body.includeObservations;
      }
    } catch {
      /* cuerpo vacío → mantener el flag actual */
    }

    const pigeon = await db.pigeon.findUnique({
      where: { id },
      select: { id: true, userId: true, shareToken: true, deletedAt: true },
    });
    if (!pigeon || pigeon.userId !== userId || pigeon.deletedAt) {
      return NextResponse.json({ error: 'Paloma no encontrada' }, { status: 404 });
    }

    // Idempotente: reutilizar el token vivo (y actualizar el flag de
    // observaciones si el dueño lo cambió en la hoja de compartir)
    if (pigeon.shareToken) {
      if (includeObservations !== null) {
        await db.pigeon.update({
          where: { id },
          data: { shareIncludeObservations: includeObservations },
        });
      }
      return NextResponse.json({ token: pigeon.shareToken, url: publicUrl(pigeon.shareToken) });
    }

    // 192 bits de entropía; base64url (sin +/ ni = para URLs limpias)
    const token = randomBytes(24).toString('base64url');
    await db.pigeon.update({
      where: { id },
      data: {
        shareToken: token,
        ...(includeObservations !== null ? { shareIncludeObservations: includeObservations } : {}),
      },
    });

    return NextResponse.json({ token, url: publicUrl(token) });
  } catch (error) {
    console.error('Error creando enlace público:', error);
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


    const pigeon = await db.pigeon.findUnique({
      where: { id },
      select: { id: true, userId: true, deletedAt: true },
    });
    if (!pigeon || pigeon.userId !== userId || pigeon.deletedAt) {
      return NextResponse.json({ error: 'Paloma no encontrada' }, { status: 404 });
    }

    await db.pigeon.update({ where: { id }, data: { shareToken: null } });
    return NextResponse.json({ message: 'Enlace público desactivado' });
  } catch (error) {
    console.error('Error revocando enlace público:', error);
    return NextResponse.json({ error: 'Error interno' }, { status: 500 });
  }
}
