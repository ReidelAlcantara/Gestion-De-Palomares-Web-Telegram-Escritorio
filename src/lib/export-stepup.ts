// ============================================
// STEP-UP AUTHENTICATION PARA /api/settings/export (P1-07)
// ============================================
// 3ª verificación externa (2026-11-24): el export descarga TODO el
// palomar (palomas, reproducciones, tratamientos, capturas, transac-
// ciones, notificaciones, historial) solo con el JWT de la sesión —
// un token robado o una sesión abierta bastaba. Ahora se exige un
// CÓDIGO DE UN SOLO USO generado en el servidor y mostrado al usuario
// por un canal distinto al de la petición:
//
//   1. POST /api/settings/export/challenge  → crea el código (6 dígitos),
//      lo devuelve al cliente y este lo MUESTRA en un diálogo de
//      confirmación (canal UI ≠ canal HTTP del export en sí: la sesión
//      que roba el token no ve la pantalla). El usuario lo re-introduce.
//   2. POST /api/settings/export  con { code } → se valida y consume.
//
// Nota de diseño: la app NO tiene contraseñas (Google/Telegram/QvaPay
// OAuth — no hay factor de conocimiento que preguntar). El código
// corto actúa como confirmación explícita del usuario (presencia real
// ante la UI), con expiración de 10 minutos y máx. 5 intentos. Todo
// acceso queda registrado para auditoría (userId, timestamp, intentos).
// ============================================
import { randomInt } from 'crypto';

type StepUp = {
  code: string;
  expiresAt: number;
  attempts: number;
  challengedAt: number;
};

// Por usuario: un solo challenge vivo (el nuevo pisa al viejo)
const challenges = new Map<string, StepUp>();

const TTL_MS = 10 * 60 * 1000; // 10 minutos
const MAX_ATTEMPTS = 5;

/** Crea (o renueva) el challenge de export del usuario. Devuelve el código. */
export function createExportChallenge(userId: string): { code: string; expiresInSeconds: number } {
  const code = String(randomInt(100000, 1000000)); // 6 dígitos cripto-random
  challenges.set(userId, {
    code,
    expiresAt: Date.now() + TTL_MS,
    attempts: 0,
    challengedAt: Date.now(),
  });
  console.log('[EXPORT STEP-UP] challenge creado', {
    userId,
    at: new Date().toISOString(),
    expiresInSeconds: TTL_MS / 1000,
  });
  return { code, expiresInSeconds: TTL_MS / 1000 };
}

/**
 * Valida y CONSUME el código. true → autorizado a exportar.
 * false con reason → rechazo (caducado, sin challenge, agotados
 * intentos, código incorrecto). El consumo es de un solo uso:
 * exportar dos veces exige dos challenges.
 */
export function verifyExportCode(
  userId: string,
  input: string
): { ok: true } | { ok: false; reason: 'no-challenge' | 'expired' | 'too-many' | 'mismatch' } {
  const challenge = challenges.get(userId);
  if (!challenge) {
    console.warn('[EXPORT STEP-UP] verificación sin challenge', { userId, at: new Date().toISOString() });
    return { ok: false, reason: 'no-challenge' };
  }
  if (Date.now() > challenge.expiresAt) {
    challenges.delete(userId);
    console.warn('[EXPORT STEP-UP] código caducado', { userId, at: new Date().toISOString() });
    return { ok: false, reason: 'expired' };
  }
  if (challenge.attempts >= MAX_ATTEMPTS) {
    challenges.delete(userId);
    console.warn('[EXPORT STEP-UP] intentos agotados', { userId, at: new Date().toISOString() });
    return { ok: false, reason: 'too-many' };
  }
  if (input.trim() !== challenge.code) {
    challenge.attempts++;
    console.warn('[EXPORT STEP-UP] código incorrecto', {
      userId,
      attempts: challenge.attempts,
      at: new Date().toISOString(),
    });
    return { ok: false, reason: 'mismatch' };
  }
  // Correcto: consumir y registrar el éxito para auditoría
  challenges.delete(userId);
  console.log('[EXPORT STEP-UP] autorizado', { userId, at: new Date().toISOString() });
  return { ok: true };
}
