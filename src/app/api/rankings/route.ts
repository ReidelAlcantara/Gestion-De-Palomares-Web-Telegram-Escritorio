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
    const userRankings = await db.capture.groupBy({
      by: ['userId'],
      // v4.2.0 (auditoría B8): sin tumbas del sync — las capturas
      // borradas no deben inflar el ranking global
      where: { captureDate: { gte: startDate }, deletedAt: null },
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
      take: 50,
    });

    const userIds = userRankings.map(r => r.userId);
    const users = await db.user.findMany({
      where: { id: { in: userIds } },
      select: { id: true, username: true, loftName: true, loftPhoto: true, location: true },
    });

    const userMap = new Map(users.map(u => [u.id, u]));
    const criadorRankings = userRankings.map((r, index) => {
      const user = userMap.get(r.userId);
      return {
        rank: index + 1,
        userId: r.userId,
        username: user?.username || 'Anónimo',
        loftName: user?.loftName || null,
        loftPhoto: user?.loftPhoto || null,
        location: user?.location || null,
        captures: r._count.id,
        points: r._count.id * POINTS_PER_CAPTURE,
        awardPoints: index === 0 ? 200 : index === 1 ? 120 : index === 2 ? 80 : 0,
        isCurrentUser: r.userId === userId,
      };
    });

    // ============================================
    // RANKING POR PALOMOS SEDUCTORES (aves con más capturas)
    // ============================================
    const pigeonRankings = await db.capture.groupBy({
      by: ['capturerPigeonId'],
      where: { captureDate: { gte: startDate }, deletedAt: null },
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
      take: 50,
    });

    const pigeonIds = pigeonRankings.map(r => r.capturerPigeonId);
    const pigeons = await db.pigeon.findMany({
      where: { id: { in: pigeonIds } },
      select: {
        id: true, name: true, color: true, photo: true, role: true, sex: true,
        userId: true,
        user: { select: { username: true, loftName: true } },
      },
    });

    const pigeonMap = new Map(pigeons.map(p => [p.id, p]));
    const palomoRankings = pigeonRankings.map((r, index) => {
      const pigeon = pigeonMap.get(r.capturerPigeonId);
      return {
        rank: index + 1,
        pigeonId: r.capturerPigeonId,
        pigeonName: pigeon?.name || 'Desconocido',
        pigeonPhoto: pigeon?.photo || null,
        pigeonColor: pigeon?.color || null,
        pigeonRole: pigeon?.role || null,
        pigeonSex: pigeon?.sex || null,
        ownerName: pigeon?.user?.loftName || pigeon?.user?.username || 'Anónimo',
        ownerId: pigeon?.userId || null,
        captures: r._count.id,
        points: r._count.id * POINTS_PER_CAPTURE,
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
