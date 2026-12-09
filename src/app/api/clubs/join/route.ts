// ============================================
// API: /api/clubs/join — Unirse a un club por código (P4-1)
// ============================================
// POST - Un usuario autenticado canjea un código de invitación y pasa
//        a ser MIEMBRO ACTIVO del club. MISMO diseño anti-replay de
//        /api/loft/join: búsqueda por hash, reclamo updateMany
//        condicionado a consumedAt IS NULL dentro de la transacción de
//        la membresía, 404 genérico sin revelar caducidad vs reuso.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { hashClubInviteCode, normalizeClubInviteCode, MAX_MEMBERS_PER_CLUB } from '@/lib/clubs';

// 10 canjes por 15 min: mismo presupuesto anti-fuerza-bruta de loft join
const RATE_MAX = 10;
const RATE_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const limit = checkRateLimit(`club-join:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos; espera un momento' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfter ?? 60) } },
      );
    }

    const body = await request.json().catch(() => null);
    const rawCode = typeof body?.code === 'string' ? body.code : '';
    const code = normalizeClubInviteCode(rawCode);
    if (!/^[A-HJKMNP-Z2-9]{8}$/.test(code)) {
      return NextResponse.json(
        { error: 'Código inválido: 8 caracteres, sin espacios' },
        { status: 400 },
      );
    }

    const invite = await db.clubInviteCode.findUnique({
      where: { codeHash: hashClubInviteCode(code) },
    });
    if (!invite || invite.consumedAt || invite.expiresAt < new Date()) {
      // 404 genérico: no revela caducidad ni reuso (mismo contrato)
      return NextResponse.json(
        { error: 'Código inválido, vencido o ya usado' },
        { status: 404 },
      );
    }

    // Guardas explicables ANTES de la transacción
    const club = await db.club.findFirst({
      where: { id: invite.clubId, deletedAt: null },
      select: { id: true, name: true, slug: true },
    });
    if (!club) {
      return NextResponse.json({ error: 'El club ya no existe' }, { status: 404 });
    }

    const existing = await db.clubMembership.findUnique({
      where: { clubId_userId: { clubId: invite.clubId, userId } },
    });
    if (existing && existing.status === 'ACTIVE') {
      return NextResponse.json(
        { error: 'Ya eres miembro de este club' },
        { status: 409 },
      );
    }

    // Tope de miembros activos del club (higiene del roster)
    const activeMembers = await db.clubMembership.count({
      where: { clubId: invite.clubId, status: 'ACTIVE' },
    });
    if (activeMembers >= MAX_MEMBERS_PER_CLUB) {
      return NextResponse.json(
        { error: `El club llegó a su tope de ${MAX_MEMBERS_PER_CLUB} miembros` },
        { status: 409 },
      );
    }

    // TRANSACCIÓN: reclamar el código (un solo uso) + crear membresía
    const result = await db.$transaction(async (tx) => {
      const claimed = await tx.clubInviteCode.updateMany({
        where: { id: invite.id, consumedAt: null }, // candado anti-replay
        data: { consumedAt: new Date(), consumedBy: userId },
      });
      if (claimed.count !== 1) return { ok: false as const };

      // Membresía previa REVOKADA del mismo par → reactivar
      // (reinvitación del miembro que volvió), renovando joinedAt
      if (existing && existing.status === 'REVOKED') {
        await tx.clubMembership.update({
          where: { id: existing.id },
          data: { status: 'ACTIVE', joinedAt: new Date(), revokedAt: null },
        });
      } else {
        await tx.clubMembership.create({
          data: { clubId: invite.clubId, userId, role: 'MEMBER', status: 'ACTIVE' },
        });
      }
      return { ok: true as const };
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: 'El código acaba de usarse en otra petición' },
        { status: 409 },
      );
    }

    return NextResponse.json(
      { ok: true, club: { id: club.id, name: club.name, slug: club.slug } },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al unirse al club:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al unirse al club' },
      { status: 500 },
    );
  }
}
