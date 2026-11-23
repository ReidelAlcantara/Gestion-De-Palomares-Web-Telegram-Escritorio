// ============================================
// API: /api/license/redeem-points - Canje de puntos por licencia
// ============================================
// POST - Canjea POINTS_FOR_LICENSE (500) puntos por 1 año de licencia Pro.
//
// v4.3.3 (P2-08 del informe de auditoría 2026-11-23): el mensaje "¡Ya
// puedes canjear 1 año de licencia gratis!" existía en la UI desde v3.5.0
// y el FAQ de la landing promete "500 puntos = 1 año de licencia gratis",
// pero el endpoint NO existía — los puntos solo se gestionaban vía admin.
//
// Atomicidad: el descuento de puntos es un UPDATE condicional en SQL
// (totalPoints - pointsRedeemed >= 500) DENTRO de la transacción — dos
// canjes concurrentes no pueden gastar el mismo saldo (el segundo
// affected-count es 0). La licencia se extiende/crea en la misma tx.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { randomInt } from 'crypto';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { invalidateLicenseGuardCache } from '@/lib/license-guard';
import { dbCheckRateLimit } from '@/lib/rate-limit';

const POINTS_FOR_LICENSE = 500; // paridad con /api/points
const PRO_LICENSE_DAYS = 365;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'No autorizado' }, { status: 401 });
    }

    // Canje sensible (economía de puntos → licencia): 3 intentos/hora
    const rl = await dbCheckRateLimit(`license-redeem:${userId}`, 3, 60 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { error: `Demasiados intentos. Prueba de nuevo en ${rl.retryAfter ?? 60} segundos.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfter ?? 60) } }
      );
    }

    const result = await db.$transaction(async (tx) => {
      // Gate atómico: reservar los puntos SOLO si hay saldo disponible.
      // availablePoints = totalPoints - pointsRedeemed (paridad con /api/points)
      const redeemed = await tx.$executeRaw`
        UPDATE user_points
        SET "pointsRedeemed" = "pointsRedeemed" + ${POINTS_FOR_LICENSE},
            "updatedAt" = now()
        WHERE "userId" = ${userId}
          AND ("totalPoints" - "pointsRedeemed") >= ${POINTS_FOR_LICENSE}
      `;
      if (redeemed === 0) {
        throw new Error('INSUFFICIENT_POINTS');
      }

      // Extender (o crear) la licencia — espejo del patrón de
      // activateQvaPayLicense: herencia de expiración si aún no vence
      const existing = await tx.license.findFirst({
        where: { userId },
        orderBy: { expiresAt: 'desc' },
      });
      let expiresAt: Date;
      if (existing) {
        const base = existing.expiresAt > new Date() ? existing.expiresAt : new Date();
        expiresAt = new Date(base);
        expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);
        await tx.license.update({
          where: { id: existing.id },
          data: {
            type: 'POINTS',
            isActive: true,
            activatedAt: new Date(),
            expiresAt,
            notes: 'points_redemption',
          },
        });
      } else {
        const randomKey = Array.from({ length: 16 }, () =>
          randomInt(0, 32).toString(32).padStart(1, '0')
        )
          .join('')
          .slice(0, 16)
          .replace(/(.{4})(?=.)/g, '$1-')
          .toUpperCase();
        expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + PRO_LICENSE_DAYS);
        await tx.license.create({
          data: {
            userId,
            licenseKey: randomKey,
            type: 'POINTS',
            isActive: true,
            activatedAt: new Date(),
            expiresAt,
            notes: 'points_redemption',
          },
        });
      }

      // Historial de la economía de puntos (amount NEGATIVO = canje)
      await tx.pointTransaction.create({
        data: {
          userId,
          amount: -POINTS_FOR_LICENSE,
          reason: 'license_redeem',
          description: `Canje de ${POINTS_FOR_LICENSE} pts por 1 año de licencia Pro`,
        },
      });

      const points = await tx.userPoints.findUnique({ where: { userId } });
      const available = points ? points.totalPoints - points.pointsRedeemed : 0;
      return { expiresAt, availablePoints: available };
    });

    // El usuario ya es Pro: fuera de la caché del guard de escrituras
    invalidateLicenseGuardCache(userId);

    return NextResponse.json({
      success: true,
      message: '¡Licencia Pro activada por 1 año! 🎉',
      expiresAt: result.expiresAt.toISOString(),
      availablePoints: result.availablePoints,
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'INSUFFICIENT_POINTS') {
      return NextResponse.json(
        { error: 'No tienes puntos suficientes para el canje (necesitas 500).' },
        { status: 400 }
      );
    }
    console.error('Error canjeando puntos por licencia:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al canjear los puntos' },
      { status: 500 }
    );
  }
}
