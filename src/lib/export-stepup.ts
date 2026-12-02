// ============================================
// STEP-UP AUTHENTICATION PARA ACCIONES SENSIBLES
// (export de respaldo · borrado total del palomar)
// ============================================
// v4.3.14 (P1-07, 3ª verificación externa): el export descarga TODO el
// palomar solo con el JWT de la sesión — se exige un CÓDIGO DE UN SOLO
// USO que el servidor crea y la UI muestra; el usuario lo re-introduce.
//
// v4.9.0 (PG-09 + PG-25, auditoría 2026-11-28): los challenges ahora son
// PERSISTENTES (tabla step_up_challenges) y multi-propósito:
//   - ANTES: un Map EN MEMORIA POR INSTANCIA serverless — crear el
//     challenge en una instancia y verificarlo en otra fallaba de forma
//     intermitente (el propio diseño reconocía el defecto).
//   - AHORA: BD compartida (todas las instancias ven el mismo código),
//     hash del código (nunca en claro), TTL de 10 min, máx. 5 intentos,
//     consumo ATÓMICO (un código no sirve dos veces) y limpieza de
//     expirados.
//   - El borrado total (reset) usa el MISMO mecanismo con propósito
//     'RESET' (PG-25): además del confirm textual "RESET" se exige un
//     código de un solo uso.
//
// Nota de diseño honesta (heredada): la app NO tiene contraseñas
// (Google/Telegram/QvaPay OAuth — no hay factor de conocimiento que
// preguntar). El código actúa como confirmación explícita de presencia
// ante la UI por un canal visible al usuario; viaja por el mismo HTTP,
// así que NO debe presentarse como reautenticación fuerte — para eso
// haría falta un segundo canal (bot de Telegram / otro dispositivo),
// documentado como mejora futura en el informe.
// ============================================
import { createHash, randomInt, timingSafeEqual } from 'crypto';

// Tipo del cliente Prisma (import dinámico — evita arrastrar la BD a los
// bundles que solo importan este módulo por tipos)
type DbClient = (typeof import('@/lib/db'))['db'];

export type StepUpPurpose = 'EXPORT' | 'RESET';

type StepUpVerdict =
  | { ok: true }
  | { ok: false; reason: 'no-challenge' | 'expired' | 'too-many' | 'mismatch' | 'already-used' | 'store-error' };

const TTL_MS = 10 * 60 * 1000; // 10 minutos
const MAX_ATTEMPTS = 5;

/** Hash estable del código (nunca se guarda el código en claro). */
function hashCode(userId: string, purpose: StepUpPurpose, code: string): string {
  return createHash('sha256').update(`${purpose}:${userId}:${code}`).digest('hex');
}

/** Comparación timing-safe de hashes hex (misma longitud siempre). */
function safeHashEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Crea (o renueva) el challenge del usuario para un propósito.
 * Devuelve el código en claro (la UI lo muestra y el usuario lo
 * re-introduce); en BD queda solo su hash. Pisa al anterior.
 */
export async function createStepUpChallenge(
  userId: string,
  purpose: StepUpPurpose
): Promise<{ code: string; expiresInSeconds: number }> {
  const { db } = await import('@/lib/db');
  const code = String(randomInt(100000, 1000000)); // 6 dígitos cripto-random
  const now = new Date();

  // Limpieza oportunista de expirados (>1h): barata y amortizada
  await db.stepUpChallenge
    .deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 60 * 60 * 1000) } } })
    .catch(() => { /* best-effort */ });

  // Un challenge vivo por (userId, purpose): el nuevo pisa al viejo
  await db.stepUpChallenge.upsert({
    where: { userId_purpose: { userId, purpose } },
    update: {
      codeHash: hashCode(userId, purpose, code),
      attempts: 0,
      createdAt: now,
      expiresAt: new Date(now.getTime() + TTL_MS),
      consumedAt: null,
    },
    create: {
      userId,
      purpose,
      codeHash: hashCode(userId, purpose, code),
      attempts: 0,
      createdAt: now,
      expiresAt: new Date(now.getTime() + TTL_MS),
    },
  });

  // B3 (ítem 7, plan fase 4): sin userId en el log — el identificador
  // ya está en el contexto de la request que dispara el paso; aquí solo
  // el evento operativo (propósito + timestamp) para trazabilidad.
  console.log(`[STEP-UP ${purpose}] challenge creado`, {
    at: now.toISOString(),
    expiresInSeconds: TTL_MS / 1000,
  });
  return { code, expiresInSeconds: TTL_MS / 1000 };
}

/**
 * Valida y CONSUME el código (un solo uso). ok → autorizado.
 * El consumo es atómico (updateMany condicionado): dos verificaciones
 * concurrentes con el mismo código no pueden pasar ambas.
 */
export async function verifyStepUpCode(
  userId: string,
  purpose: StepUpPurpose,
  input: string
): Promise<StepUpVerdict> {
  try {
    const { db } = await import('@/lib/db');
    return await verifyWithDb(db, userId, purpose, input);
  } catch {
    return { ok: false, reason: 'store-error' };
  }
}

/** Verificación contra un cliente Prisma ya resuelto (separa I/O de lógica). */
async function verifyWithDb(
  db: DbClient,
  userId: string,
  purpose: StepUpPurpose,
  input: string
): Promise<StepUpVerdict> {

  const challenge = await db.stepUpChallenge.findUnique({
    where: { userId_purpose: { userId, purpose } },
  });
  if (!challenge) {
    console.warn(`[STEP-UP ${purpose}] verificación sin challenge`, { at: new Date().toISOString() });
    return { ok: false, reason: 'no-challenge' };
  }
  if (challenge.consumedAt) {
    return { ok: false, reason: 'already-used' };
  }
  if (Date.now() > challenge.expiresAt.getTime()) {
    await db.stepUpChallenge.delete({ where: { id: challenge.id } }).catch(() => {});
    console.warn(`[STEP-UP ${purpose}] código caducado`, { at: new Date().toISOString() });
    return { ok: false, reason: 'expired' };
  }
  if (challenge.attempts >= MAX_ATTEMPTS) {
    await db.stepUpChallenge.delete({ where: { id: challenge.id } }).catch(() => {});
    console.warn(`[STEP-UP ${purpose}] intentos agotados`, { at: new Date().toISOString() });
    return { ok: false, reason: 'too-many' };
  }

  const matches = safeHashEqual(hashCode(userId, purpose, input.trim()), challenge.codeHash);
  if (!matches) {
    await db.stepUpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    console.warn(`[STEP-UP ${purpose}] código incorrecto`, {
      attempts: challenge.attempts + 1,
      at: new Date().toISOString(),
    });
    return { ok: false, reason: 'mismatch' };
  }

  // Consumo ATÓMICO: solo la primera verificación correcta gana;
  // un replay concurrente ve consumedAt ≠ null y se rechaza.
  const consumed = await db.stepUpChallenge.updateMany({
    where: { id: challenge.id, consumedAt: null },
    data: { consumedAt: new Date() },
  });
  if (consumed.count !== 1) {
    return { ok: false, reason: 'already-used' };
  }

  console.log(`[STEP-UP ${purpose}] autorizado`, { at: new Date().toISOString() });
  return { ok: true };
}

// ── Compatibilidad con la API histórica del export (nombres originales) ──

export async function createExportChallenge(userId: string): Promise<{ code: string; expiresInSeconds: number }> {
  return createStepUpChallenge(userId, 'EXPORT');
}

export async function verifyExportCode(userId: string, input: string): Promise<StepUpVerdict> {
  return verifyStepUpCode(userId, 'EXPORT', input);
}
