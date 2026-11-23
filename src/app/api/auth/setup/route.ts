// ============================================
// API: /api/auth/setup - Configuración Inicial del Usuario
// ============================================
// POST - Crea o actualiza el registro del usuario del palomar.
//
// SEGURIDAD: antes este endpoint hacía upsert confiando en el
// telegramId del BODY (cualquiera podía sobrescribir el perfil
// de otro usuario con solo conocer su telegramId). Ahora:
//   1. Exige autenticación válida (JWT o initData de Telegram)
//   2. Usa SIEMPRE el telegramId del usuario autenticado,
//      ignorando el del body
//
// Campos:
//   - username (requerido): Nombre real del usuario
//   - loftName (opcional): Nombre del palomar
//   - location (opcional): Ubicación del palomar
//   - loftPhoto (opcional): URL de la foto del palomar
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { checkAuthSetupRateLimit, getClientIP } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    // ============================================
    // Rate limiting: máximo 5 setups por hora por IP
    // Evita abuso del endpoint de configuración inicial
    // ============================================
    const clientIP = getClientIP(request);
    const rateLimit = await checkAuthSetupRateLimit(clientIP);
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

    // ============================================
    // SEGURIDAD: exigir autenticación y usar el
    // usuario autenticado (no el telegramId del body)
    // ============================================
    const authUserId = await extractUserId(request);
    if (!authUserId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión para configurar tu perfil.' },
        { status: 401 }
      );
    }

    const authenticatedUser = await db.user.findUnique({
      where: { id: authUserId },
    });

    if (!authenticatedUser) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    const body = await request.json();

    // Validar campos requeridos
    const { username } = body;

    if (!username || !username.trim()) {
      return NextResponse.json(
        { error: 'El nombre de usuario es obligatorio' },
        { status: 400 }
      );
    }

    // El telegramId SIEMPRE es el del usuario autenticado
    // (el del body se ignora por seguridad)
    //
    // v4.3.1 (hallazgo del informe): antes `|| existing` trataba la
    // cadena VACÍA como "ausente" — un usuario no podía BORRAR su
    // loftName/location/loftPhoto desde el form (la cadena vacía
    // se descartaba y el valor viejo volvía a guardarse). Ahora el
    // merge distingue null (no tocar) de '' (limpiar): solo se
    // conserva el valor previo cuando el campo NO viene en el body.
    const user = await db.user.update({
      where: { id: authenticatedUser.id },
      data: {
        username: username.trim(),
        loftName:
          body.loftName === undefined
            ? authenticatedUser.loftName
            : body.loftName?.trim() || null,
        location:
          body.location === undefined
            ? authenticatedUser.location
            : body.location?.trim() || null,
        loftPhoto:
          body.loftPhoto === undefined
            ? authenticatedUser.loftPhoto
            : body.loftPhoto || null,
        tipsCompleted: true,
      },
    });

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
