// ============================================
// API: /api/clubs/invites — Códigos de invitación de club (P4-1)
// ============================================
// POST - El ORGANIZADOR emite un código de un solo uso (8 caracteres,
//        caducidad 7 días, hash SHA-256 persistido — mismo diseño
//        anti-replay de /api/loft/invites). Tope de 10 códigos activos.
// GET  - El organizador ve SUS códigos activos (con el código en claro
//        solo en el momento de la emisión — el listado expone metadatos
//        para limpieza, nunca el hash reversible).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import {
  generateClubInviteCode,
  hashClubInviteCode,
  CLUB_INVITE_TTL_DAYS,
  MAX_ACTIVE_INVITES_PER_CLUB,
  isClubOrganizer,
} from '@/lib/clubs';

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const clubId = typeof body?.clubId === 'string' ? body.clubId : '';

    // Solo el ORGANIZADOR emite invitaciones (regla P4-1 del plan)
    if (!(await isClubOrganizer(userId, clubId))) {
      return NextResponse.json(
        { error: 'Solo el organizador del club puede emitir invitaciones' },
        { status: 403 },
      );
    }

    // Tope de códigos activos (no consumidos ni vencidos) por club
    const activeInvites = await db.clubInviteCode.count({
      where: { clubId, consumedAt: null, expiresAt: { gt: new Date() } },
    });
    if (activeInvites >= MAX_ACTIVE_INVITES_PER_CLUB) {
      return NextResponse.json(
        { error: `Llegaste al tope de ${MAX_ACTIVE_INVITES_PER_CLUB} invitaciones activas por club` },
        { status: 409 },
      );
    }

    // Generar + persistir el hash (el código en claro SOLO en la
    // respuesta — nunca en BD, mismo contrato de loft invites)
    const code = generateClubInviteCode();
    const expiresAt = new Date(Date.now() + CLUB_INVITE_TTL_DAYS * 86_400_000);

    await db.clubInviteCode.create({
      data: { clubId, codeHash: hashClubInviteCode(code), expiresAt },
    });

    return NextResponse.json(
      { code, expiresAt: expiresAt.toISOString(), clubId },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al emitir invitación de club:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al emitir la invitación' },
      { status: 500 },
    );
  }
}
