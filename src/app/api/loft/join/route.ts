// ============================================
// API: /api/loft/join - Unirse a un palomar como cuidador (V5 Fase A, P8-1)
// ============================================
// POST - Un usuario autenticado canjea un código de invitación y pasa
//        a ser cuidador ACTIVO del palomar del dueño que lo emitió.
//
// Diseño (anti-replay del canje — mismo contrato de SessionLinkCode):
//  - El código viaja en el body { code }; se normaliza (mayúsculas,
//    sin espacios/guiones) y se busca por HASH SHA-256 (nunca claro).
//  - El CONSUMO se reclama con updateMany condicionado a
//    consumedAt IS NULL dentro de la MISMA transacción que crea la
//    membresía: dos canjes simultáneos del mismo código → uno solo
//    afecta la fila, el otro ve 0 filas y responde 409 (idempotencia
//    REAL, patrón del reclamo de premiación N-07 de la auditoría).
//  - Caducado (7 días) o ya usado → 404 genérico sin revelar cuál.
//  - Unirse al palomar PROPIO o re-unirse a un palomar donde ya se es
//    cuidador activo → 409 con explicación.
//  - Tope de 5 colaboraciones activas por cuidador (higiene: quien
//    cuida más palomares que eso está haciendo otra cosa).
//  - La respuesta incluye el nombre del dueño/palomar para que el UI
//    del cuidador confirme «Ya colaboras en el palomar de X».
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import {
  hashInviteCode,
  normalizeInviteCode,
  MAX_ACTIVE_MEMBERSHIPS_PER_USER,
} from '@/lib/loft-team';

// 10 canjes por 15 minutos: el cuidador humano escribe un código de
// 8 caracteres — 10 intentos son typo + reintentos, más es fuerza
// bruta contra el espacio de 51^8 ≈ 10^13 (impracticable de todos modos).
const RATE_MAX = 10;
const RATE_WINDOW_MS = 15 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // Rate limit por usuario autenticado (fuerza bruta de códigos).
    const limit = checkRateLimit(`loft-join:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos; espera un momento' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfter ?? 60) } }
      );
    }

    const body = await request.json().catch(() => null);
    const rawCode = typeof body?.code === 'string' ? body.code : '';
    const code = normalizeInviteCode(rawCode);

    // Validación server-side del formato (la misma del cliente):
    // 8 caracteres del alfabeto sin ambiguos.
    if (!/^[A-HJKMNP-Z2-9]{8}$/.test(code)) {
      return NextResponse.json(
        { error: 'Código inválido: 8 caracteres, sin espacios' },
        { status: 400 }
      );
    }

    // Buscar la invitación por hash (nunca por código en claro)
    const invite = await db.loftInviteCode.findUnique({
      where: { codeHash: hashInviteCode(code) },
    });
    if (!invite || invite.consumedAt || invite.expiresAt < new Date()) {
      // 404 genérico: no revela si el problema fue caducidad o uso.
      return NextResponse.json(
        { error: 'Código inválido, vencido o ya usado' },
        { status: 404 }
      );
    }

    // Guardas de coherencia ANTES de tocar la BD transaccionalmente
    // (errores explicables de una vez, sin gastar transacciones).
    if (invite.loftId === userId) {
      return NextResponse.json(
        { error: 'No puedes unirte a tu propio palomar: este código es para un cuidador' },
        { status: 409 }
      );
    }

    const existing = await db.loftMember.findUnique({
      where: { loftId_memberId: { loftId: invite.loftId, memberId: userId } },
    });
    if (existing && existing.status === 'ACTIVE') {
      return NextResponse.json(
        { error: 'Ya colaboras en este palomar' },
        { status: 409 }
      );
    }

    const activeMemberships = await db.loftMember.count({
      where: { memberId: userId, status: 'ACTIVE' },
    });
    if (activeMemberships >= MAX_ACTIVE_MEMBERSHIPS_PER_USER) {
      return NextResponse.json(
        { error: `Llegaste al tope de ${MAX_ACTIVE_MEMBERSHIPS_PER_USER} palomares donde colaborar` },
        { status: 409 }
      );
    }

    // ============================================
    // TRANSACCIÓN: reclamar el código (un solo uso) + crear la
    // membresía ACTIVA. El updateMany condicionado a consumedAt IS
    // NULL es el candado anti doble-canje: dos canjes concurrentes
    // del mismo código → uno afecta 1 fila, el otro 0 → aborta 409.
    // ============================================
    const result = await db.$transaction(async (tx) => {
      const claimed = await tx.loftInviteCode.updateMany({
        where: {
          id: invite.id,
          consumedAt: null, // candado anti-replay
        },
        data: {
          consumedAt: new Date(),
          consumedBy: userId,
        },
      });
      if (claimed.count !== 1) {
        // El código fue canjeado por otra petición en esta carrera:
        // la transacción entera se aborta (membresía NO se crea).
        return { ok: false as const };
      }

      // Membresía previa REVOKADA del mismo par → se reactiva
      // (reinvitación del cuidador que volvió) en lugar de chocar con
      // el unique(loftId, memberId); se renueva joinedAt.
      if (existing && existing.status === 'REVOKED') {
        await tx.loftMember.update({
          where: { id: existing.id },
          data: {
            status: 'ACTIVE',
            joinedAt: new Date(),
            revokedAt: null,
          },
        });
      } else {
        await tx.loftMember.create({
          data: {
            loftId: invite.loftId,
            memberId: userId,
            role: 'CAREGIVER',
            status: 'ACTIVE',
          },
        });
      }

      // Datos del dueño para la confirmación del cuidador
      const owner = await tx.user.findUnique({
        where: { id: invite.loftId },
        select: { username: true, loftName: true },
      });
      return { ok: true as const, owner };
    });

    if (!result.ok) {
      return NextResponse.json(
        { error: 'El código acaba de usarse en otra petición' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      {
        ok: true,
        loft: {
          loftId: invite.loftId,
          ownerName: result.owner?.username ?? 'dueño',
          loftName: result.owner?.loftName ?? null,
        },
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al unirse a un palomar:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al unirse al palomar' },
      { status: 500 }
    );
  }
}
