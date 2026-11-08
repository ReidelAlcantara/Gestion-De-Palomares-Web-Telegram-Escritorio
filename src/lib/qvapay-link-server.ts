// ============================================
// QVAPAY LINK (server) - Vinculación web/APK por código (F5)
// ============================================
// Patrón tipo WhatsApp Web / Netflix (plan §5.2-C): el navegador o la
// APK —que NO pueden verificar una identidad QvaPay por sí solos—
// muestran un código de 6 caracteres. El usuario lo introduce en la
// mini-app (donde su identidad QvaPay YA está verificada por init_data
// firmado) y esa sesión confirmada canjea el código de forma atómica.
// El polling del navegador recibe entonces un JWT de 30 días idéntico
// al de Google/Telegram (mismas 67 rutas API, revocable con tv).
//
// SEGURIDAD:
// - Código: 6 chars de un alfabeto SIN ambiguos (sin I/O/0/1) →
//   31^6 ≈ 887 millones de combinaciones, generado con crypto.randomInt.
// - Vida: 10 minutos. Canje atómico con UPDATE ... WHERE consumedAt IS
//   NULL (una sola request gana; la perdedora ve count 0 → rechazo
//   genérico, sin revelar si el código existió).
// - Fuerza bruta: cubierta por rate limits específicos (confirm 10/10
//   min por usuario autenticado, start 5/10 min por IP) además del
//   global 300/60 s del proxy.
// - La identidad confirmante es una sesión JWT legítima: nunca se
//   piden credenciales QvaPay fuera del contenedor oficial.
// ============================================
import { randomInt } from 'crypto';
import { db } from '@/lib/db';

// Alfabeto sin caracteres ambiguos: A-Z sin I ni O, dígitos 2-9
// (0 y 1 fuera — se confunden con O y I en muchas fuentes).
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const LINK_CODE_LENGTH = 6;
export const LINK_CODE_TTL_MS = 10 * 60 * 1000; // 10 minutos
// Vida total de una fila no usada: TTL + 1 h de gracia para que el
// polling pueda informar 'expired' (y no 'invalid') un rato más.
const EXPIRED_GRACE_MS = 60 * 60 * 1000;

// Forma válida: 6 chars del MISMO alfabeto sin ambiguos (sin I/O/0/1),
// derivado del alfabeto (fuente única de verdad). Así una errata con
// caracteres ambiguos se reporta como "formato inválido" y no como
// "código no encontrado" (más útil para el usuario).
const CODE_SHAPE = new RegExp(`^[${CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`);

/** Genera un código aleatorio de 6 chars (crypto-random, sin ambiguos). */
export function generateLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i++) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  }
  return code;
}

/**
 * Normaliza la entrada del usuario: trim, mayúsculas, sin espacios ni
 * guiones ("ab-3d 7k" → "AB3D7K"). Devuelve null si no tiene la forma
 * válida (6 chars A-Z2-9 tras normalizar).
 */
export function normalizeLinkCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input.trim().toUpperCase().replace(/[\s-]/g, '');
  return CODE_SHAPE.test(normalized) ? normalized : null;
}

/** ¿La fila sigue viva para efectos del polling? (no entregada aún) */
export function isLinkCodeLive(expiresAt: Date): boolean {
  return expiresAt.getTime() > Date.now();
}

/**
 * Crea un código nuevo de vinculación.
 * - Limpieza oportunista: borra filas caducadas hace >1 h (barato con
 *   el índice @@index([expiresAt]); evita que la tabla crezca).
 * - Colisión (unique): reintenta con un código nuevo. Con 31^6 de
 *   espacio y TTL de 10 min es prácticamente imposible, pero el
 *   constraint decide la carrera si dos IPs generan el mismo código.
 */
export async function createLinkCode(): Promise<{ code: string; expiresAt: Date }> {
  // Limpieza: una llamada por start (rate-limited), no por poll
  await db.qvaPayLinkCode
    .deleteMany({
      where: { expiresAt: { lt: new Date(Date.now() - EXPIRED_GRACE_MS) } },
    })
    .catch(() => {
      /* la limpieza es best-effort: no bloquea la creación */
    });

  const expiresAt = new Date(Date.now() + LINK_CODE_TTL_MS);

  for (let attempt = 0; attempt < 3; attempt++) {
    const code = generateLinkCode();
    try {
      await db.qvaPayLinkCode.create({ data: { code, expiresAt } });
      return { code, expiresAt };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const isUniqueViolation =
        message.includes('Unique constraint') || message.includes('P2002');
      if (!isUniqueViolation || attempt === 2) throw error;
      // reintento con otro código
    }
  }
  /* inalcanzable: el loop retorna o lanza */
  throw new Error('No se pudo generar el código de vinculación');
}

/**
 * Canje ATÓMICO del código por el usuario autenticado de la mini-app.
 *
 * Un solo UPDATE condicionado (`WHERE code = ? AND consumedAt IS NULL
 * AND expiresAt > now`) decide el ganador entre confirmaciones
 * concurrentes: solo la primera obtiene count 1. Devuelve false si el
 * código no existe, ya fue consumido o expiró — el llamador responde
 * el MISMO mensaje genérico en los tres casos (anti-enumeración).
 */
export async function consumeLinkCode(code: string, userId: string): Promise<boolean> {
  const result = await db.qvaPayLinkCode.updateMany({
    where: {
      code,
      consumedAt: null,
      expiresAt: { gt: new Date() },
    },
    data: { consumedAt: new Date(), userId },
  });
  return result.count === 1;
}
