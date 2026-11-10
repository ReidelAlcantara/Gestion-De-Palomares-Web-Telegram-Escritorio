// ============================================
// API: /api/settings/reset - Reiniciar Todos los Datos
// ============================================
// POST - Elimina TODOS los datos del usuario.
//
// ⚠️ ESTA OPERACIÓN ES IRREVERSIBLE ⚠️
// Se requiere el parámetro "confirm" con valor "RESET" en el cuerpo.
// Elimina en orden correcto para respetar las restricciones FK:
//   1. Historial de perfil de palomas
//   2. Planes de tratamiento y asociaciones
//   3. Capturas, transacciones, notificaciones, licencias
//   4. Reproducciones, tratamientos
//   5. Palomas
//   6. Listas configurables
//   7. Estadísticas mensuales
//   8. Finalmente: el usuario
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireActiveLicense } from "@/lib/license-guard";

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

    // P0-C3 (auditoría 2026-11-10): el paywall también vive en el
    // servidor — escrituras solo con licencia Pro vigente o trial activo
    const licenseDeny = await requireActiveLicense(userId);
    if (licenseDeny) return licenseDeny;

    const body = await request.json();

    // Verificar confirmación
    if (!body.confirm || body.confirm !== "RESET") {
      return NextResponse.json(
        {
          error:
            'Se requiere confirmación. Envía { "confirm": "RESET" } en el cuerpo de la solicitud.',
        },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // ============================================
    // Eliminar datos en orden (respetando FK).
    // v4.2.0 (auditoría B15): todo en UNA transacción — un fallo
    // intermedio dejaba un reset parcial (datos borrados, usuario vivo).
    // ============================================
    await db.$transaction(async (tx) => {
      // 1. Historial de perfil (depende de palomas)
      await tx.pigeonProfileHistory.deleteMany({
        where: { pigeon: { userId: user.id } },
      });

      // 2. Planes de tratamiento y asociaciones
      await tx.treatmentPlan.deleteMany({
        where: { treatment: { userId: user.id } },
      });
      await tx.treatmentPigeon.deleteMany({
        where: { treatment: { userId: user.id } },
      });

      // 3. Capturas, transacciones, notificaciones, licencias
      await Promise.all([
        tx.capture.deleteMany({ where: { userId: user.id } }),
        tx.transaction.deleteMany({ where: { userId: user.id } }),
        tx.notification.deleteMany({ where: { userId: user.id } }),
        tx.license.deleteMany({ where: { userId: user.id } }),
      ]);

      // 4. Reproducciones y tratamientos
      await Promise.all([
        tx.breeding.deleteMany({ where: { userId: user.id } }),
        tx.treatment.deleteMany({ where: { userId: user.id } }),
      ]);

      // 5. Palomas
      await tx.pigeon.deleteMany({ where: { userId: user.id } });

      // 6. Listas configurables y estadísticas mensuales
      await Promise.all([
        tx.configurableList.deleteMany({ where: { userId: user.id } }),
        tx.monthlyStatistics.deleteMany({ where: { userId: user.id } }),
      ]);

      // 7. Estado de sync offline y log de operaciones (v3.8.0, sin FK a users)
      await Promise.all([
        tx.syncState.deleteMany({ where: { userId: user.id } }),
        tx.syncOpLog.deleteMany({ where: { userId: user.id } }),
      ]);

      // 8. Eliminar el usuario
      await tx.user.delete({ where: { id: user.id } });
    }); // fin de la transacción de reset

    return NextResponse.json({
      message:
        "Todos los datos han sido eliminados exitosamente. La aplicación ha sido reiniciada a su estado inicial.",
      deletedUser: user.username,
    });
  } catch (error) {
    console.error("Error al reiniciar datos:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al reiniciar los datos" },
      { status: 500 },
    );
  }
}
