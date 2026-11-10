// ============================================
// API: /api/breedings/[id]/state - Transición de Estado de Reproducción
// ============================================
// PATCH - Transicionar el estado de una reproducción.
//
// Transiciones válidas:
//   CROSS_REGISTERED → EGGS_LAID
//   EGGS_LAID → INCUBATING
//   INCUBATING → CHICKS_BORN
//   CHICKS_BORN → COMPLETED
//   Cualquier estado activo → FAILED
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireActiveLicense } from "@/lib/license-guard";
import { generateBreedingNotifications } from "@/lib/notifications";

// ============================================
// Mapa de transiciones válidas de estado
// ============================================
const VALID_TRANSITIONS: Record<string, string[]> = {
  CROSS_REGISTERED: ["EGGS_LAID", "FAILED"],
  EGGS_LAID: ["INCUBATING", "FAILED"],
  INCUBATING: ["CHICKS_BORN", "FAILED"],
  CHICKS_BORN: ["COMPLETED", "FAILED"],
};

// ============================================
// Etiquetas en español para cada estado
// ============================================
const STATE_LABELS: Record<string, string> = {
  CROSS_REGISTERED: "Cruce Registrado",
  EGGS_LAID: "Huevos Puestos",
  INCUBATING: "Incubando",
  CHICKS_BORN: "Pichones Nacidos",
  COMPLETED: "Completada",
  FAILED: "Fallida",
};

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    // SEGURIDAD: autenticación y licencia ANTES de tocar el
    // body — un llamador sin sesión recibe 401 fail-fast y no
    // feedback de validación (mismo orden que los GET)
    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!userId) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: 401 },
      );
    }

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const { id } = await params;
    const body = await request.json();
    const { state: newState } = body;

    if (!newState || !STATE_LABELS[newState]) {
      return NextResponse.json(
        {
          error: `Estado inválido. Estados válidos: ${Object.keys(STATE_LABELS).join(", ")}`,
        },
        { status: 400 },
      );
    }

    // Verificar que la reproducción existe y pertenece al usuario
    const breeding = await db.breeding.findUnique({ where: { id } });
    if (!breeding || breeding.userId !== userId) {
      return NextResponse.json(
        { error: "Reproducción no encontrada o no tienes permiso" },
        { status: 404 },
      );
    }

    // Verificar que la transición es válida
    const currentState = breeding.state;
    const allowedTransitions = VALID_TRANSITIONS[currentState];

    if (!allowedTransitions || !allowedTransitions.includes(newState)) {
      return NextResponse.json(
        {
          error: `No se puede transicionar de "${STATE_LABELS[currentState]}" a "${STATE_LABELS[newState]}". Transiciones permitidas: ${allowedTransitions?.map((s) => STATE_LABELS[s]).join(", ") || "ninguna (estado terminal)"}`,
        },
        { status: 400 },
      );
    }

    // Datos de actualización
    const updateData: Record<string, unknown> = { state: newState };

    // Si la transición es a FAILED, guardar motivo si se proporciona
    if (newState === "FAILED") {
      updateData.failedReason =
        body.failedReason?.trim() ||
        "Reproducción marcada como fallida por el usuario";
    }

    // Si la transición es a COMPLETED, registrar en historiales
    if (newState === "COMPLETED") {
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: breeding.maleId,
          module: "BREEDING",
          action: "UPDATED",
          summary: `Reproducción completada exitosamente`,
          relatedId: id,
        },
      });
      await db.pigeonProfileHistory.create({
        data: {
          pigeonId: breeding.femaleId,
          module: "BREEDING",
          action: "UPDATED",
          summary: `Reproducción completada exitosamente`,
          relatedId: id,
        },
      });
    }

    // Actualizar estado
    const updated = await db.breeding.update({
      where: { id },
      data: updateData,
    });

    // ============================================
    // Generar notificaciones para eventos clave
    // (no bloqueantes: si fallan, la transición de estado ya se completó)
    // ============================================
    try {
      if (userId) {
        // Cargar nombres de macho y hembra para los mensajes
        const male = await db.pigeon.findUnique({
          where: { id: breeding.maleId },
          select: { name: true },
        });
        const female = await db.pigeon.findUnique({
          where: { id: breeding.femaleId },
          select: { name: true },
        });

        if (male && female) {
          // EGGS_LAID: notificar registro de huevos
          if (newState === "EGGS_LAID") {
            const eggNumber = breeding.secondEggDate ? 2 : 1;
            await generateBreedingNotifications(id, userId, "EGG_LAID", {
              maleName: male.name,
              femaleName: female.name,
              eggNumber: eggNumber as 1 | 2,
            });
          }

          // INCUBATING: programar notificación de eclosión esperada
          if (newState === "INCUBATING" && breeding.expectedHatchDate) {
            await generateBreedingNotifications(id, userId, "HATCH_EXPECTED", {
              maleName: male.name,
              femaleName: female.name,
              expectedHatchDate: breeding.expectedHatchDate,
            });
          }

          // CHICKS_BORN: notificación inmediata de nacimiento
          if (newState === "CHICKS_BORN") {
            await db.notification.create({
              data: {
                userId,
                type: "BREEDING_HATCH",
                title: `🐣 ¡Pichones nacidos! ${male.name} × ${female.name}`,
                body: `Los pichones de esta reproducción han nacido. Recuerda registrarlos en el sistema.`,
                actionUrl: `/breeding/${id}`,
                relatedId: id,
                scheduledAt: new Date(),
                status: "PENDING",
              },
            });
          }

          // COMPLETED: notificación de cierre exitoso
          if (newState === "COMPLETED") {
            await db.notification.create({
              data: {
                userId,
                type: "BREEDING_COMPLETE",
                title: `✅ Reproducción completada: ${male.name} × ${female.name}`,
                body: `La reproducción ha finalizado exitosamente.`,
                actionUrl: `/breeding/${id}`,
                relatedId: id,
                scheduledAt: new Date(),
                status: "PENDING",
              },
            });
          }
        }
      }
    } catch (notifError) {
      console.error(
        "Error generando notificaciones de reproducción (no bloqueante):",
        notifError,
      );
    }

    return NextResponse.json({
      id: updated.id,
      state: updated.state,
      previousState: currentState,
      stateLabel: STATE_LABELS[newState],
      message: `Estado cambiado de "${STATE_LABELS[currentState]}" a "${STATE_LABELS[newState]}"`,
    });
  } catch (error) {
    console.error("Error al cambiar estado de reproducción:", error);
    return NextResponse.json(
      { error: "Error interno del servidor" },
      { status: 500 },
    );
  }
}
