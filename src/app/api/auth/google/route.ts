// ============================================
// API: /api/auth/google - Login / Registro con Google
// ============================================
// POST { credential } donde credential es el ID token (JWT) que
// emite Google Identity Services al pulsar el botón "Continuar con
// Google". Flujo:
//
//   1. MODO DORMANTE: si GOOGLE_CLIENT_ID no está configurado → 503
//      { configured: false }. El botón no se renderiza en el cliente
//      (NEXT_PUBLIC_GOOGLE_CLIENT_ID ausente) y esta ruta rechaza
//      cortésmente. Activar = crear credenciales + poner 2 env vars.
//
//   2. VERIFICACIÓN DEL ID TOKEN (server-side, SIEMPRE):
//      - Endpoint tokeninfo de Google valida la firma criptográfica
//        y la expiración (devuelve el payload o error 4xx).
//      - Verificamos además: aud === GOOGLE_CLIENT_ID (CRÍTICO: sin
//        esto, un token emitido para OTRA app podría usarse aquí),
//        iss (accounts.google.com), email_verified === "true".
//      - https://developers.google.com/identity/gsi/web/guides/verify-id-token
//
//   3. RESOLUCIÓN DE CUENTA (mismo modelo EmailAccount, provider google):
//      a) googleId ya vinculado → login directo
//      b) email ya registrado (provider email) → LINKING: se guarda
//         googleId + verified (Google ya verificó el email). El
//         usuario conserva su contraseña: puede entrar por ambos métodos.
//      c) email nuevo → CREACIÓN: User + EmailAccount(provider google,
//         passwordHash null, verified true) en transacción
//
//   4. SESIÓN: mismo JWT HMAC-SHA256 de 30 días que email/telegram
//      ({ userId, email, tv: tokenVersion }). Nada más que integrar:
//      apiFetch, extractUserId y todo el offline-sync funcionan igual.
//
// SEGURIDAD:
// - Rate limit 10/15min por IP (checkGoogleLoginRateLimit)
// - El token NO se confía jamás solo por venir del cliente: la firma
//   la valida Google y aud/iss/email_verified los validamos nosotros.
// - Account linking solo con email VERIFICADO por Google (email_verified).
//   Sin esa garantía, un token con email ajeno podría secuestrar cuentas.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createJWT } from '@/lib/auth';
import { checkGoogleLoginRateLimit, getClientIP } from '@/lib/rate-limit';

// Payload que devuelve tokeninfo (subset de las claims del ID token)
interface GoogleTokenInfo {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  exp?: string;
  error_description?: string;
}

interface ResolvedAccount {
  userId: string;
  username: string;
  loftName: string | null;
  location: string | null;
  tipsCompleted: boolean;
  telegramId: string;
  tokenVersion: number;
  email: string;
}

// Verifica el ID token contra el endpoint tokeninfo de Google
// (firma + expiración las valida Google; aud/iss/email_verified las
// validamos aquí). Lanza Error con mensaje descriptivo si falla.
async function verifyGoogleIdToken(credential: string): Promise<GoogleTokenInfo> {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
    { cache: 'no-store' }
  );

  if (!res.ok) {
    // Token malformado, firma inválida o expirado — Google rechazó
    throw new Error('Token de Google inválido o expirado');
  }

  const info: GoogleTokenInfo = await res.json();

  const clientId = process.env.GOOGLE_CLIENT_ID as string;

  // CRÍTICO: el token debe estar emitido PARA ESTA app. Un ID token
  // válido de otra app (otro aud) no puede autenticar aquí.
  if (info.aud !== clientId) {
    throw new Error('Token emitido para otra aplicación');
  }

  // Emisor legítimo (formas documentadas por Google)
  if (info.iss !== 'accounts.google.com' && info.iss !== 'https://accounts.google.com') {
    throw new Error('Emisor del token no reconocido');
  }

  // subject: la identidad Google estable (numérico, nunca cambia;
  // el email puede cambiar del lado de Google)
  if (!info.sub || !info.email) {
    throw new Error('Token sin identidad (sub/email ausentes)');
  }

  // email_verified llega como string "true"/"false" en tokeninfo
  const verified = info.email_verified === true || info.email_verified === 'true';
  if (!verified) {
    // Sin email verificado NO hacemos linking: el email podría
    // pertenecer a otra persona y una cuenta ajena sería secuestrada
    throw new Error('Email de Google no verificado');
  }

  return info;
}

// Resuelve la cuenta de la app para una identidad Google verificada.
// Orden: googleId vinculado → email existente (linking) → creación.
async function resolveGoogleAccount(info: GoogleTokenInfo): Promise<ResolvedAccount> {
  const email = info.email!.toLowerCase();
  const googleId = info.sub!;
  const profileName = (info.name || '').trim();

  // a) Ya vinculado: login directo (O(1) por índice único)
  const byGoogleId = await db.emailAccount.findUnique({
    where: { googleId },
    include: { user: true },
  });
  if (byGoogleId?.user) {
    // Refrescar el email si cambió del lado de Google (sub es estable,
    // el email no; el índice unique de email puede colisionar con
    // otra cuenta, por eso el update es tolerante a fallos)
    if (byGoogleId.email !== email) {
      await db.emailAccount
        .update({ where: { id: byGoogleId.id }, data: { email, verified: true } })
        .catch(() => {/* colisión de unique con otra cuenta: se conserva el actual */});
    }
    return {
      userId: byGoogleId.user.id,
      username: byGoogleId.user.username,
      loftName: byGoogleId.user.loftName,
      location: byGoogleId.user.location,
      tipsCompleted: byGoogleId.user.tipsCompleted,
      telegramId: byGoogleId.user.telegramId,
      tokenVersion: byGoogleId.user.tokenVersion ?? 0,
      email,
    };
  }

  // b) Email ya registrado con contraseña: vincular Google a la
  //    cuenta existente (email verificado por Google → titular real).
  //    El passwordHash se conserva: ambos métodos siguen operativos.
  const byEmail = await db.emailAccount.findUnique({
    where: { email },
    include: { user: true },
  });
  if (byEmail?.user) {
    // race safety: si otra request vinculo googleId entre ambos reads,
    // el updateMany con where googleId: null no afecta filas y
    // recargamos por googleId (ya vinculado concurrentemente)
    const linked = await db.emailAccount
      .updateMany({
        where: { id: byEmail.id, googleId: null },
        data: { googleId, provider: 'google', verified: true },
      })
      .catch(() => ({ count: 0 }));

    if (linked.count === 0) {
      const recheck = await db.emailAccount.findUnique({
        where: { googleId },
        include: { user: true },
      });
      if (!recheck?.user) {
        throw new Error('Conflicto al vincular la cuenta de Google, reintenta');
      }
      return {
        userId: recheck.user.id,
        username: recheck.user.username,
        loftName: recheck.user.loftName,
        location: recheck.user.location,
        tipsCompleted: recheck.user.tipsCompleted,
        telegramId: recheck.user.telegramId,
        tokenVersion: recheck.user.tokenVersion ?? 0,
        email,
      };
    }

    return {
      userId: byEmail.user.id,
      username: byEmail.user.username,
      loftName: byEmail.user.loftName,
      location: byEmail.user.location,
      tipsCompleted: byEmail.user.tipsCompleted,
      telegramId: byEmail.user.telegramId,
      tokenVersion: byEmail.user.tokenVersion ?? 0,
      email,
    };
  }

  // c) Email nuevo → crear cuenta completa en transacción.
  //    username: nombre del perfil de Google o la parte local del email
  //    (el schema exige username no vacío).
  const fallbackUsername = email.split('@')[0] || 'usuario';
  const username = profileName || fallbackUsername;

  const user = await db.$transaction(async (tx) => {
    const newUser = await tx.user.create({
      data: {
        // Patrón heredado de email-register: telegramId es el tag único
        // de plataforma ("email-{email}"); aquí "google-{sub}", estable
        // aunque el email cambie del lado de Google.
        telegramId: `google-${googleId}`,
        username,
        tipsCompleted: true,
      },
    });

    await tx.emailAccount.create({
      data: {
        userId: newUser.id,
        email,
        passwordHash: null, // cuenta solo-Google: sin contraseña
        provider: 'google',
        googleId,
        verified: true, // Google garantiza el dominio del email
      },
    });

    return newUser;
  });

  return {
    userId: user.id,
    username: user.username,
    loftName: user.loftName,
    location: user.location,
    tipsCompleted: user.tipsCompleted,
    telegramId: user.telegramId,
    tokenVersion: user.tokenVersion ?? 0,
    email,
  };
}

export async function POST(request: NextRequest) {
  try {
    const clientId = process.env.GOOGLE_CLIENT_ID;

    // Modo dormante: sin credenciales configuradas no se autentica a
    // nadie (el botón ni siquiera se muestra en el frontend).
    if (!clientId) {
      return NextResponse.json(
        { error: 'Autenticación con Google no configurada', configured: false },
        { status: 503 }
      );
    }

    const body = await request.json().catch(() => ({}));
    const { credential } = body;

    if (!credential || typeof credential !== 'string') {
      return NextResponse.json({ error: 'Credencial de Google requerida' }, { status: 400 });
    }

    // Rate limiting por IP (mismo presupuesto que email login)
    const clientIP = getClientIP(request);
    const rateLimit = checkGoogleLoginRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos de login. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    // Verificación completa del ID token (firma por Google + claims por nosotros)
    let info: GoogleTokenInfo;
    try {
      info = await verifyGoogleIdToken(credential);
    } catch (verificationError) {
      const message =
        verificationError instanceof Error ? verificationError.message : 'Token inválido';
      console.warn('[AUTH-GOOGLE] Token rechazado:', message);
      return NextResponse.json({ error: message }, { status: 401 });
    }

    // Resolver cuenta (login / linking / creación)
    const account = await resolveGoogleAccount(info);

    // Sesión JWT idéntica a la de email/telegram: 30 días, revocable
    // con tokenVersion (bump en /api/auth/revoke-tokens)
    const token = createJWT(
      { userId: account.userId, email: account.email, tv: account.tokenVersion },
      30
    );

    return NextResponse.json({
      success: true,
      token,
      user: {
        id: account.userId,
        username: account.username,
        loftName: account.loftName,
        location: account.location,
        tipsCompleted: account.tipsCompleted,
        telegramId: account.telegramId,
      },
    });
  } catch (error) {
    console.error('Error en login Google:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
