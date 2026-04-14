import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers (soporta Telegram initData y JWT Desktop)
    const userId = await extractUserId(request);

    // Si no hay userId en los headers, buscamos el primero (fallback para compatibilidad o primer inicio)
    const user = await db.user.findFirst({
      where: userId ? { id: userId } : {},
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

    return NextResponse.json({
      isPremium: !!activeLicense,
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
