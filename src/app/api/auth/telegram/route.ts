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
    const body = await request.json();
    const { initData, username, loftName, location } = body;

    if (!initData) {
      return NextResponse.json(
        { error: 'Faltan datos de autenticación (initData)' },
        { status: 400 }
      );
    }

    // ============================================
    // MODO DE PRUEBA: Detectar mock init data
    // ============================================
    const isMockMode = initData === 'mock_init_data_for_testing';
    
    let telegramUser;
    let telegramId: string;

    if (isMockMode) {
      // Modo de prueba: crear usuario simulado
      console.log('Modo de prueba detectado - creando usuario de test');
      telegramId = `test_${Date.now()}`;
      telegramUser = {
        id: parseInt(telegramId.replace('test_', '')),
        firstName: username || 'Usuario',
        lastName: 'Prueba',
        username: username || 'testuser',
        photoUrl: null,
      };
    } else {
      // Modo normal: Validar el initData con el token del bot
      let validatedData;
      try {
        validatedData = validate(initData, BOT_TOKEN, {
          expiresIn: 86400, // 24 horas de validez
        });
      } catch (validationError) {
        console.error('Error validando initData:', validationError);
        return NextResponse.json(
          { error: 'Datos de autenticación inválidos o expirados' },
          { status: 401 }
        );
      }

      // Extraer datos del usuario de Telegram
      telegramUser = validatedData.user;
      if (!telegramUser) {
        return NextResponse.json(
          { error: 'No se encontraron datos de usuario en initData' },
          { status: 400 }
        );
      }

      telegramId = telegramUser.id.toString();
    }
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
    console.error('Error en autenticación Telegram:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
