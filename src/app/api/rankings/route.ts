// ============================================
// API: /api/rankings - Rankings de Capturas Globales
// ============================================
// GET - Retorna rankings de los criadores con más capturas
// across TODOS los usuarios de la app.
//
// También retorna el ranking por PALOMOS seductores (las aves
// con más capturas realizadas) y el palomo líder del período.
//
// Query params:
//   - period: 'week' | 'month' | 'year' | 'all' (default: 'month')
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { assignRanks, awardPointsForRank, type CapturesGroup } from '@/lib/ranking-ties';

const POINTS_PER_CAPTURE = 50; // 2026-11-22: bajado de 100 a 50 pts por captura (decisión del dueño)

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { searchParams } = new URL(request.url);
    const period = searchParams.get('period') || 'month';

    const now = new Date();
    let startDate: Date;

    switch (period) {
      case 'week': {
        const day = now.getDay();
        const diff = day === 0 ? 6 : day - 1;
        startDate = new Date(now);
        startDate.setDate(now.getDate() - diff);
        startDate.setHours(0, 0, 0, 0);
        break;
      }
      case 'month':
        startDate = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'year':
        startDate = new Date(now.getFullYear(), 0, 1);
        break;
      case 'all':
      default:
        startDate = new Date(0);
        break;
    }

    // ============================================
    // RANKING POR CRIADORES (usuarios con más capturas)
    // ============================================
    // v4.25.0 (N-08, auditoría 4.24.0): puestos COMPARTIDOS con la
    // MISMA regla que la premiación (src/lib/ranking-ties.ts). ANTES
    // el puesto era index+1 y los empatados recibían puestos (y
    // awardPoints) distintos según el orden de la base de datos.
    // El groupBy trae además la PRIMERA captura de cada criador para
    // el desempate determinista del ORDEN de listado (el puesto se
    // calcula por conteo estricto, no por índice).
    const userGroups: CapturesGroup[] = (
      await db.capture.groupBy({
        by: ['userId'],
        // v4.2.0 (auditoría B8): sin tumbas del sync — las capturas
        // borradas no deben inflar el ranking global
        where: { captureDate: { gte: startDate }, deletedAt: null },
        _count: { id: true },
        _min: { captureDate: true },
        orderBy: { _count: { id: 'desc' } },
        take: 50,
      })
    ).map(g => ({ key: g.userId, captures: g._count.id, firstCaptureAt: g._min.captureDate ?? null }));
    const userRankings = assignRanks(userGroups);

    const userIds = userRankings.map(r => r.key);
    const users = await db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true, loftName: true, loftPhoto: true, location: true },
    });

    const userMap = new Map(users.map(u => [u.id, u]));
    const criadorRankings = userRankings.map((r) => {
      const user = userMap.get(r.key);
      return {
        rank: r.rank,
        userId: r.key,
        username: user?.username || 'Anónimo',
        loftName: user?.loftName || null,
        loftPhoto: user?.loftPhoto || null,
        location: user?.location || null,
        captures: r.captures,
        points: r.captures * POINTS_PER_CAPTURE,
        // Premio por PUESTO compartido (empatados comparten premio)
        awardPoints: awardPointsForRank(r.rank),
        isCurrentUser: r.key === userId,
      };
    });

    // ============================================
    // RANKING POR PALOMOS SEDUCTORES (aves con más capturas)
    // ============================================
    // v4.25.0 (N-08): misma política de empates para palomos — el
    // puesto se calcula por conteo estricto con desempate solo para
    // el ORDEN de listado.
    const pigeonGroups: CapturesGroup[] = (
      await db.capture.groupBy({
        by: ['capturerPigeonId'],
        where: { captureDate: { gte: startDate }, deletedAt: null },
        _count: { id: true },
        _min: { captureDate: true },
        orderBy: { _count: { id: 'desc' } },
        take: 50,
      })
    ).map(g => ({ key: g.capturerPigeonId ?? '', captures: g._count.id, firstCaptureAt: g._min.captureDate ?? null }));
    const pigeonRankings = assignRanks(pigeonGroups);

    const pigeonIds = pigeonRankings.map(r => r.key);
    const pigeons = await db.pigeon.findMany({
      where: { id: { in: pigeonIds } },
      select: {
        id: true, name: true, color: true, photo: true, role: true, sex: true,
        userId: true,
        user: { select: { username: true, loftName: true } },
      },
    });

    const pigeonMap = new Map(pigeons.map(p => [p.id, p]));
    const palomoRankings = pigeonRankings.map((r) => {
      const pigeon = pigeonMap.get(r.key);
      return {
        rank: r.rank,
        pigeonId: r.key,
        pigeonName: pigeon?.name || 'Desconocido',
        pigeonPhoto: pigeon?.photo || null,
        pigeonColor: pigeon?.color || null,
        pigeonRole: pigeon?.role || null,
        pigeonSex: pigeon?.sex || null,
        ownerName: pigeon?.user?.loftName || pigeon?.user?.username || 'Anónimo',
        ownerId: pigeon?.userId || null,
        captures: r.captures,
        points: r.captures * POINTS_PER_CAPTURE,
        isCurrentUser: pigeon?.userId === userId,
      };
    });

    // Palomo seductor líder del período
    const topPigeon = palomoRankings[0] || null;

    return NextResponse.json({
      period,
      startDate: startDate.toISOString(),
      endDate: now.toISOString(),
      pointsPerCapture: POINTS_PER_CAPTURE,
      topPigeon, // Palomo seductor líder destacado
      criadorRankings, // Ranking por criadores
      palomoRankings, // Ranking por palomos seductores
      // Mantener compatibilidad con el campo 'rankings' anterior
      rankings: criadorRankings,
    });
  } catch (error) {
    console.error('Error al obtener rankings:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
