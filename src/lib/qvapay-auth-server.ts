// ============================================
// QVAPAY AUTH (server) - Resolución de cuenta mini-app
// ============================================
// Lógica compartida por la ruta POST /api/auth/qvapay (F3 del plan
// docs/plan-qvapay-miniapps.md §7-F3).
//
// La identidad llega como init_data firmado por QvaPay (verificado
// por verifyQvaPayInitData en src/lib/qvapay.ts — firma HMAC,
// app_uuid, frescura y nonce). Aquí se resuelve la CUENTA de la app:
//
//   a) qvaPayUuid ya vinculado  → login directo + refresco del
//      @username de QvaPay (display) si cambió del lado de QvaPay.
//   b) qvaPayUuid nuevo + create:false → 'unlinked' (sondeo; la UI
//      pregunta si crear cuenta nueva o vincular una existente).
//   c) qvaPayUuid nuevo + create:true → creación de la cuenta con
//      los datos del scope profile. telegramId queda NULL (la cuenta
//      no tiene identidad Telegram — plan §6).
//
// SEGURIDAD:
// - Sin merge automático: la identidad QvaPay no comparte ningún
//   identificador verificable con las cuentas Google/Telegram, así
//   que NUNCA se vincula por semejanza de nombre (anti-secuestro).
//   La vinculación de cuentas preexistentes se hace explícita y
//   verificada (F5: código de vinculación) o por el admin.
// - Race safety: dos logins concurrentes con el mismo qvaPayUuid
//   nuevo → el unique constraint decide; el perdedor re-lee y
//   devuelve la cuenta ya creada (sin error al usuario).
// ============================================
import { db } from '@/lib/db';
import type { VerifiedQvaPayIdentity } from '@/lib/qvapay';

export interface QvaPayAccount {
  userId: string;
  username: string;
  loftName: string | null;
  location: string | null;
  tipsCompleted: boolean;
  // v5.0 (plan §6): null en cuentas nacidas en QvaPay; las cuentas
  // Google conservan su tag "google-{sub}" y las Telegram su ID real.
  telegramId: string | null;
  qvaPayUuid: string;
  qvaPayUsername: string | null;
  tokenVersion: number;
  /** true si la cuenta se creó en ESTA llamada (toasts de bienvenida). */
  isNewAccount: boolean;
}

/** Datos mínimos del usuario que la sesión devuelve al cliente. */
type UserRow = {
  id: string;
  username: string;
  loftName: string | null;
  location: string | null;
  tipsCompleted: boolean;
  telegramId: string | null;
  qvaPayUuid: string | null;
  qvaPayUsername: string | null;
  tokenVersion: number | null;
};

function toAccount(u: UserRow, isNewAccount: boolean): QvaPayAccount {
  return {
    userId: u.id,
    username: u.username,
    loftName: u.loftName,
    location: u.location,
    tipsCompleted: u.tipsCompleted,
    telegramId: u.telegramId,
    qvaPayUuid: u.qvaPayUuid!,
    qvaPayUsername: u.qvaPayUsername,
    tokenVersion: u.tokenVersion ?? 0,
    isNewAccount,
  };
}

/**
 * Nombre visible para una cuenta nueva: el nombre completo del
 * profile (name + lastname), si no el @username, si no un fallback
 * neutro. El @handle de QvaPay se guarda aparte (qvaPayUsername).
 */
function displayNameForNewUser(identity: VerifiedQvaPayIdentity): string {
  const full = `${identity.user.name || ''} ${identity.user.lastname || ''}`.trim();
  if (full) return full.slice(0, 60);
  if (identity.user.username) return identity.user.username.slice(0, 60);
  return 'Usuario QvaPay';
}

/**
 * Resuelve la cuenta de la app para una identidad QvaPay verificada.
 *
 * - `{ create: false }` (sondeo): devuelve null si el qvaPayUuid no
 *   está vinculado — sin crear nada. La UI decide el paso siguiente.
 * - `{ create: true }` (definitivo): crea la cuenta si no existe.
 */
export async function resolveQvaPayAccount(
  identity: VerifiedQvaPayIdentity,
  opts: { create: boolean }
): Promise<QvaPayAccount | null> {
  const qvaPayUuid = identity.user.uuid;
  const qvaPayUsername = identity.user.username || null;

  // a) Ya vinculado: login directo (O(1) por índice único)
  const existing = await db.user.findUnique({
    where: { qvaPayUuid },
  });
  if (existing) {
    // Refrescar el @handle de QvaPay si cambió (es display; el uuid
    // es la identidad estable). Tolerante a fallos: no bloquea login.
    if (qvaPayUsername && existing.qvaPayUsername !== qvaPayUsername) {
      await db.user
        .update({
          where: { id: existing.id },
          data: { qvaPayUsername },
        })
        .catch(() => {
          /* refresco cosmético: se conserva el anterior */
        });
      existing.qvaPayUsername = qvaPayUsername;
    }
    return toAccount(existing as UserRow, false);
  }

  // b) Sondeo sin create: la identidad es nueva en PalomaGest
  if (!opts.create) return null;

  // c) Creación. NOTA: telegramId queda null (plan §6) — la cuenta
  //    nace en QvaPay. tipsCompleted:false → el usuario nuevo ve los
  //    consejos iniciales (mismo criterio que Telegram).
  try {
    const created = await db.user.create({
      data: {
        qvaPayUuid,
        qvaPayUsername,
        username: displayNameForNewUser(identity),
        telegramId: null,
        loftName: null,
        loftPhoto: null,
        location: null,
        isDarkMode: false,
        reducedMotion: false,
        tipsCompleted: false,
      },
    });
    return toAccount(created as UserRow, true);
  } catch (error) {
    // Race safety: ¿unique violation de qvaPayUuid? Otra request
    // concurrente creó la cuenta entre nuestro findUnique y create.
    const recheck = await db.user.findUnique({ where: { qvaPayUuid } });
    if (recheck) return toAccount(recheck as UserRow, false);
    throw error;
  }
}
