// ============================================
// API: /api/rankings/award - Otorgar Puntos de Ranking
// ============================================
// POST - Otorga puntos a los top 3 del período seleccionado.
//        SOLO el admin puede ejecutar esto.
//
// Body: { period: 'month' | 'year' }
//   Puesto 1 = 200pts · puesto 2 = 120pts · puesto 3 = 80pts
//   (v4.25.0, N-08: PUESTOS COMPARTIDOS — los empatados comparten
//   puesto y premio; ver src/lib/ranking-ties.ts para la regla)
//
// Este endpoint se llama manualmente por el admin al final
// de cada mes o año para premiar a los ganadores.
//
// v4.25.0 (auditoría 4.24.0, N-07 — P1/P2): idempotencia REAL. ANTES
// la comprobación de "ya premiado" corría FUERA de la transacción y
// dos POST simultáneos podían otorgar puntos duplicados. AHORA el
// período se RECLAMA con una fila de periodKey único (tabla
// ranking_award_claims) DENTRO de la misma transacción que acredita
// los puntos: el segundo POST concurrente choca con el UNIQUE,
// revierte completo y responde 409.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId, isAdminUser } from '@/lib/auth';
import { assignRanks, awardPointsForRank, type CapturesGroup } from '@/lib/ranking-ties';

// v4.25.0 (N-07): PrismaClientKnownRequestError para detectar el
// P2002 (unique constraint) del reclamo del período.
import { Prisma } from '@/generated/prisma/client';

/** Tope de grupos por período (distintos usuarios con capturas): margen amplio, el podio con empates vive al inicio. */
const MAX_GROUPS = 500;

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const admin = await isAdminUser(userId);
    if (!admin) {
      return NextResponse.json({ error: 'Forbidden. Solo el administrador.' }, { status: 403 });
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    // (después del chequeo de admin: la administración no depende de
    // la licencia del propio dueño)

    const body = await request.json();
    const { period } = body;

    if (!['month', 'year'].includes(period)) {
      return NextResponse.json({ error: 'Period debe ser "month" o "year"' }, { status: 400 });
    }

    // Calcular período: el mes o año anterior completo
    const now = new Date();
    let startDate: Date;
    let endDate: Date;
    let periodLabel: string;

    if (period === 'month') {
      // Mes anterior
      startDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      endDate = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      const monthName = startDate.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' });
      periodLabel = `Ranking mensual ${monthName}`;
    } else {
      // Año anterior
      startDate = new Date(now.getFullYear() - 1, 0, 1);
      endDate = new Date(now.getFullYear() - 1, 11, 31, 23, 59, 59);
      periodLabel = `Ranking anual ${now.getFullYear() - 1}`;
    }

    // v4.2.0 (auditoría A5/B8) + v4.3.1 (hallazgo #7): la clave de
    // período identifica el período CONCRETO (año-mes o año) — igual
    // que la reason que se escribe abajo.
    const periodId =
      period === 'month'
        ? `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}`
        : `${now.getFullYear() - 1}`;
    const periodKey = `ranking_${period}_${periodId}`;

    // v4.25.0 (N-07): guard LEGACY — períodos premiados antes de esta
    // versión no dejaron fila en ranking_award_claims; la marca vieja
    // (pointTransaction por reason) sigue revisándose para no
    // re-premiar la historia. La protección contra concurrencia es el
    // RECLAMO de la transacción (abajo), no esta consulta.
    const alreadyAwarded = await db.pointTransaction.findFirst({
      where: { reason: { startsWith: periodKey } },
      select: { id: true },
    });
    if (alreadyAwarded) {
      return NextResponse.json(
        { success: false, error: `El período ${period} ya fue premiado anteriormente` },
        { status: 409 }
      );
    }

    // Otorgar puntos en transacción (N-07: el RECLAMO del período vive
    // DENTRO — P2002 en el UNIQUE revierte todo)
    let alreadyClaimed = false;
    const awarded = await db.$transaction(async (tx) => {
      // 1. RECLAMAR el período (idempotencia real): la fila con
      // periodKey único se inserta ANTES de acreditar nada. Un POST
      // concurrente del mismo período espera esta transacción y su
      // insert choca con el UNIQUE → rollback completo + 409.
      try {
        await tx.rankingAwardClaim.create({
          data: {
            periodKey,
            awardedBy: userId,
            // Se completa al final de la tx (summary de auditoría)
          },
        });
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
          alreadyClaimed = true;
          return [] as Array<{ rank: number; userId: string; captures: number; points: number }>;
        }
        throw err;
      }

      // 2. Agrupar capturas del período (sin tumbas del sync) CON la
      // primera captura de cada participante (desempate determinista).
      const groups: CapturesGroup[] = (
        await tx.capture.groupBy({
          by: ['userId'],
          where: {
            captureDate: { gte: startDate, lte: endDate },
            deletedAt: null,
          },
          _count: { id: true },
          _min: { captureDate: true },
        })
      )
        .slice(0, MAX_GROUPS)
        .map((g) => ({
          key: g.userId,
          captures: g._count.id,
          firstCaptureAt: g._min.captureDate ?? null,
        }));

      if (groups.length === 0) {
        // Período sin capturas: se REVIERTE el reclamo (throw) — el
        // período podrá premiarse más adelante si llegan capturas
        // tardías corregidas. Se responde 200 con mensaje, no error.
        // (El centinela lleva el label: `body` no existe en el catch.)
        throw new Error(`NO_CAPTURES:${periodLabel}`);
      }

      // 3. Puestos compartidos (N-08): la MISMA regla que la vista
      // pública (src/lib/ranking-ties.ts).
      const ranked = assignRanks(groups);
      const results: Array<{ rank: number; userId: string; captures: number; points: number }> = [];

      for (const r of ranked) {
        const points = awardPointsForRank(r.rank);
        if (points === 0) continue; // fuera del podio

        // Upsert UserPoints
        await tx.userPoints.upsert({
          where: { userId: r.key },
          update: {
            totalPoints: { increment: points },
            pointsFromRanks: { increment: points },
            lastAwardDate: new Date(),
          },
          create: {
            userId: r.key,
            totalPoints: points,
            pointsFromRanks: points,
            lastAwardDate: new Date(),
          },
        });

        // Crear transacción (la reason distingue el PUESTO compartido;
        // dos empatados en 1º escriben dos filas "1st" — correcto)
        await tx.pointTransaction.create({
          data: {
            userId: r.key,
            amount: points,
            reason: `ranking_${period}_${periodId}_${r.rank === 1 ? '1st' : r.rank === 2 ? '2nd' : '3rd'}`,
            description: `${r.rank}º lugar (compartido) en ${periodLabel} (${r.captures} capturas)`,
          },
        });

        results.push({
          rank: r.rank,
          userId: r.key,
          captures: r.captures,
          points,
        });
      }

      // 4. Auditoría del reclamo: quiénes fueron premiados y con cuántos
      // puntos — la fila del período cuenta la historia completa.
      await tx.rankingAwardClaim.updateMany({
        where: { periodKey },
        data: { summary: JSON.stringify({ periodLabel, awarded: results }) },
      });

      return results;
    });

    // Período ya reclamado por un POST concurrente (N-07): una sola
    // premiación gana; el otro intento responde 409 sin duplicar.
    if (alreadyClaimed) {
      return NextResponse.json(
        { success: false, error: `El período ${period} ya fue premiado (reclamo concurrente)` },
        { status: 409 }
      );
    }

    if (awarded.length === 0) {
      return NextResponse.json({
        success: false,
        message: `No hay capturas registradas en el período ${periodLabel}`,
      });
    }

    return NextResponse.json({
      success: true,
      message: `Premiación ${periodLabel} completada. ${awarded.length} usuarios premiados.`,
      period: periodLabel,
      awarded,
    });
  } catch (error) {
    // Período sin capturas: el throw revirtió el reclamo — mensaje
    // claro, no un 500 (mismo contrato que la versión anterior).
    if (error instanceof Error && error.message.startsWith('NO_CAPTURES:')) {
      return NextResponse.json({
        success: false,
        message: `No hay capturas registradas en el período ${error.message.slice('NO_CAPTURES:'.length)}`,
      });
    }
    console.error('Error al otorgar puntos de ranking:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
