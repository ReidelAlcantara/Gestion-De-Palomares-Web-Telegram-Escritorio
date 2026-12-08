// ============================================
// API: /api/health/protocols — Calendario Sanitario Anual (P2-1, V5 Fase C)
// ============================================
// GET  - Lista los planes preventivos del usuario (con próxima ocurrencia
//        y última materializada) — pinta el calendario de la pestaña
//        «Prevención» de Tratamientos.
// POST - Crea un plan preventivo recurrente (todo el palomar o grupo).
//        Cuota: Free 1 plan ACTIVO («Free básico / Pro completo»),
//        Pro ilimitado. Tras crear, materializa el recordatorio de la
//        próxima ocurrencia para que el bot lo avise YA (el tick de
//        15 min mantiene los siguientes).
// Declaración offline (principio rector n.º 3): los protocolos son una
// función ONLINE — su creación/edición requiere conexión; el resto de
// la app (tratamientos) sigue offline-first.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';
import { requireFreeTierQuota } from '@/lib/freemium';
import { computeOccurrences, occurrenceKey, reminderScheduledAt, MATERIALIZATION_HORIZON_DAYS } from '@/lib/health-protocols';
import { withdrawalDaysFor } from '@/lib/vademecum';
import { MEDICAL_DISCLAIMER } from '@/lib/medical-disclaimer';

// Máximo de ejemplares por grupo (sanidad del payload, mismo espíritu
// que el resto de formularios: un grupo de palomar real).
const MAX_GROUP_SIZE = 200;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 },
      );
    }

    const protocols = await db.healthProtocol.findMany({
      where: { userId },
      include: {
        protocolPigeons: {
          include: {
            pigeon: { select: { id: true, name: true, color: true, sex: true, role: true } },
          },
        },
      },
      orderBy: [{ active: 'desc' }, { anchorDate: 'asc' }],
    });

    const now = new Date();
    const result = protocols.map((p) => {
      // Próxima ocurrencia FUTURA estricta (la que el bot recordará):
      // ventana [ahora, ahora + un año] SIN el lookback hacia atrás.
      const upcoming = computeOccurrences(
        p.anchorDate,
        p.intervalDays,
        now,
        365, // miramos un año entero: un plan anual muestra su cita aunque falten meses
        0,
      ).filter((d) => d.getTime() > now.getTime());
      const nextOccurrence = upcoming[0] ?? null;
      const lastOccurrence = (() => {
        // Última ocurrencia pasada: derivada del ancla y el intervalo
        // (k tal que anchor + k·interval <= ahora y es la mayor).
        const k = Math.floor(
          (now.getTime() - p.anchorDate.getTime()) / (Math.max(1, p.intervalDays) * 86_400_000),
        );
        return k > 0 ? new Date(p.anchorDate.getTime() + k * p.intervalDays * 86_400_000) : null;
      })();
      return {
        id: p.id,
        name: p.name,
        medication: p.medication,
        dosage: p.dosage,
        intervalDays: p.intervalDays,
        anchorDate: p.anchorDate.toISOString(),
        isAllLoft: p.isAllLoft,
        withdrawalDays: p.withdrawalDays,
        active: p.active,
        notes: p.notes,
        nextOccurrence: nextOccurrence ? nextOccurrence.toISOString() : null,
        lastOccurrence: lastOccurrence ? lastOccurrence.toISOString() : null,
        pigeonCount: p.isAllLoft ? -1 : p.protocolPigeons.length,
        pigeons: p.protocolPigeons.map((pp) => pp.pigeon),
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      };
    });

    return NextResponse.json(result);
  } catch (error) {
    console.error('Error al listar protocolos sanitarios:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al listar protocolos' },
      { status: 500 },
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y cuota ANTES de tocar el body (mismo
    // orden que treatments: 401 fail-fast, luego 402 del plan).
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // V5 Fase C (P2-1): calendario «Free básico / Pro completo» — Free
    // administra 1 plan preventivo activo; Pro, ilimitados.
    const quotaDeny = await requireFreeTierQuota(userId, 'healthProtocol');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const {
      name,
      medication,
      dosage,
      intervalDays,
      anchorDate,
      isAllLoft,
      pigeonIds,
      withdrawalDays,
      notes,
    } = body;

    // Validaciones de campos requeridos (mensajes en español, D1)
    if (!name?.trim())
      return NextResponse.json({ error: 'El nombre del plan es obligatorio' }, { status: 400 });
    if (!medication?.trim())
      return NextResponse.json({ error: 'El medicamento es obligatorio' }, { status: 400 });
    if (!anchorDate)
      return NextResponse.json({ error: 'La fecha de referencia es obligatoria' }, { status: 400 });
    const interval = Number(intervalDays);
    if (!Number.isFinite(interval) || interval < 1 || interval > 3650) {
      return NextResponse.json(
        { error: 'La periodicidad debe ser entre 1 y 3650 días' },
        { status: 400 },
      );
    }
    const anchor = new Date(anchorDate);
    if (Number.isNaN(anchor.getTime())) {
      return NextResponse.json({ error: 'La fecha de referencia no es válida' }, { status: 400 });
    }

    // Grupo destinatario: todo el palomar o ejemplares propios
    if (!isAllLoft && (!Array.isArray(pigeonIds) || pigeonIds.length === 0)) {
      return NextResponse.json(
        { error: 'Selecciona al menos una paloma o marca "Todo el palomar"' },
        { status: 400 },
      );
    }
    const groupIds = isAllLoft ? [] : [...new Set(pigeonIds as string[])];
    if (groupIds.length > MAX_GROUP_SIZE) {
      return NextResponse.json(
        { error: `El grupo no puede superar ${MAX_GROUP_SIZE} ejemplares` },
        { status: 400 },
      );
    }
    if (!isAllLoft && groupIds.length > 0) {
      const owned = await db.pigeon.count({
        where: { id: { in: groupIds }, userId, deletedAt: null },
      });
      if (owned !== groupIds.length) {
        return NextResponse.json(
          { error: 'Una o más palomas no pertenecen a tu palomar' },
          { status: 404 },
        );
      }
    }

    // Retirada orientativa del plan: input explícito o default del
    // vademécum — se usa como prefill al registrar el tratamiento
    // preventivo desde el recordatorio (informativa, no bloqueante).
    const resolvedWithdrawal =
      Number.isFinite(Number(withdrawalDays)) && Number(withdrawalDays) >= 0
        ? Math.min(Math.floor(Number(withdrawalDays)), 90)
        : withdrawalDaysFor(medication.trim());

    const protocol = await db.healthProtocol.create({
      data: {
        userId,
        name: name.trim(),
        medication: medication.trim(),
        dosage: dosage?.trim() || null,
        intervalDays: Math.floor(interval),
        anchorDate: anchor,
        isAllLoft: !!isAllLoft,
        withdrawalDays: resolvedWithdrawal,
        notes: notes?.trim() || null,
        protocolPigeons: !isAllLoft
          ? { create: groupIds.map((pigeonId) => ({ pigeonId })) }
          : undefined,
      },
    });

    // Materializar YA el recordatorio de la próxima ocurrencia dentro
    // del horizonte del tick (el criador no espera 15 min para ver el
    // plan «vivo» en su bot). Fuera del horizonte se encarga el tick.
    try {
      const upcoming = computeOccurrences(
        protocol.anchorDate,
        protocol.intervalDays,
        new Date(),
        MATERIALIZATION_HORIZON_DAYS,
        0,
      ).filter((d) => d.getTime() > Date.now());
      for (const occurrence of upcoming) {
        const relatedId = occurrenceKey(protocol.id, occurrence);
        const existing = await db.notification.findFirst({
          where: { relatedId },
          select: { id: true },
        });
        if (existing) continue;
        await db.notification.create({
          data: {
            userId,
            type: 'HEALTH_PROTOCOL',
            title: `🗓️ Calendario sanitario: ${protocol.name}`,
            body:
              `Aplicación programada de ${protocol.medication}` +
              (protocol.dosage ? ` (${protocol.dosage})` : '') +
              (protocol.isAllLoft ? ' para todo el palomar.' : ' para el grupo del plan.') +
              ' Registra el tratamiento al aplicarlo.',
            actionUrl: null,
            relatedId,
            scheduledAt: reminderScheduledAt(occurrence),
            status: 'PENDING',
          },
        });
      }
    } catch (reminderError) {
      // No bloqueante: el plan queda creado; el tick reintenta en 15 min
      console.error('Error materializando recordatorios del plan (no bloqueante):', reminderError);
    }

    return NextResponse.json(
      {
        ...protocol,
        anchorDate: protocol.anchorDate.toISOString(),
        createdAt: protocol.createdAt.toISOString(),
        updatedAt: protocol.updatedAt.toISOString(),
        withdrawalDays: resolvedWithdrawal,
        pigeonCount: isAllLoft ? -1 : groupIds.length,
        disclaimer: MEDICAL_DISCLAIMER,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error('Error al crear protocolo sanitario:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al crear el protocolo' },
      { status: 500 },
    );
  }
}
