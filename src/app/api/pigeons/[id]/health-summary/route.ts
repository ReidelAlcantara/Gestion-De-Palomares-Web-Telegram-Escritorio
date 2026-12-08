// ============================================
// API: /api/pigeons/[id]/health-summary — Historia clínica consolidada
// (P2-6, V5 Fase C, plan V5 §6.2)
// ============================================
// GET — Resumen de salud en la ficha del ejemplar sobre el historial
// existente: retirada activa (ventana + medicamento), tratamientos
// activos, totales del historial y próximas citas del calendario
// sanitario que le aplican (todo el palomar o su grupo). Los pesos
// «si se registran» del plan no existen aún como entidad: el resumen
// es honesto y solo agrega lo registrado HOY (permanencia de datos).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { withdrawalStatusForPigeonsDefensive } from '@/lib/withdrawal';
import { computeOccurrences } from '@/lib/health-protocols';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const pigeon = await db.pigeon.findUnique({
      where: { id },
      select: { id: true, name: true, userId: true, deletedAt: true },
    });
    if (!pigeon || pigeon.userId !== userId || pigeon.deletedAt) {
      return NextResponse.json(
        { error: 'Paloma no encontrada o no tienes permiso' },
        { status: 404 },
      );
    }

    const now = new Date();

    // 1) Retirada activa HOY (defensiva con v4: recalcula ventanas sin
    //    withdrawalUntil persistido).
    const statusMap = await withdrawalStatusForPigeonsDefensive(userId, [pigeon.id], now);
    const withdrawal = statusMap.get(pigeon.id)!;

    // 2) Tratamientos del historial: conteo + activos (los vinculados o
    //    cubiertos por isAllLoft, sin tumbas del sync).
    const [activeTreatments, totalTreatments] = await Promise.all([
      db.treatment.count({
        where: {
          userId,
          deletedAt: null,
          startDate: { lte: now },
          endDate: { gte: now },
          OR: [
            { treatmentPigeons: { some: { pigeonId: pigeon.id } } },
            { isAllLoft: true },
          ],
        },
      }),
      db.treatment.count({
        where: {
          userId,
          deletedAt: null,
          OR: [
            { treatmentPigeons: { some: { pigeonId: pigeon.id } } },
            { isAllLoft: true },
          ],
        },
      }),
    ]);

    // 3) Últimos episodios clínicos del perfil (PigeonProfileHistory ya
    //    registra cada tratamiento creado; NUNCA se elimina).
    const incidents = await db.pigeonProfileHistory.findMany({
      where: { pigeonId: pigeon.id, module: 'TREATMENT' },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, summary: true, createdAt: true },
    });

    // 4) Próximas citas del calendario sanitario que le aplican: planes
    //    activos de todo el palomar o con este ejemplar en el grupo.
    const protocols = await db.healthProtocol.findMany({
      where: {
        userId,
        active: true,
        OR: [
          { isAllLoft: true },
          { protocolPigeons: { some: { pigeonId: pigeon.id } } },
        ],
      },
      select: {
        id: true,
        name: true,
        medication: true,
        intervalDays: true,
        anchorDate: true,
      },
    });
    const upcomingAppointments = protocols
      .flatMap((p) => {
        const occurrences = computeOccurrences(
          p.anchorDate,
          p.intervalDays,
          now,
          60, // próximos 60 días: horizonte útil para la ficha
          0,
        ).filter((d) => d.getTime() > now.getTime());
        return occurrences.slice(0, 1).map((d) => ({
          protocolId: p.id,
          name: p.name,
          medication: p.medication,
          date: d.toISOString(),
        }));
      })
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(0, 5);

    return NextResponse.json({
      pigeonId: pigeon.id,
      pigeonName: pigeon.name,
      withdrawal: {
        inWithdrawal: withdrawal.inWithdrawal,
        until: withdrawal.until ? withdrawal.until.toISOString() : null,
        daysRemaining: withdrawal.daysRemaining,
        medication: withdrawal.medication,
        disease: withdrawal.disease,
      },
      activeTreatments,
      totalTreatments,
      recentIncidents: incidents.map((i) => ({
        id: i.id,
        summary: i.summary,
        createdAt: i.createdAt.toISOString(),
      })),
      upcomingAppointments,
    });
  } catch (error) {
    console.error('Error al construir el resumen de salud:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al construir el resumen de salud' },
      { status: 500 },
    );
  }
}
