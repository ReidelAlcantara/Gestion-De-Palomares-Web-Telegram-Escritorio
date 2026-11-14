// ============================================
// API: AUTENTICACIÓN CON TELEGRAM - PalomaGest
// POST /api/auth/telegram
// 
// Recibe el initData de Telegram, lo valida, y crea/actualiza
// el usuario en la base de datos.
// 
// Body: { initData: string, username?: string, loftName?: string, location?: string }
// Response: { success: true, user: User }
// ============================================

import { NextRequest, NextResponse } from 'next/server';
import { validate } from '@telegram-apps/init-data-node';
import { db } from '@/lib/db';
import { checkRateLimit, getClientIP } from '@/lib/rate-limit';

// ============================================
// Token del bot de Telegram (desde variables de entorno)
// ============================================
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

// ============================================
// Función para validar initData de Telegram
// ============================================
// v4.2.0 (auditoría M4): se usa la MISMA validación oficial que
// extractUserId (lib @telegram-apps/init-data-node, con chequeo de
// frescura auth_date ≤ 24 h). Antes: HMAC manual SIN expiración (un
// initData firmado capturado hacía meses autenticaba para siempre —
// ventana de replay indefinida) y comparación de hash con !== (no
// timing-safe).
//
// 2026-11-14 (auditoría): devuelve el MOTIVO del rechazo para el log
// del servidor (sin PII). Lección de la rotación del token del bot
// (13→14 nov): un 401 masivo con "validación retornó null" era
// indistinguible entre (a) token del bot desalineado con el desplegado
// tras regenerar en @BotFather, (b) initData caducado (>24 h de la
// mini-app abierta en caché) o (c) firma inválida. Con el motivo en el
// log, la causa raíz salta al primer intento.
// ============================================
interface TelegramInitUser {
  id?: number;
  username?: string;
  firstName?: string;
}

type TelegramValidationResult =
  | { ok: true; user: TelegramInitUser }
  | { ok: false; reason: 'invalid-signature' | 'expired' | 'no-user' };

function validateTelegramInitData(initData: string, botToken: string): TelegramValidationResult {
  try {
    const data = validate(initData, botToken, { expiresIn: 86400 }) as unknown as {
      user?: TelegramInitUser;
    };
    if (!data?.user || typeof data.user.id !== 'number') return { ok: false, reason: 'no-user' };
    return { ok: true, user: data.user };
  } catch (error) {
    // Firma inválida, expirada o malformada — distinguir el caso para el
    // diagnóstico (el mensaje de la lib es estable: "init data expired"
    // vs firma/hash). Nunca se expone al cliente.
    const message = error instanceof Error ? error.message : '';
    if (/expir/i.test(message) || /auth_date/i.test(message)) {
      return { ok: false, reason: 'expired' };
    }
    return { ok: false, reason: 'invalid-signature' };
  }
}

// ============================================
// POST - Validar initData y crear/actualizar usuario
// ============================================
export async function POST(request: NextRequest) {
  try {
    // v4.2.0: rate limit por IP (el resto de rutas de auth lo tienen)
    const clientIP = getClientIP(request);
    const rateLimit = checkRateLimit(`tg-auth:${clientIP}`, 30, 15 * 60 * 1000);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        { error: 'Demasiados intentos. Espera antes de reintentar.' },
        { status: 429, headers: { 'Retry-After': String(rateLimit.retryAfter || 60) } }
      );
    }

    const body = await request.json();
    const { initData, username, loftName, location } = body;

    if (!initData) {
      return NextResponse.json(
        { error: 'Faltan datos de autenticación (initData)' },
        { status: 400 }
      );
    }

    // ============================================
    // Validar el initData con el token del bot
    // ============================================
    const validated = validateTelegramInitData(initData, BOT_TOKEN);

    if (!validated.ok) {
      // Log del motivo (sin PII) — diagnóstico de rotaciones de token,
      // initData caducado de mini-app en caché o firma inválida
      console.error(`[AUTH] initData de Telegram rechazado (${validated.reason}) — ` +
        (validated.reason === 'expired'
          ? 'mini-app abierta >24 h: cerrar y reabrir'
          : validated.reason === 'no-user'
            ? 'initData sin usuario (contexto sin usuario)'
            : 'firma inválida: ¿TELEGRAM_BOT_TOKEN desalineado con el bot?'));
      return NextResponse.json(
        {
          error:
            'Tu sesión de Telegram no es válida o expiró. Cierra y vuelve a abrir la mini-app ' +
            'desde el bot e inténtalo de nuevo.',
        },
        { status: 401 }
      );
    }

    if (!validated.user) {
      return NextResponse.json(
        { error: 'No se encontraron datos de usuario en initData' },
        { status: 401 }
      );
    }

    // Extraer datos del usuario de Telegram
    const telegramUser = validated.user;
    if (!telegramUser || !telegramUser.id) {
      return NextResponse.json(
        { error: 'No se encontraron datos de usuario válidos en initData' },
        { status: 400 }
      );
    }

    const telegramId = telegramUser.id.toString();
    const defaultUsername = username || 
      telegramUser.username || 
      telegramUser.firstName || 
      `Usuario_${telegramId.slice(-4)}`;

    // Crear o actualizar el usuario en la base de datos
    const user = await db.user.upsert({
      where: { telegramId },
      update: {
        // Actualizar solo si se proporcionan valores
        ...(username && { username: username.trim() }),
        ...(loftName && { loftName: loftName.trim() }),
        ...(location && { location: location.trim() }),
        // v4.0.0: NO sobrescribir loftPhoto ni en update ni en create —
        // el logo del palomar lo elige el usuario (paso 2 del onboarding
        // o Configuración → Perfil) y persiste entre sesiones.
      },
      create: {
        telegramId,
        username: defaultUsername.trim(),
        loftName: loftName ? loftName.trim() : null,
        location: location ? location.trim() : null,
        // v4.0.0: SIN foto automática de Telegram — el logo del palomar
        // lo elige el usuario en "Configurar Palomar" (paso 2 del
        // onboarding) o en Configuración → Perfil. Si no elige, se
        // muestran las iniciales del palomar.
        loftPhoto: null,
        // Valores por defecto
        isDarkMode: false,
        reducedMotion: false,
        tipsCompleted: false,
      },
    });

    // Log mínimo sin PII (id interno únicamente)

    return NextResponse.json({
      success: true,
      user: {
        id: user.id,
        telegramId: user.telegramId,
        username: user.username,
        loftName: user.loftName,
        location: user.location,
        loftPhoto: user.loftPhoto,
        tipsCompleted: user.tipsCompleted,
      },
    });

  } catch (error) {
    console.error('[AUTH] Error en autenticación Telegram:', error);
    console.error('[AUTH] Stack:', error instanceof Error ? error.stack : 'No stack');
    
    // No exponer detalles del error al cliente por seguridad
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
