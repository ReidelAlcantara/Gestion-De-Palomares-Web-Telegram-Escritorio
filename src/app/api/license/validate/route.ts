import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { userId, licenseKey } = body;

    if (!userId || !licenseKey) {
      return NextResponse.json(
        { error: 'ID de usuario y clave de licencia son requeridos' },
        { status: 400 }
      );
    }

    // Buscar la clave en la base de datos
    const license = await db.license.findUnique({
      where: { licenseKey },
    });

    if (!license) {
      return NextResponse.json(
        { error: 'Clave de licencia no válida o inexistente.' },
        { status: 404 }
      );
    }

    if (license.userId && license.userId !== userId) {
      return NextResponse.json(
        { error: 'Esta clave ya ha sido utilizada por otro usuario.' },
        { status: 400 }
      );
    }

    if (!license.isActive) {
      return NextResponse.json(
        { error: 'Esta clave de licencia está desactivada.' },
        { status: 400 }
      );
    }

    // Activar la licencia por 1 año
    const activatedAt = new Date();
    const expiresAt = new Date();
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);

    const updatedLicense = await db.license.update({
      where: { id: license.id },
      data: {
        userId,
        activatedAt,
        expiresAt,
        isActive: true,
      },
    });

    return NextResponse.json({
      success: true,
      message: '¡Licencia activada con éxito por 1 año!',
      license: updatedLicense,
    });
  } catch (error) {
    console.error('Error al validar licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al validar la licencia' },
      { status: 500 }
    );
  }
}
