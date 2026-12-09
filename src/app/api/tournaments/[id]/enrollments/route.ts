// ============================================
// API: /api/tournaments/[id]/enrollments — Inscripción (P4-6, Fase E)
// ============================================
// POST - Un MIEMBRO activo inscribe uno de SUS ejemplares al torneo
//        (consentimiento explícito del plan §6.4: los datos del
//        miembro se comparten con el club SOLO al inscribirse).
//        COMPUERTA DE RETIRADA (P2-2, regla nueva absoluta): un
//        ejemplar con ventana de retirada ACTIVA a la fecha del torneo
//        NO puede inscribirse — assertNoWithdrawal del motor de la
//        Fase C con su mensaje explicativo; la inscripción se avisa,
//        se registra y es visible (el plan exige que el incumplimiento
//        SE AVISE, no que se silencie). El pago (QvaPay/estrellas/
//        manual) reutiliza el flujo de licencia — aquí `paid` es
//        informativo y el estado nace PENDING para validación del
//        organizador (P4-3).
// GET  - Inscripciones del torneo (organizador las aprueba/rechaza en
//        PATCH de esta misma ruta; los miembros ven las propias).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { assertNoWithdrawal, type WithdrawalSource } from '@/lib/withdrawal-core';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const tournament = await db.tournament.findFirst({
      where: { id, deletedAt: null },
      include: { club: { select: { id: true } } },
    });
    if (!tournament) {
      return NextResponse.json({ error: 'Torneo no encontrado' }, { status: 404 });
    }

    // ¿Organizador? ve todas; ¿miembro? solo las propias
    const membership = await db.clubMembership.findFirst({
      where: { clubId: tournament.clubId, userId, status: 'ACTIVE' },
    });
    if (!membership) {
      return NextResponse.json({ error: 'No eres miembro del club' }, { status: 403 });
    }

    const enrollments = await db.clubEnrollment.findMany({
      where: {
        tournamentId: id,
        deletedAt: null,
        // El organizador ve TODAS; el miembro solo SUS inscripciones
        ...(membership.role === 'ORGANIZER' ? {} : { memberId: userId }),
      },
      include: {
        pigeon: { select: { name: true, ringNumber: true, color: true } },
        member: { select: { username: true } },
      },
      orderBy: { createdAt: 'asc' },
    });

    return NextResponse.json(
      enrollments.map((e) => ({
        id: e.id,
        pigeon: {
          name: e.pigeon.name,
          ringNumber: e.pigeon.ringNumber,
          color: e.pigeon.color,
        },
        memberName: e.member.username,
        status: e.status,
        paid: e.paid,
        note: e.note,
        rejectReason: e.rejectReason,
        createdAt: e.createdAt.toISOString(),
      })),
    );
  } catch (error) {
    console.error('Error al listar inscripciones:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const tournament = await db.tournament.findFirst({
      where: { id, deletedAt: null },
      select: { clubId: true, startDate: true, endDate: true, name: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: 'Torneo no encontrado' }, { status: 404 });
    }

    // Solo MIEMBROS activos se inscriben (el organizador también es
    // miembro — puede competir, el plan no lo prohíbe)
    const membership = await db.clubMembership.findFirst({
      where: { clubId: tournament.clubId, userId, status: 'ACTIVE' },
    });
    if (!membership) {
      return NextResponse.json(
        { error: 'Solo los miembros activos del club pueden inscribirse' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const pigeonId = typeof body?.pigeonId === 'string' ? body.pigeonId : '';
    const note = typeof body?.note === 'string' ? body.note.trim() : '';

    if (!pigeonId) {
      return NextResponse.json({ error: 'pigeonId es requerido' }, { status: 400 });
    }

    // La paloma debe ser del usuario que inscribe y estar VIVA
    const pigeon = await db.pigeon.findFirst({
      where: { id: pigeonId, userId, deletedAt: null },
      select: { id: true, name: true },
    });
    if (!pigeon) {
      return NextResponse.json(
        { error: 'La paloma no existe en tu palomar' },
        { status: 404 },
      );
    }

    // Duplicado: el ejemplar ya inscrito a ESTE torneo (unique BD,
    // el mensaje anticipa el 409 de Prisma con explicación en español)
    const existing = await db.clubEnrollment.findFirst({
      where: { tournamentId: id, pigeonId, deletedAt: null },
      select: { id: true },
    });
    if (existing) {
      return NextResponse.json(
        { error: 'Ese ejemplar ya está inscrito a este torneo' },
        { status: 409 },
      );
    }

    // ============================================
    // COMPUERTA DE RETIRADA (P2-2 → P4-6, regla nueva absoluta del
    // plan §6.4): ventanas activas del EJEMPLAR a la fecha del torneo.
    // La Fase C dejó el motor listo; ESTE es el uso que exige todo
    // organizador: avisar, registrar y BLOQUEAR durante la ventana.
    // ============================================
    const targetDate = tournament.startDate ?? new Date();
    const activeTreatments = await db.treatment.findMany({
      where: {
        userId, // tratamientos del dueño del ejemplar
        deletedAt: null,
        OR: [
          { isAllLoft: true },
          { treatmentPigeons: { some: { pigeonId } } },
        ],
      },
      select: {
        medication: true,
        disease: true,
        startDate: true,
        endDate: true,
        withdrawalDays: true,
        withdrawalUntil: true,
        isAllLoft: true,
        treatmentPigeons: { select: { pigeonId: true } },
      },
    });
    const sources: WithdrawalSource[] = activeTreatments.map((t) => ({
      startDate: t.startDate,
      endDate: t.endDate,
      withdrawalDays: t.withdrawalDays ?? 0,
      withdrawalUntil: t.withdrawalUntil,
      medication: t.medication,
      disease: t.disease,
      isAllLoft: t.isAllLoft,
      pigeonIds: t.treatmentPigeons.map((tp) => tp.pigeonId),
    }));
    const gate = assertNoWithdrawal(sources, [pigeonId], targetDate);
    if (gate.blocked) {
      // El plan exige que el incumplimiento SE AVISE y SEA VISIBLE:
      // respuesta 409 con la ventana, el medicamento y la fecha exacta
      const b = gate.blockedPigeons[0];
      return NextResponse.json(
        {
          error:
            `El ejemplar está en período de retirada hasta ${new Date(b.until).toLocaleDateString('es-ES')} ` +
            `(tratamiento de ${b.disease} con ${b.medication}) — no puede competir durante la ventana`,
          withdrawal: b,
        },
        { status: 409 },
      );
    }

    const enrollment = await db.clubEnrollment.create({
      data: {
        tournamentId: id,
        memberId: userId,
        pigeonId,
        note: note || null,
        status: 'PENDING', // el organizador valida (P4-3)
      },
    });

    return NextResponse.json(
      {
        id: enrollment.id,
        status: enrollment.status,
        pigeonName: pigeon.name,
        tournamentName: tournament.name,
        createdAt: enrollment.createdAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al inscribir:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}

// ============================================
// PATCH — El ORGANIZADOR aprueba/rechaza una inscripción (P4-3)
// ============================================
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const userId = await extractUserId(request);
    if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const tournament = await db.tournament.findFirst({
      where: { id, deletedAt: null },
      select: { clubId: true },
    });
    if (!tournament) {
      return NextResponse.json({ error: 'Torneo no encontrado' }, { status: 404 });
    }

    const membership = await db.clubMembership.findFirst({
      where: { clubId: tournament.clubId, userId, status: 'ACTIVE' },
    });
    if (membership?.role !== 'ORGANIZER') {
      return NextResponse.json(
        { error: 'Solo el organizador puede validar inscripciones' },
        { status: 403 },
      );
    }

    const body = await request.json().catch(() => null);
    const enrollmentId = typeof body?.enrollmentId === 'string' ? body.enrollmentId : '';
    const action = body?.action; // 'approve' | 'reject'
    const rejectReason = typeof body?.rejectReason === 'string' ? body.rejectReason.trim() : '';

    if (!enrollmentId || !['approve', 'reject'].includes(action)) {
      return NextResponse.json(
        { error: "enrollmentId y action ('approve' | 'reject') son requeridos" },
        { status: 400 },
      );
    }
    if (action === 'reject' && !rejectReason) {
      return NextResponse.json(
        { error: 'El rechazo exige un motivo (auditoría)' },
        { status: 400 },
      );
    }

    const enrollment = await db.clubEnrollment.findFirst({
      where: { id: enrollmentId, tournamentId: id, deletedAt: null },
    });
    if (!enrollment) {
      return NextResponse.json({ error: 'Inscripción no encontrada' }, { status: 404 });
    }

    const updated = await db.clubEnrollment.update({
      where: { id: enrollment.id },
      data:
        action === 'approve'
          ? { status: 'APPROVED' }
          : { status: 'REJECTED', rejectReason },
    });

    return NextResponse.json({
      id: updated.id,
      status: updated.status,
      rejectReason: updated.rejectReason,
    });
  } catch (error) {
    console.error('Error al validar inscripción:', error);
    return NextResponse.json({ error: 'Error interno del servidor' }, { status: 500 });
  }
}
