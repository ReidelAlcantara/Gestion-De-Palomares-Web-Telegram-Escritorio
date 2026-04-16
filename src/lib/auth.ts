// ============================================
// UTILIDADES DE AUTENTICACIÓN - PalomaGest
// Funciones compartidas para manejar JWT tokens
// de sesión desktop y validación de autenticación
// en API routes (soporta initData + JWT).
// ============================================

import { createHmac } from 'crypto';
import { validate } from '@telegram-apps/init-data-node';
import { db } from '@/lib/db';

// ============================================
// Secreto JWT (usar LICENSE_SECRET_SEED existente)
// ============================================
const JWT_SECRET = process.env.LICENSE_SECRET_SEED;
if (!JWT_SECRET) {
  throw new Error('LICENSE_SECRET_SEED environment variable is required for JWT signing');
}

// ============================================
// Crear token JWT simple (HMAC-SHA256)
// No usamos librería externa para mantener bundle ligero
// ============================================
export function createJWT(payload: Record<string, unknown>, expiresInDays = 30): string {
  const header = { alg: 'HS256', typ: 'JWT' };
  const now = Math.floor(Date.now() / 1000);
  const exp = now + (expiresInDays * 24 * 60 * 60);

  const fullPayload = { ...payload, iat: now, exp };

  const headerB64 = Buffer.from(JSON.stringify(header)).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');

  const signature = createHmac('sha256', JWT_SECRET)
    .update(`${headerB64}.${payloadB64}`)
    .digest('base64url');

  return `${headerB64}.${payloadB64}.${signature}`;
}

// ============================================
// Verificar y decodificar token JWT
// ============================================
export function verifyJWT(token: string): Record<string, unknown> | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, payloadB64, signature] = parts;

    // Verificar firma
    const expectedSignature = createHmac('sha256', JWT_SECRET)
      .update(`${headerB64}.${payloadB64}`)
      .digest('base64url');

    if (signature !== expectedSignature) return null;

    // Decodificar payload
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString());

    // Verificar expiración
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;

    return payload;
  } catch {
    return null;
  }
}

// ============================================
// Extraer userId de la request (soporta ambos métodos)
// 1. initData de Telegram (header X-Telegram-Init-Data)
// 2. JWT token (header Authorization: Bearer <token>)
// Retorna el userId de la base de datos o null
// ============================================
export async function extractUserId(request: Request): Promise<string | null> {
  try {
    // Método 1: JWT token (desktop/mobile)
    const authHeader = request.headers.get('Authorization');
    if (authHeader?.startsWith('Bearer ')) {
      const token = authHeader.slice(7);
      const payload = verifyJWT(token);
      if (payload?.userId) {
        return payload.userId as string;
      }
    }

    // Método 2: initData de Telegram
    const initDataHeader = request.headers.get('X-Telegram-Init-Data');
    if (initDataHeader) {
      try {
        const botToken = process.env.TELEGRAM_BOT_TOKEN;
        if (!botToken) {
          console.warn('[AUTH] TELEGRAM_BOT_TOKEN no configurado, no se puede validar la firma.');
          return null;
        }
        
        // Validar la firma criptográfica
        validate(initDataHeader, botToken, { expiresIn: 86400 }); // Validar init data (opcionalmente le puedes agregar expiresIn)
      } catch (validationError) {
        console.error('[AUTH] Firma de Telegram Init Data inválida:', validationError);
        return null;
      }

      const params = new URLSearchParams(initDataHeader);
      const userStr = params.get('user');
      if (userStr) {
        const userData = JSON.parse(userStr);
        if (userData?.id) {
          const user = await db.user.findUnique({
            where: { telegramId: userData.id.toString() },
            select: { id: true },
          });
          return user?.id || null;
        }
      }
    }

    // Método 3: userId en body (compatibilidad con endpoints existentes)
    // Se maneja en cada route handler individual

    return null;
  } catch (error) {
    console.error('[AUTH] Error extracting userId:', error);
    return null;
  }
}

// ============================================
// Generar código de verificación de 6 dígitos
// ============================================
export function generateVerificationCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}
