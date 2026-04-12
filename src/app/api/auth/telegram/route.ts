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
    console.log('[AUTH] Iniciando validación manual de initData...');
    console.log('[AUTH] initData length:', initData.length);
    console.log('[AUTH] Bot token configurado:', botToken ? 'SÍ' : 'NO');

    // Parsear el initData (formato query string)
    const params = new URLSearchParams(initData);
    const allParams = Array.from(params.entries());
    console.log('[AUTH] Parámetros encontrados en initData:', allParams.map(([k]) => k));

    // Extraer el hash recibido
    const receivedHash = params.get('hash');
    if (!receivedHash) {
      console.error('[AUTH] No se encontró hash en initData');
      return null;
    }
    console.log('[AUTH] Hash recibido:', receivedHash.slice(0, 16) + '...');

    // Eliminar el hash de los parámetros para validar
    params.delete('hash');

    // Ordenar los parámetros alfabéticamente
    const sortedParams = Array.from(params.entries()).sort(([a], [b]) => a.localeCompare(b));

    // Concatenar los parámetros en el formato key=value
    const dataCheckString = sortedParams.map(([key, value]) => `${key}=${value}`).join('\n');
    console.log('[AUTH] Data check string length:', dataCheckString.length);

    // Calcular el HMAC-SHA256 usando el bot token
    const secretKey = createHmac('sha256', 'WebAppData').update(botToken).digest();
    const computedHash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    // Comparar hashes
    if (computedHash !== receivedHash) {
      console.error('[AUTH] Hash inválido:', { computedHash: computedHash.slice(0, 16) + '...', receivedHash: receivedHash.slice(0, 16) + '...' });
      return null;
    }

    console.log('[AUTH] Hash validado correctamente');

    // Parsear los datos del usuario
    const userStr = params.get('user');
    console.log('[AUTH] Valor de params.get("user"):', userStr ? `Presente (length: ${userStr.length})` : 'NULL/undefined');

    if (!userStr) {
      console.error('[AUTH] No se encontró user en initData. Parámetros disponibles:', allParams.map(([k, v]) => `${k}=${v.slice(0, 50)}`));
      return null;
    }

    console.log('[AUTH] Intentando parsear JSON de user...');
    const user = JSON.parse(userStr);
    console.log('[AUTH] User parseado exitosamente:', { id: user?.id, username: user?.username });

    return { user };
  } catch (error) {
    console.error('[AUTH] Error validando initData manualmente:', error);
    console.error('[AUTH] Error detalle:', error instanceof Error ? error.message : String(error));
    return null;
  }
}

// ============================================
// POST - Validar initData y crear/actualizar usuario
// ============================================
export async function POST(request: NextRequest) {
  try {
    console.log('[AUTH] Iniciando autenticación...');
    console.log('[AUTH] Variables de entorno:', {
      BOT_TOKEN: BOT_TOKEN ? 'CONFIGURADO' : 'NO CONFIGURADO',
      DATABASE_URL: process.env.DATABASE_URL ? 'CONFIGURADO' : 'NO CONFIGURADO',
    });
    const body = await request.json();
    const { initData, username, loftName, location } = body;
    console.log('[AUTH] Datos recibidos:', { initData: !!initData, username, loftName, location });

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
        // Actualizar foto de perfil si está disponible
        ...(telegramUser.photoUrl && { loftPhoto: telegramUser.photoUrl }),
      },
      create: {
        telegramId,
        username: defaultUsername.trim(),
        loftName: loftName ? loftName.trim() : null,
        location: location ? location.trim() : null,
        loftPhoto: telegramUser.photoUrl || null,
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
    
    // Enviar detalles del error al cliente para depuración
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    const errorStack = error instanceof Error ? error.stack : 'No stack';
    const errorDetails = {
      message: errorMessage,
      type: error instanceof Error ? error.constructor.name : typeof error,
      env: {
        BOT_TOKEN: BOT_TOKEN ? 'CONFIGURADO' : 'NO CONFIGURADO',
        DATABASE_URL: process.env.DATABASE_URL ? 'CONFIGURADO' : 'NO CONFIGURADO',
      },
    };
    
    return NextResponse.json(
      { 
        error: 'Error interno del servidor', 
        details: errorMessage,
        debug: process.env.NODE_ENV === 'development' ? errorDetails : undefined,
      },
      { status: 500 }
    );
  }
}
