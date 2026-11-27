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
import { db } from '@/lib/db';
import { checkRateLimit, getClientIP } from '@/lib/rate-limit';
import {
  validateInitData,
  initdataRejectionHint,
  type InitDataRejectionReason,
} from '@/lib/telegram-initdata';

// ============================================
// Función para validar initData de Telegram
// ============================================
// v4.8.1: la validación vive en lib/telegram-initdata.ts (fuente
// única): ventana de 7 días (los webviews de Telegram quedan vivos
// en segundo plano y su initData envejece — con 24 h el login
// rebotaba para todas las cuentas de un dispositivo) y soporta
// TELEGRAM_BOT_TOKEN + TELEGRAM_BOT_TOKEN_ALT (mini-app movida de
// bot sin redesplegar). La respuesta de rechazo incluye ahora un
// `reason` sanitizado (sin PII ni secretos) para que el cliente
// muestre la guía correcta por causa.
// ============================================
function validateTelegramInitData(initData: string): ReturnType<typeof validateInitData> {
  return validateInitData(initData);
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
    // Validar el initData (fuente única: lib/telegram-initdata)
    // ============================================
    const validated = validateTelegramInitData(initData);

    if (!validated.ok) {
      // Log del motivo (sin PII) + hint de diagnóstico por causa
      console.error(`[AUTH] initData de Telegram rechazado (${validated.reason}) — ` +
        initdataRejectionHint(validated.reason));
      // reason sanitizado (enum sin PII): el cliente muestra la guía
      // correcta según la causa (expirada vs firma inválida)
      return NextResponse.json(
        {
          error:
            'Tu sesión de Telegram no es válida o expiró. Cierra y vuelve a abrir la mini-app ' +
            'desde el bot e inténtalo de nuevo.',
          reason: validated.reason satisfies InitDataRejectionReason,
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
