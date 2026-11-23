import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';
import { checkLicenseValidateRateLimit } from '@/lib/rate-limit';

export async function POST(request: NextRequest) {
  try {
    // Extraer userId de los headers (soporta Telegram initData y JWT Desktop)
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado. Debes iniciar sesión.' },
        { status: 401 }
      );
    }

    // ============================================
    // SEGURIDAD: rate limiting anti fuerza bruta
    // Las claves tienen 16 caracteres, pero sin límite
    // se podía intentar combinaciones sin control.
    // Máximo 10 intentos por 15 minutos por usuario.
    // ============================================
    const rateLimit = await checkLicenseValidateRateLimit(userId);
    if (!rateLimit.allowed) {
      return NextResponse.json(
        {
          error: `Demasiados intentos de activación. Espera ${rateLimit.retryAfter} segundos.`,
          retryAfter: rateLimit.retryAfter,
        },
        {
          status: 429,
          headers: { 'Retry-After': String(rateLimit.retryAfter || 60) },
        }
      );
    }

    const body = await request.json();
    const { licenseKey } = body;

    if (!licenseKey) {
      return NextResponse.json(
        { error: 'Clave de licencia es requerida' },
        { status: 400 }
      );
    }

    // Generar huella digital del dispositivo (User-Agent + platform)
    const userAgent = request.headers.get('user-agent') || 'unknown';
    const platform = request.headers.get('sec-ch-ua-platform') || 'unknown';
    const deviceFingerprint = Buffer.from(`${userAgent}-${platform}`).toString('base64');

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

    // Verificar si la licencia ya está vinculada a un dispositivo diferente
    if (license.deviceFingerprint && license.deviceFingerprint !== deviceFingerprint) {
      return NextResponse.json(
        { error: 'Esta licencia ya está vinculada a otro dispositivo.' },
        { status: 400 }
      );
    }

    // v4.3.1 (hallazgo #1 — renovación gratuita perpetua): ANTES cada
    // re-validación de la MISMA clave por el MISMO usuario recalculaba
    // expiresAt = ahora + 1 año. Ahora: si ya está activada por este
    // usuario, se devuelve el estado VIGENTE sin tocar expiresAt. La
    // expiración solo se fija en la PRIMERA activación, atómica vía
    // updateMany con gate userId: null (una carrera no puede activar
    // dos veces ni resetear la fecha mutuamente).
    if (license.userId === userId && license.activatedAt) {
      const current = license.deviceFingerprint
        ? license
        : await db.license.update({ where: { id: license.id }, data: { deviceFingerprint } });
      invalidateLicenseGuardCache(userId);
      return NextResponse.json({
        success: true,
        message: 'Esta clave ya está activada en tu cuenta.',
        license: current,
        alreadyActivated: true,
      });
    }

    const now = new Date();
    const base = license.expiresAt && license.expiresAt > now ? license.expiresAt : now;
    const expiresAt = new Date(base.getTime());
    expiresAt.setFullYear(expiresAt.getFullYear() + 1);

    const claim = await db.license.updateMany({
      where: { id: license.id, userId: null },
      data: {
        userId,
        activatedAt: now,
        expiresAt,
        isActive: true,
        deviceFingerprint,
      },
    });
    if (claim.count === 0) {
      const fresh = await db.license.findUnique({ where: { id: license.id } });
      invalidateLicenseGuardCache(userId);
      return NextResponse.json({
        success: true,
        message: 'Esta clave ya está activada en tu cuenta.',
        license: fresh ?? license,
        alreadyActivated: true,
      });
    }

    const updatedLicense = await db.license.findUnique({ where: { id: license.id } });

    // P0-C3: licencia activa → invalidar la caché del guard de escrituras
    invalidateLicenseGuardCache(userId);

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
