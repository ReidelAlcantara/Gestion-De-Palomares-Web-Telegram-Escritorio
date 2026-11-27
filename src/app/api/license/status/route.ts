import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { FREE_TIER_LIMITS, getFreeTierUsage } from '@/lib/freemium';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers (soporta Telegram initData y JWT Desktop)
    const userId = await extractUserId(request);

    // SEGURIDAD: No permitir acceso sin autenticación válida.
    // Anteriormente existía un fallback a findFirst({}) que exponía datos
    // del primer usuario registrado a cualquiera sin auth. Eliminado.
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    const user = await db.user.findUnique({
      where: { id: userId },
      include: {
        licenses: {
          where: {
            isActive: true,
            expiresAt: {
              gt: new Date(), // No ha expirado
            },
          },
          orderBy: {
            expiresAt: 'desc',
          },
        },
        LicenseRequest: {
          where: {
            status: 'PENDING',
          },
          orderBy: {
            createdAt: 'desc',
          },
        },
      },
    });

    if (!user) {
      return NextResponse.json(
        { error: 'Usuario no encontrado' },
        { status: 404 }
      );
    }

    const activeLicense = user.licenses[0];
    const pendingRequest = user.LicenseRequest[0];

    // ============================================
    // v4.7.0 — Modelo freemium REAL (sin trial):
    //   plan 'pro'  = licencia activa no vencida → sin límites
    //   plan 'free' = gratuito para siempre → límites por entidad
    // isPremium se mantiene por compatibilidad (= plan pro).
    // ============================================
    const plan: 'pro' | 'free' = activeLicense ? 'pro' : 'free';
    const isPremium = plan === 'pro';

    // Uso actual contra los límites del plan Free (informativo en la UI:
    // barras de progreso de la pantalla de licencia). Para Pro se
    // devuelve igualmente (las barras simplemente no limitan).
    const [usage] = await Promise.all([getFreeTierUsage(userId)]);

    return NextResponse.json({
      isPremium,
      plan,
      limits: FREE_TIER_LIMITS,
      usage,
      license: activeLicense || null,
      pendingRequest: pendingRequest || null,
      telegramId: user.telegramId,
    });
  } catch (error) {
    console.error('Error al obtener estado de licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
