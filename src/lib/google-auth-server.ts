// ============================================
// GOOGLE AUTH (server) - Verificación y resolución de cuenta
// ============================================
// Lógica compartida por:
//   - POST /api/auth/google          (botón GIS modo popup/callback JS)
//   - POST /api/auth/google/callback (botón GIS modo redirect — login_uri)
//
// Extraída a módulo para reutilizarla sin duplicar (los route.ts
// solo pueden exportar handlers). Verificación SIEMPRE server-side:
//   - tokeninfo de Google valida firma criptográfica y expiración
//   - nosotros validamos aud === GOOGLE_CLIENT_ID, iss y email_verified
// ============================================
import { db } from '@/lib/db';

export interface GoogleTokenInfo {
  aud?: string;
  iss?: string;
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  exp?: string;
  error_description?: string;
}

export interface ResolvedAccount {
  userId: string;
  username: string;
  loftName: string | null;
  location: string | null;
  tipsCompleted: boolean;
  // v5.0 (plan QvaPay §6): telegramId ahora es nullable en el modelo
  // (cuentas QvaPay sin identidad Telegram); las cuentas Google lo
  // conservan como tag sintético "google-{sub}".
  telegramId: string | null;
  tokenVersion: number;
  email: string;
}

// Verifica el ID token contra el endpoint tokeninfo de Google
// (firma + expiración las valida Google; aud/iss/email_verified las
// validamos aquí). Lanza Error con mensaje descriptivo si falla.
export async function verifyGoogleIdToken(credential: string): Promise<GoogleTokenInfo> {
  const res = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`,
    {
      cache: 'no-store',
      // 2026-11-14 (auditoría S-3): sin timeout, un hang de Google
      // congela el login hasta maxDuration (30 s)
      signal: AbortSignal.timeout(10_000),
    }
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
export async function resolveGoogleAccount(info: GoogleTokenInfo): Promise<ResolvedAccount> {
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
