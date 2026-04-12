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

// ============================================
// Token del bot de Telegram (desde variables de entorno)
// ============================================
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';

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
    let validatedData;
    try {
      validatedData = validate(initData, BOT_TOKEN, {
        expiresIn: 86400, // 24 horas de validez
      });
      console.log('[AUTH] initData validado correctamente');
      console.log('[AUTH] Estructura de validatedData:', JSON.stringify(validatedData, null, 2));
    } catch (validationError) {
      console.error('[AUTH] Error validando initData:', validationError);
      return NextResponse.json(
        { error: 'Datos de autenticación inválidos o expirados' },
        { status: 401 }
      );
    }

    // Extraer datos del usuario de Telegram
    // La estructura puede variar, intentar diferentes propiedades
    const telegramUser = validatedData.user || validatedData;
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
