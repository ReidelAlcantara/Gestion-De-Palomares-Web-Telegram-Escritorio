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
import { createHmac } from 'crypto';
import { db } from '@/lib/db';

// ============================================
// Token del bot de Telegram (desde variables de entorno)
// ============================================
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

// ============================================
// Función para validar initData de Telegram manualmente
// ============================================
function validateTelegramInitData(initData: string, botToken: string): any {
  try {
    // Parsear el initData (formato query string)
    const params = new URLSearchParams(initData);

    // Extraer el hash recibido
    const receivedHash = params.get('hash');
    if (!receivedHash) {
      console.error('[AUTH] No se encontró hash en initData');
      return null;
    }

    // Eliminar el hash de los parámetros para validar
    params.delete('hash');

    // Ordenar los parámetros alfabéticamente
    const sortedParams = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));

    // Concatenar los parámetros en el formato key=value
    const dataCheckString = sortedParams.map(([key, value]) => `${key}=${value}`).join('\n');

    // Calcular el HMAC-SHA256 usando el bot token
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    // Comparar hashes
    if (computedHash !== receivedHash) {
      console.error('[AUTH] Hash inválido');
      return null;
    }

    // Parsear los datos del usuario
    const userStr = params.get('user');
    if (!userStr) {
      console.error('[AUTH] No se encontró user en initData');
      return null;
    }

    const user = JSON.parse(userStr);
    return { user };
  } catch (error) {
    console.error('[AUTH] Error validando initData:', error);
    return null;
  }
}

// ============================================
// POST - Validar initData y crear/actualizar usuario
// ============================================
export async function POST(request: NextRequest) {
  try {
    console.log('[AUTH] Iniciando autenticación...');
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
    console.log('[AUTH] Validando initData con token del bot...');
    const validatedData = validateTelegramInitData(initData, BOT_TOKEN);
    console.log('[AUTH] Resultado de validación:', { validatedData, type: typeof validatedData });

    if (!validatedData) {
      console.error('[AUTH] Error: validatedData es null/undefined después de validación');
      return NextResponse.json(
        { error: 'Datos de autenticación inválidos - validación retornó null' },
        { status: 401 }
      );
    }

    if (!validatedData.user) {
      console.error('[AUTH] Error: No se encontró usuario en validatedData. Estructura:', JSON.stringify(validatedData));
      return NextResponse.json(
        { error: 'No se encontraron datos de usuario en initData' },
        { status: 401 }
      );
    }

    // Extraer datos del usuario de Telegram
    const telegramUser = validatedData.user;
    console.log('[AUTH] Usuario extraído:', telegramUser ? `ID: ${telegramUser.id}` : 'NO');
    
    if (!telegramUser || !telegramUser.id) {
      console.error('[AUTH] Error: No se encontraron datos de usuario válidos en validatedData');
      console.error('[AUTH] validatedData:', validatedData);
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

    console.log('[AUTH] Creando/actualizando usuario en base de datos...', { telegramId, username: defaultUsername });
    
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

    console.log('[AUTH] Usuario creado/actualizado:', { id: user.id, telegramId: user.telegramId });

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
