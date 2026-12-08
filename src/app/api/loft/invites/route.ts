// ============================================
// API: /api/loft/invites - Invitar un cuidador (V5 Fase A, P8-1)
// ============================================
// POST - El DUEÑO de un palomar genera un código de invitación de un
//        solo uso (8 caracteres, vence en 7 días) que comparte con su
//        futuro cuidador; el cuidador lo canjea en su propia cuenta
//        desde POST /api/loft/join.
//
// Diseño (plan V5 tabla 11 P8-1 «roles del palomar — Pro»):
//  - Solo el dueño del palomar invita: un cuidador NO puede invitar
//    a otros (la invitación es siempre sobre el palomar propio del
//    autenticado, sin body con IDs — imposible señalar el palomar
//    de un tercero).
//  - Puerta Pro del DUEÑO (userHasActivePremium): el equipo es la
//    función Pro de P8-1; el cuidador que se une no paga nada (el
//    plan que manda es el del dueño de los datos).
//  - Rate limit 5 códigos/hora por usuario (los códigos son de un
//    solo uso: compartir la pantalla del dueño no permite enumerar
//    nada ajeno por hash, y el tope evita generación basura).
//  - El código se devuelve UNA sola vez en claro; en BD queda su
//    SHA-256 (patrón SessionLinkCode/anti-replay del repo).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkRateLimit } from '@/lib/rate-limit';
import { userHasActivePremium } from '@/lib/license-guard';
import {
  generateInviteCode,
  hashInviteCode,
  INVITE_TTL_DAYS,
  MAX_ACTIVE_INVITES_PER_LOFT,
} from '@/lib/loft-team';

// 5 códigos por hora: más que los MAX_ACTIVE_INVITES_PER_LOFT vigentes
// (regenerar después de canjearlos todos), techo claro de abuso.
const RATE_MAX = 5;
const RATE_WINDOW_MS = 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // Rate limit por usuario (limitador en memoria — riesgo bajo:
    // el key lleva el userId autenticado, ver cabecera de rate-limit.ts)
    const limit = checkRateLimit(`loft-invite:${userId}`, RATE_MAX, RATE_WINDOW_MS);
    if (!limit.allowed) {
      return NextResponse.json(
        { error: 'Demasiados códigos generados; espera un momento' },
        { status: 429, headers: { 'Retry-After': String(limit.retryAfter ?? 60) } }
      );
    }

    // Puerta Pro del dueño (P8-1): la caché de 5 min de license-guard
    // amortigua el lookup en cada generación.
    if (!(await userHasActivePremium(userId))) {
      return NextResponse.json(
        { error: 'El equipo del palomar es una función del plan Pro' },
        { status: 402 }
      );
    }

    // Tope de invitaciones activas por palomar (higiene del dueño:
    // sin tope, un dueño distraído genera códigos hasta el rate limit
    // eternamente; 5 vigentes basta para cualquier equipo real).
    const activeInvites = await db.loftInviteCode.count({
      where: {
        loftId: userId,
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (activeInvites >= MAX_ACTIVE_INVITES_PER_LOFT) {
      return NextResponse.json(
        {
          error: `Ya tienes ${MAX_ACTIVE_INVITES_PER_LOFT} invitaciones vigentes: espera a que caduquen (7 días) o se usen`,
        },
        { status: 409 }
      );
    }

    // Generar + persistir SOLO el hash (el claro viaja una única vez
    // en esta respuesta — igual que el código de login web por WhatsApp)
    const code = generateInviteCode();
    const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);

    await db.loftInviteCode.create({
      data: {
        loftId: userId,
        codeHash: hashInviteCode(code),
        expiresAt,
      },
    });

    return NextResponse.json(
      {
        code,
        expiresAt: expiresAt.toISOString(),
        ttlDays: INVITE_TTL_DAYS,
        // El UI muestra el código grande y con botón de copiar; caducidad
        // en la misma tarjeta para que el dueño sepa hasta cuándo sirve.
        hint: 'Compártelo con tu cuidador: lo canjea una sola vez en su cuenta',
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('Error al generar invitación del palomar:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al generar la invitación' },
      { status: 500 }
    );
  }
}
