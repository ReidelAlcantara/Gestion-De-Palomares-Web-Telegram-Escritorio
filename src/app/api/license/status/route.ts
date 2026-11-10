import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { computeTrialInfo } from '@/lib/license-guard';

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
    // Lógica del Periodo de Prueba (30 Días)
    // P0-C3: el cálculo vive en src/lib/license-guard.ts
    // (fuente única — el guard de escrituras usa EL MISMO cálculo,
    // así cliente y servidor jamás divergen)
    // ============================================
    const { trialExpiresAt, isTrialActive } = computeTrialInfo(user.createdAt);
    const now = new Date();

    // Calcular días restantes de prueba (redondeado hacia arriba)
    const diffTime = trialExpiresAt.getTime() - now.getTime();
    const trialDaysLeft = Math.max(0, Math.ceil(diffTime / (1000 * 60 * 60 * 24)));

    // El usuario es premium si tiene licencia activa O está en prueba
    const isPremium = !!activeLicense || isTrialActive;

    return NextResponse.json({
      isPremium,
      license: activeLicense || null,
      pendingRequest: pendingRequest || null,
      telegramId: user.telegramId,
      trialInfo: {
        isTrialActive,
        trialExpiresAt: trialExpiresAt.toISOString(),
        trialDaysLeft,
        isTrialExpired: !isTrialActive && !activeLicense
      }
    });
  } catch (error) {
    console.error('Error al obtener estado de licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor' },
      { status: 500 }
    );
  }
}
