// ============================================
// INSIGNIAS — CAPA DE DATOS DEL SERVIDOR (V5 Fase F, P6-7)
// ============================================
// Siembra idempotente del catálogo (upsert por código desde el
// catálogo puro versionado) + evaluación de hitos del usuario: cuenta
// las métricas REALES, desbloquea lo nuevo (UserBadge idempotente por
// unique) y materializa la Notification BADGE_EARNED — MISMO pipeline
// del bot (relatedId `badge:{code}` dedupe la notificación).
// ============================================
import { db } from '@/lib/db';
import {
  BADGE_CATALOG,
  computeEarnedBadges,
  badgeByCode,
  type BadgeMetrics,
} from '@/lib/badges';

/** Resultado de la evaluación (para el mensaje del endpoint). */
export interface BadgeEvaluationResult {
  metrics: BadgeMetrics;
  newBadges: string[];
  totalEarned: number;
}

/**
 * Siembra/actualiza el catálogo de insignias (idempotente por código
 * — upsert): el contrato versionado viaja en src/lib/badges.ts
 * (BADGES_VERSION) y la tabla se alinea en cada evaluación. Un cambio
 * de hitos/categorías se refleja aquí sin migración extra (mismo
 * espíritu del vademécum versionado de la Fase C).
 */
export async function ensureBadgeCatalog(): Promise<void> {
  for (const badge of BADGE_CATALOG) {
    await db.badge.upsert({
      where: { code: badge.code },
      create: {
        code: badge.code,
        category: badge.category,
        tier: badge.tier,
        nameEs: badge.nameEs,
        nameEn: badge.nameEn,
        descEs: badge.descEs,
        descEn: badge.descEn,
        threshold: badge.threshold,
      },
      update: {
        // Los textos/umbral del catálogo vigente ganan (la fila es un
        // espejo del contrato versionado; los UserBadge no se tocan).
        category: badge.category,
        tier: badge.tier,
        nameEs: badge.nameEs,
        nameEn: badge.nameEn,
        descEs: badge.descEs,
        descEn: badge.descEn,
        threshold: badge.threshold,
      },
    });
  }
}

/** Cuenta las métricas de uso real del usuario (los hitos del plan §6.6). */
export async function collectBadgeMetrics(userId: string): Promise<BadgeMetrics> {
  const [pigeons, captures, breedings, treatments, pointsRow] = await Promise.all([
    db.pigeon.count({ where: { userId, deletedAt: null } }),
    db.capture.count({ where: { userId, deletedAt: null } }),
    db.breeding.count({ where: { userId, deletedAt: null } }),
    db.treatment.count({ where: { userId, deletedAt: null } }),
    db.userPoints.findUnique({
      where: { userId },
      select: { totalPoints: true },
    }),
  ]);
  return {
    pigeons,
    captures,
    breedings,
    treatments,
    points: pointsRow?.totalPoints ?? 0,
  };
}

/**
 * Evalúa los hitos del usuario (P6-7: «insignia otorgada al alcanzar
 * el hito programado» — criterio de aceptación de la fase):
 *   1. Siembra el catálogo (idempotente).
 *   2. Computa las insignias ganadas (motor puro).
 *   3. Inserta SOLO las no existentes (unique userId+badgeId).
 *   4. Materializa una Notification BADGE_EARNED por cada nueva
 *      (dedupe por relatedId `badge:{code}:{userId}` — replays no
 *      duplican; el bot la entrega por el pipeline de 15 min).
 */
export async function evaluateUserBadges(
  userId: string
): Promise<BadgeEvaluationResult> {
  await ensureBadgeCatalog();

  const metrics = await collectBadgeMetrics(userId);
  const earnedCodes = computeEarnedBadges(metrics);

  const existing = await db.userBadge.findMany({
    where: { userId },
    select: { badge: { select: { code: true } } },
  });
  const existingCodes = new Set(existing.map((row) => row.badge.code));

  const newBadges: string[] = [];
  for (const code of earnedCodes) {
    if (existingCodes.has(code)) continue;
    const badge = await db.badge.findUnique({ where: { code } });
    if (!badge) continue; // Catálogo incompleto pese a la siembra — no rompe.
    const created = await db.userBadge.create({
      data: { userId, badgeId: badge.id },
      select: { id: true },
    }).catch(() => null); // Carrera con otra evaluación: unique gana.
    if (!created) continue;
    newBadges.push(code);

    const relatedId = `badge:${code}:${userId}`;
    const alreadyNotified = await db.notification.findFirst({
      where: { relatedId },
      select: { id: true },
    });
    if (!alreadyNotified) {
      await db.notification.create({
        data: {
          userId,
          type: 'BADGE_EARNED',
          title: `🏅 Insignia desbloqueada: ${badge.nameEs}`,
          body: `${badge.descEs}. Mírala en tu perfil público de la comunidad.`,
          actionUrl: null,
          relatedId,
          scheduledAt: new Date(),
          status: 'PENDING',
        },
      });
    }
  }

  return {
    metrics,
    newBadges,
    totalEarned: earnedCodes.length,
  };
}

/** Vitrina del usuario: insignias ganadas con textos (ES/EN) del catálogo. */
export async function listUserBadges(userId: string) {
  const rows = await db.userBadge.findMany({
    where: { userId },
    orderBy: { earnedAt: 'asc' },
    include: {
      badge: {
        select: {
          code: true,
          category: true,
          tier: true,
          nameEs: true,
          nameEn: true,
          descEs: true,
          descEn: true,
          threshold: true,
        },
      },
    },
  });
  return rows.map((row) => ({
    code: row.badge.code,
    category: row.badge.category,
    tier: row.badge.tier,
    nameEs: row.badge.nameEs,
    nameEn: row.badge.nameEn,
    descEs: row.badge.descEs,
    descEn: row.badge.descEn,
    threshold: row.badge.threshold,
    earnedAt: row.earnedAt.toISOString(),
    seen: row.seenAt !== null,
  }));
}

/** Marca las insignias como vistas (el aviso «¡nueva!» se consume). */
export async function markBadgesSeen(userId: string): Promise<void> {
  await db.userBadge.updateMany({
    where: { userId, seenAt: null },
    data: { seenAt: new Date() },
  });
}

/** ¿Existe una insignia con este código ganada por el usuario? (utilitario de diagnóstico) */
export async function hasBadge(userId: string, code: string): Promise<boolean> {
  const badge = badgeByCode(code);
  if (!badge) return false;
  const row = await db.userBadge.findFirst({
    where: { userId, badge: { code } },
    select: { id: true },
  });
  return row !== null;
}
