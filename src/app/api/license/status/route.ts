import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  try {
    // En esta etapa, el sistema identifica al usuario por su telegramId 
    // que viene en los headers o simplemente buscamos el primer usuario 
    // mientras se termina de pulir el middleware de auth
    const user = await db.user.findFirst({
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
