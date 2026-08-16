// ============================================
// API: /api/auth/setup - Configuración Inicial del Usuario
// ============================================
// POST - Crea o actualiza el registro del usuario del palomar.
//
// Esta es una app de un solo usuario. El primer usuario que
// se registra se convierte en el usuario principal.
// Si ya existe un usuario, se actualizan sus datos.
//
// Campos:
//   - username (requerido): Nombre real del usuario
//   - loftName (opcional): Nombre del palomar
//   - location (opcional): Ubicación del palomar
//   - loftPhoto (opcional): URL de la foto del palomar
//
// Después de la configuración, se marca al usuario como registrado.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { checkAuthSetupRateLimit, getClientIP } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    // ============================================
    // Rate limiting: máximo 5 setups por hora por IP
    // Evita abuso del endpoint de configuración inicial
    // ============================================
    const clientIP = getClientIP(request);
    const rateLimit = checkAuthSetupRateLimit(clientIP);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiadas solicitudes desde esta IP. Intenta nuevamente en ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: {
            'Retry-After': String(rateLimit.retryAfter || 60),
          },
        }
      );
    }

    const body = await request.json();

    // Validar campos requeridos
    const { username, telegramId: bodyTelegramId } = body;

    if (!username || !username.trim()) {
      return NextResponse.json(
        { error: 'El nombre de usuario es obligatorio' },
        { status: 400 }
      );
    }

    // SEGURIDAD: Buscar usuario por telegramId (del initData o del body)
    // No usar findFirst() que toma cualquier usuario
    const tid = bodyTelegramId || 'local-user';
    let user = await db.user.findUnique({
      where: { telegramId: tid },
    });

    if (user) {
      // Actualizar el usuario existente
      user = await db.user.update({
        where: { id: user.id },
        data: {
          username: username.trim(),
          loftName: body.loftName?.trim() || user.loftName,
          location: body.location?.trim() || user.location,
          loftPhoto: body.loftPhoto || user.loftPhoto,
          tipsCompleted: true,
        },
      });
    } else {
      // Crear nuevo usuario
      user = await db.user.create({
        data: {
          telegramId: tid,
          username: username.trim(),
          loftName: body.loftName?.trim() || null,
          location: body.location?.trim() || null,
          loftPhoto: body.loftPhoto || null,
          tipsCompleted: true,
        },
      });
    }

    return NextResponse.json({
      id: user.id,
      username: user.username,
      loftName: user.loftName,
      location: user.location,
      loftPhoto: user.loftPhoto,
      isRegistered: true,
    });
  } catch (error) {
    console.error('Error al configurar usuario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al configurar el usuario' },
      { status: 500 }
    );
  }
}
