// ============================================
// API: /api/treatments - Lista y Creación de Tratamientos Médicos
// ============================================
// GET  - Listar tratamientos con filtros (active, disease, search).
//        Incluye relaciones: treatmentPigeons → pigeon
// POST - Crear tratamiento con validaciones de negocio:
//        - Al menos una paloma o todo el palomar
//        - Sin duplicados: misma enfermedad+medicamento para misma paloma simultáneamente
//        - Fecha inicio <= fecha fin
//        - Calcular duración automáticamente
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from "@/lib/freemium";
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from "@/lib/pagination";
import { generateTreatmentPlans } from "@/lib/notifications";
// V5 Fase C (P2-2): resolución de la retirada al crear (vademécum o input)
// y estado derivado para el listado.
import { resolveWithdrawalFor, isWithdrawalActive } from "@/lib/withdrawal";
// V5 Fase C (P2-3): consumo del botiquín dentro de la misma transacción.
import { consumeStockOnTreatment } from "@/lib/medication-stock";

// ============================================
// GET /api/treatments - Listar tratamientos
// Parámetros de query opcionales:
//   - active: 'true'/'false' para filtrar activos/completados
//   - disease: filtro por enfermedad
//   - search: texto para buscar por enfermedad/medicamento
// ============================================
export async function GET(request: NextRequest) {
  try {
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: 401 },
      );
    }

    const { searchParams } = new URL(request.url);
    const active = searchParams.get("active");
    const disease = searchParams.get("disease");
    const search = searchParams.get("search");

    const where: Record<string, unknown> = {
      userId, // filtro estricto por usuario (Fase 0)
      // v4.2.0 (auditoría A2): sin este filtro, los tratamientos
      // borrados offline (tumba del sync) reaparecían en la lista REST
      // y volvían a colarse en el espejo (cacheRows) al abrir online
      deletedAt: null,
    };

    // Filtrar por estado activo/completado
    if (active === "true") {
      where.endDate = { gte: new Date() };
      // v4.3.1: activo = startDate <= hoy <= endDate
      where.startDate = { lte: new Date() };
    } else if (active === "false") {
      where.endDate = { lt: new Date() };
    }

    // Filtrar por enfermedad
    if (disease) {
      where.disease = disease;
    }

    // Búsqueda por enfermedad o medicamento
    // v4.3.13 (P1-08, verificación externa 2026-11-24): mode insensitive
    // (pigeons/captures/transactions ya lo tenían; "Coccidiosis" y
    // "coccidiosis" ahora coinciden)
    if (search && search.trim()) {
      where.OR = [
        { disease: { contains: search.trim(), mode: 'insensitive' } },
        { medication: { contains: search.trim(), mode: 'insensitive' } },
      ];
    }

    // Sprint 4 (auditoría 2026-11-14): paginación limit/offset/cursor.
    // Fase 3 (PG-21): defaultLimit — sin ?limit la ruta responde 100
    // filas + x-next-cursor; el conjunto completo lo reconstruye el
    // cliente por páginas (fetchAllPages)
    const pagination = parseListPagination(searchParams, {
      defaultLimit: DEFAULT_LIST_LIMIT,
    });
    if (!pagination.ok) {
      return NextResponse.json({ error: pagination.error }, { status: 400 });
    }

    // Fase 3 (PG-21): keyset por (createdAt, id) — entra como AND para
    // no pisar ningún OR del where de filtros
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, "createdAt"),
      ];
    }

    const treatments = await db.treatment.findMany({
      where,
      include: {
        treatmentPigeons: {
          include: {
            pigeon: {
              select: {
                id: true,
                name: true,
                color: true,
                sex: true,
                role: true,
              },
            },
          },
        },
      },
      // Orden estable (Fase 3): createdAt desc + id desc (keyset)
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pagination.take,
      skip: pagination.skip,
    });

    // Calcular progreso de cada tratamiento
    const today = new Date();
    const result = treatments.map((t) => {
      const start = new Date(t.startDate);
      const end = new Date(t.endDate);
      const totalDays = Math.max(
        1,
        Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
      );
      const elapsedDays = Math.max(
        0,
        Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
      );
      const progress = Math.min(
        100,
        Math.max(0, Math.round((elapsedDays / totalDays) * 100)),
      );
      const isActive = today >= start && today <= end;

      // V5 Fase C (P2-2): retirada del listado — días del snapshot y
      // ventana (activa HOY → la UI enciende el badge «En retirada»);
      // los tratamientos v4 sin retirada llegan como días 0 (aditivo).
      const inWithdrawal = isWithdrawalActive(t.withdrawalUntil, today);

      return {
        id: t.id,
        disease: t.disease,
        medication: t.medication,
        dosage: t.dosage,
        frequency: t.frequency,
        startDate: t.startDate.toISOString(),
        endDate: t.endDate.toISOString(),
        duration: t.duration,
        veterinarian: t.veterinarian,
        observations: t.observations,
        isAllLoft: t.isAllLoft,
        withdrawalDays: t.withdrawalDays,
        withdrawalUntil: t.withdrawalUntil ? t.withdrawalUntil.toISOString() : null,
        inWithdrawal,
        createdAt: t.createdAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        progress,
        isActive,
        pigeonCount: t.isAllLoft ? -1 : t.treatmentPigeons.length, // -1 = todo el palomar
        pigeons: t.treatmentPigeons.map((tp) => tp.pigeon),
      };
    });

    // Fase 3 (PG-21): header x-next-cursor cuando la página salió llena
    const nextCursor = buildNextListCursor(treatments, pagination.take, "createdAt");
    const response = NextResponse.json(result);
    if (nextCursor) {
      response.headers.set("x-next-cursor", nextCursor);
    }
    return response;
  } catch (error) {
    console.error("Error al listar tratamientos:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener tratamientos" },
      { status: 500 },
    );
  }
}

// ============================================
// POST /api/treatments - Crear tratamiento
// Body requerido:
//   - disease: nombre de la enfermedad
//   - medication: nombre del medicamento
//   - dosage: dosis indicada
//   - frequency: frecuencia de administración
//   - startDate: fecha de inicio (ISO string)
//   - endDate: fecha de fin (ISO string)
//
// Opcionales:
//   - pigeonIds: array de IDs de palomas (requerido si !isAllLoft)
//   - isAllLoft: boolean (true = se aplica a todo el palomar)
//   - veterinarian: nombre del veterinario
//   - observations: notas adicionales
//
// Validaciones:
//   1. Al menos una paloma o todo el palomar
//   2. startDate <= endDate
//   3. No duplicados simultáneos de misma enfermedad+medicamento por paloma
// ============================================
export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y licencia ANTES de tocar el
    // body — un llamador sin sesión recibe 401 fail-fast y no
    // feedback de validación (mismo orden que los GET)
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // v4.7.0 (freemium real): la creación respeta los límites del
    // plan Free (8 palomas, 2 reproducciones, ...); el plan Pro es
    // ilimitado. Editar y borrar es siempre libre.
    const quotaDeny = await requireFreeTierQuota(userId, 'treatment');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const {
      disease,
      medication,
      dosage,
      frequency,
      startDate,
      endDate,
      pigeonIds,
      isAllLoft,
      veterinarian,
      observations,
      // V5 Fase C (P2-2): días de retirada explícitos del formulario
      // (prefill del vademécum, ajustables por el criador). Opcional:
      // sin input manda el default del vademécum.
      withdrawalDays,
    } = body;

    // Validaciones de campos requeridos
    if (!disease?.trim())
      return NextResponse.json(
        { error: "La enfermedad es obligatoria" },
        { status: 400 },
      );
    if (!medication?.trim())
      return NextResponse.json(
        { error: "El medicamento es obligatorio" },
        { status: 400 },
      );
    if (!dosage?.trim())
      return NextResponse.json(
        { error: "La dosis es obligatoria" },
        { status: 400 },
      );
    if (!frequency?.trim())
      return NextResponse.json(
        { error: "La frecuencia es obligatoria" },
        { status: 400 },
      );
    if (!startDate)
      return NextResponse.json(
        { error: "La fecha de inicio es obligatoria" },
        { status: 400 },
      );
    if (!endDate)
      return NextResponse.json(
        { error: "La fecha de fin es obligatoria" },
        { status: 400 },
      );

    const start = new Date(startDate);
    const end = new Date(endDate);

    if (start > end) {
      return NextResponse.json(
        {
          error:
            "La fecha de inicio debe ser anterior o igual a la fecha de fin",
        },
        { status: 400 },
      );
    }

    // Verificar que al menos hay palomas seleccionadas o se aplica a todo el palomar
    if (!isAllLoft && (!pigeonIds || pigeonIds.length === 0)) {
      return NextResponse.json(
        { error: 'Selecciona al menos una paloma o marca "Todo el palomar"' },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Verificar que todas las palomas seleccionadas pertenecen al usuario
    if (!isAllLoft && pigeonIds && pigeonIds.length > 0) {
      const ownedCount = await db.pigeon.count({
        where: {
          deletedAt: null,
          id: { in: pigeonIds },
          userId: user.id,
        },
      });

      if (ownedCount !== pigeonIds.length) {
        return NextResponse.json(
          { error: "Una o más palomas no pertenecen a tu palomar" },
          { status: 404 },
        );
      }
    }

    // Calcular duración en días
    const duration = Math.max(
      1,
      Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)),
    );

    // V5 Fase C (P2-2): snapshot de retirada — días explícitos o default
    // del vademécum, + ventana precalculada (endDate + días). Se guarda
    // CONGELADO para que revisiones futuras del catálogo no reescriban
    // la historia clínica de tratamientos ya hechos.
    const withdrawal = resolveWithdrawalFor(medication.trim(), end, withdrawalDays);

    // Verificar duplicados si se seleccionan palomas específicas
    // v4.3.1 (hallazgo del informe): el check de duplicados corría
    // FUERA de la $transaction — dos POST concurrentes con las mismas
    // palomas pasaban ambos el check y ambos insertaban. Ahora el
    // check vive DENTRO de la transacción (misma unidad de escritura:
    // la carrera se cierra). Además se cubre isAllLoft: dos tratamientos
    // de TODO el palomar con la misma enfermedad+medicina solapadas
    // también son duplicado (antes ni se miraba).
    // ============================================
    // Crear el tratamiento + relaciones + historial en una transacción
    // Garantiza atomicidad: si falla cualquier paso, se hace rollback
    // ============================================
    // v4.25.0 (auditoría 4.24.0, N-04): candado + reserva de cuota
    // DENTRO de la transacción (antes el conteo del fast-fail y el
    // create corrían sueltos → TOCTOU).
    let quotaDenyTx: NextResponse | null = null;
    const treatment = await db.$transaction(async (tx) => {
      await acquireUserQuotaLock(tx, userId);
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'treatment');
      if (deny) {
        quotaDenyTx = deny;
        return null;
      }
      // Duplicados para el TODO el palomar (isAllLoft): misma
      // enfermedad+medicina con fechas solapadas
      if (isAllLoft) {
        const dupAllLoft = await tx.treatment.findFirst({
          where: {
            deletedAt: null,
            userId: user.id,
            disease: disease.trim(),
            medication: medication.trim(),
            isAllLoft: true,
            startDate: { lte: end },
            endDate: { gte: start },
          },
          select: { id: true },
        });
        if (dupAllLoft) {
          throw new Error(
            `DUPLICATE:Ya existe un tratamiento de todo el palomar de ${disease} con ${medication} solapado con esas fechas`
          );
        }
      } else if (pigeonIds) {
        // Duplicados para palomas específicas (check DENTRO de la tx)
        const overlappingTreatments = await tx.treatment.findMany({
          where: {
            deletedAt: null,
            userId: user.id,
            disease: disease.trim(),
            medication: medication.trim(),
            // El rango de fechas se superpone
            startDate: { lte: end },
            endDate: { gte: start },
            treatmentPigeons: {
              some: {
                pigeonId: { in: pigeonIds },
              },
            },
          },
          include: {
            treatmentPigeons: {
              where: { pigeonId: { in: pigeonIds } },
              include: { pigeon: { select: { id: true, name: true } } },
            },
          },
        });
        if (overlappingTreatments.length > 0) {
          const duplicateNames = overlappingTreatments
            .flatMap((t) => t.treatmentPigeons)
            .map((tp) => tp.pigeon.name);
          throw new Error(
            `DUPLICATE:Las siguientes palomas ya tienen un tratamiento activo de ${disease} con ${medication}: ${duplicateNames.join(", ")}`
          );
        }
      }

      const created = await tx.treatment.create({
        data: {
          userId: user.id,
          disease: disease.trim(),
          medication: medication.trim(),
          dosage: dosage.trim(),
          frequency: frequency.trim(),
          startDate: start,
          endDate: end,
          duration,
          // V5 Fase C (P2-2): snapshot de retirada persistido con el
          // tratamiento (días + ventana precalculada).
          withdrawalDays: withdrawal.withdrawalDays,
          withdrawalUntil: withdrawal.withdrawalUntil,
          veterinarian: veterinarian?.trim() || null,
          observations: observations?.trim() || null,
          isAllLoft: !!isAllLoft,
          treatmentPigeons:
            !isAllLoft && pigeonIds
              ? {
                  create: pigeonIds.map((pigeonId: string) => ({ pigeonId })),
                }
              : undefined,
        },
      });

      // V5 Fase C (P2-3): consumo derivado del botiquín — 1 unidad del
      // lote FEFO que case por medicamento, DENTRO de la misma tx (si
      // algo anterior falla, el descuento también revierte). Sin lote
      // que case: no consume (stock opcional por medicamento).
      await consumeStockOnTreatment(tx, user.id, medication.trim());

      // Si es para todo el palomar, registrar en historial de todas las palomas activas
      if (isAllLoft) {
        const activePigeons = await tx.pigeon.findMany({
          where: {
            deletedAt: null,
            userId: user.id,
            status: "ACTIVE",
          },
          select: { id: true },
        });
        await tx.pigeonProfileHistory.createMany({
          data: activePigeons.map((p) => ({
            pigeonId: p.id,
            module: "TREATMENT",
            action: "CREATED",
            summary: `Tratamiento de ${disease.trim()} con ${medication.trim()} (todo el palomar)`,
            relatedId: created.id,
            metadata: JSON.stringify({
              treatmentId: created.id,
              disease: disease.trim(),
              medication: medication.trim(),
            }),
          })),
        });
      } else if (pigeonIds) {
        await tx.pigeonProfileHistory.createMany({
          data: pigeonIds.map((pigeonId: string) => ({
            pigeonId,
            module: "TREATMENT",
            action: "CREATED",
            summary: `Tratamiento de ${disease.trim()} con ${medication.trim()}`,
            relatedId: created.id,
            metadata: JSON.stringify({
              treatmentId: created.id,
              disease: disease.trim(),
              medication: medication.trim(),
            }),
          })),
        });
      }

      return created;
    });
    // v4.25.0 (N-04): la cuota rechazó DENTRO de la tx (revertida,
    // cero filas ni planes) — devolver el 402 con code FREE_LIMIT_REACHED.
    if (quotaDenyTx) return quotaDenyTx;
    if (!treatment) {
      return NextResponse.json(
        { error: "No se pudo crear el tratamiento" },
        { status: 500 },
      );
    }

    // ============================================
    // Generar TreatmentPlan + Notification fuera de la transacción
    // (son inserts adicionales que no afectan la atomicidad del tratamiento)
    // ============================================
    try {
      await generateTreatmentPlans(
        treatment.id,
        user.id,
        start,
        end,
        medication.trim(),
        disease.trim(),
        frequency.trim(),
      );
    } catch (planError) {
      // Si fallan los planes, no falla la creación del tratamiento
      console.error(
        "Error generando TreatmentPlans (no bloqueante):",
        planError,
      );
    }

    return NextResponse.json(
      {
        ...treatment,
        startDate: treatment.startDate.toISOString(),
        endDate: treatment.endDate.toISOString(),
        // V5 Fase C (P2-2): respuesta con la retirada resuelta (días +
        // ventana) para que el formulario la confirme al usuario.
        withdrawalDays: withdrawal.withdrawalDays,
        withdrawalUntil: withdrawal.withdrawalUntil
          ? withdrawal.withdrawalUntil.toISOString()
          : null,
        createdAt: treatment.createdAt.toISOString(),
        updatedAt: treatment.updatedAt.toISOString(),
        pigeonCount: isAllLoft ? -1 : pigeonIds?.length || 0,
      },
      { status: 201 },
    );
  } catch (error) {
    // v4.3.1: duplicado detectado DENTRO de la transacción — aborta la
    // tx sin escrito parcial y se responde como 400 de validación
    if (error instanceof Error && error.message.startsWith("DUPLICATE:")) {
      return NextResponse.json(
        { error: error.message.slice("DUPLICATE:".length) },
        { status: 400 },
      );
    }
    console.error("Error al crear tratamiento:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al crear el tratamiento" },
      { status: 500 },
    );
  }
}
