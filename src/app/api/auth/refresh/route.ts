// ============================================
// API: ROTAR SESIÓN PROPIA (plan fase 1, bloque B1)
// POST /api/auth/refresh
//
// Rota la credencial de sesión:
//   - Sesión opaca (cookie o Bearer): valida la actual → emite un
//     token nuevo (misma familia, mismo transporte) → marca la fila
//     antigua como retirada (replacedById). Un replay del token
//     retirado revoca la familia completa (detección de robo).
//   - JWT legacy (B6, ventana de migración): el Bearer legacy YA NO
//     autentica rutas — solo sirve AQUÍ, UNA vez, para canjearse por
//     una sesión opaca NUEVA (la usa el APK en B5 para migrar
//     transparentemente localStorage → almacenamiento seguro, y las
//     APK viejas que se actualizan tras el teardown). El contrato
//     estricto de verifyJWT (PG-07) valida el token y su tv se
//     comprueba contra users.tokenVersion (revocación global).
//   - Sin sesión (ni opaca ni legacy válida): 401 — smoke diario del
//     plan (B6): /api/auth/refresh sin sesión → 401.
//
// Transporte de la respuesta:
//   - kind 'cookie' (web/PWA/QvaPay): Set-Cookie '__Host-' HttpOnly
//   - kind 'native' (APK): { token, expiresAt } en el body
//
// CSRF: cuando la autenticación llegó por COOKIE, se verifica Origin
// (SameSite=Lax ya cubre el caso general; esto es defensa en
// profundidad — bloque B2 del plan).
//
// Rate limit: 30 rotaciones / 10 min por usuario, persistido en BD
// (dbCheckRateLimit — atómico entre instancias; el checkRateLimit en
// memoria es best-effort por instancia y NO sirve para auth en
// serverless).
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { dbCheckRateLimit } from '@/lib/rate-limit';
import { createHash } from 'crypto';
import { extractAuthContext, verifyJWT } from '@/lib/auth';
import { Prisma } from '@/generated/prisma/client';
import {
  buildSessionCookie,
  createSession,
  getSessionTokenFromBearer,
  getSessionTokenFromCookie,
  isAllowedWebOrigin,
  rotateSession,
  type SessionKind,
  type SessionPlatform,
} from '@/lib/session';

/** Body opcional del canje legacy: transporte/plataforma de la sesión nueva. */
async function readLegacyBodyKind(
  request: NextRequest
): Promise<{ kind: SessionKind; platform: SessionPlatform }> {
  // kind/platform opcionales: el APK pide 'native', la web (localStorage)
  // migra a 'cookie'. Defaults sensatos.
  let kind: SessionKind = 'cookie';
  let platform: SessionPlatform = 'web';
  try {
    const body = (await request.json()) as { kind?: unknown; platform?: unknown } | null;
    if (body?.kind === 'native') kind = 'native';
    if (body?.platform === 'android') platform = 'android';
  } catch {
    // Sin body / JSON inválido: defaults (cookie/web)
  }
  return { kind, platform };
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await extractAuthContext(request);

    // ============================================
    // Caso 1: sesión opaca (cookie o Bearer nativo) → ROTAR
    // ============================================
    if (ctx && (ctx.method === 'cookie' || ctx.method === 'bearer-opaque')) {
      // Rate limit atómico por usuario (BD, no memoria)
      const rl = await dbCheckRateLimit(`auth-refresh:${ctx.userId}`, 30, 10 * 60 * 1000);
      if (!rl.allowed) {
        return NextResponse.json(
          { error: 'Demasiadas rotaciones. Espera antes de reintentar.' },
          { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
        );
      }

      // CSRF: solo aplica cuando la credencial viajó por cookie (el
      // Bearer nativo no es afectado por CSRF).
      if (ctx.method === 'cookie' && !isAllowedWebOrigin(request)) {
        return NextResponse.json(
          { error: 'Origin no permitido para operaciones con cookie' },
          { status: 403 }
        );
      }

      const token =
        getSessionTokenFromCookie(request) ?? getSessionTokenFromBearer(request);
      if (!token) {
        return NextResponse.json(
          { error: 'No autorizado: se requiere autenticación válida' },
          { status: 401 }
        );
      }

      const rotated = await rotateSession(token);
      if (!rotated) {
        // Inválida, expirada, revocada o REPLAY (familia revocada)
        return NextResponse.json(
          { error: 'Sesión inválida, expirada o ya rotada' },
          { status: 401 }
        );
      }

      if (rotated.kind === 'cookie') {
        return NextResponse.json(
          {
            success: true,
            sessionMode: 'opaque',
            expiresAt: rotated.expiresAt.toISOString(),
          },
          { headers: { 'Set-Cookie': buildSessionCookie(rotated.token, rotated.expiresAt) } }
        );
      }
      return NextResponse.json({
        success: true,
        sessionMode: 'opaque',
        token: rotated.token,
        expiresAt: rotated.expiresAt.toISOString(),
      });
    }

    // ============================================
    // Caso 2 (B6): JWT legacy → CANJE por sesión opaca.
    // El Bearer legacy YA NO autentica rutas (teardown del dual-mode):
    // este es el ÚNICO punto donde sigue resolviendo, una sola vez,
    // para que las APK que se actualizan tras el teardown migren su
    // JWT sobreviviente sin volver a iniciar sesión.
    // ============================================
    const authHeader = request.headers.get('Authorization');
    const bearer = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : null;
    if (bearer && bearer.includes('.')) {
      const payload = verifyJWT(bearer);
      const legacyUserId = typeof payload?.userId === 'string' ? payload.userId : null;

      if (legacyUserId) {
        // Revocación global: el tv del JWT debe coincidir con el
        // tokenVersion VIGENTE del usuario (lectura directa de BD: el
        // canje es un evento raro de la ventana de migración — sin
        // cache, el estado fresco es el contrato).
        const user = await db.user.findUnique({
          where: { id: legacyUserId },
          select: { tokenVersion: true },
        });
        const tokenVersion = (payload!.tv as number | undefined) ?? 0;
        if (user && user.tokenVersion === tokenVersion) {
          // Rate limit atómico por usuario (BD, no memoria) — mismo
          // presupuesto que la rotación.
          const rl = await dbCheckRateLimit(`auth-refresh:${legacyUserId}`, 30, 10 * 60 * 1000);
          if (!rl.allowed) {
            return NextResponse.json(
              { error: 'Demasiadas rotaciones. Espera antes de reintentar.' },
              { status: 429, headers: { 'Retry-After': String(rl.retryAfter || 60) } }
            );
          }

          // v4.25.0 (N-11, auditoría 4.24.0 — P1/P2): CANJE ÚNICO. ANTES
          // el mismo JWT legacy podía canjearse repetidamente mientras
          // siguiera vigente (cada canje creaba una sesión nueva) — el
          // comentario del código prometía «una sola vez» sin cumplirlo,
          // ampliando la vida práctica de un token comprometido. AHORA
          // el hash SHA-256 del token se registra en legacy_jwt_redeems
          // (tokenHash UNIQUE) DENTRO de la transacción que crea la
          // sesión: el segundo canje choca con el UNIQUE, revierte y
          // responde 401. Se guarda el HASH, nunca el token.
          const tokenHash = createHash('sha256').update(bearer).digest('hex');
          const { kind, platform } = await readLegacyBodyKind(request);
          let created;
          try {
            created = await db.$transaction(async (tx) => {
              await tx.legacyJwtRedeem.create({
                data: { tokenHash, userId: legacyUserId },
              });
              return createSession({ userId: legacyUserId, kind, platform }, tx);
            });
          } catch (err) {
            if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
              // Ya canjeado: el token legacy cumplió su única vida —
              // exigir login nuevo (misma respuesta que un token muerto:
              // el cliente legacy de B5 limpia el residuo al recibir 401).
              return NextResponse.json(
                { error: 'Sesión inválida, expirada o ya rotada' },
                { status: 401 }
              );
            }
            throw err;
          }

          if (kind === 'cookie') {
            return NextResponse.json(
              {
                success: true,
                sessionMode: 'opaque',
                expiresAt: created.expiresAt.toISOString(),
              },
              { headers: { 'Set-Cookie': buildSessionCookie(created.token, created.expiresAt) } }
            );
          }
          return NextResponse.json({
            success: true,
            sessionMode: 'opaque',
            token: created.token,
            expiresAt: created.expiresAt.toISOString(),
          });
        }
      }
      // JWT inválido, expirado, revocado (tv) o usuario borrado: sin
      // migración — el residuo legacy está muerto (el cliente de B5 lo
      // limpia al recibir el 401).
      return NextResponse.json(
        { error: 'Sesión inválida, expirada o ya rotada' },
        { status: 401 }
      );
    }

    // ============================================
    // Caso 3: sin sesión de ningún tipo → 401
    // (smoke diario del plan B6: refresh sin sesión → 401)
    // ============================================
    return NextResponse.json(
      { error: 'No autorizado: se requiere autenticación válida' },
      { status: 401 }
    );
  } catch (error) {
    console.error('[AUTH] Error al rotar sesión:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
