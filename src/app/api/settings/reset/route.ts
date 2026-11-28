// ============================================
// API: /api/settings/reset - Borrar Todo el Palomar
// ============================================
// POST - Elimina los DATOS del palomar del usuario.
//
// ⚠️ ESTA OPERACIÓN ES IRREVERSIBLE ⚠️
// Se requiere el parámetro "confirm" con valor "RESET" en el cuerpo.
//
// v4.9.0 (PG-25, auditoría 2026-11-28): STEP-UP además del confirm
// textual — la operación destructiva exige un CÓDIGO DE UN SOLO USO
// (POST /api/settings/reset/challenge lo crea, la UI lo muestra y el
// usuario lo re-introduce). El confirm textual "RESET" se mantiene
// como segunda defensa, tal como recomienda la auditoría. Un token
// robado ya no basta: necesita presencia activa ante la pantalla.
//
// v4.3.10 (bug reportado por el dueño): ANTES borraba también la CUENTA
// y la LICENCIA. Ahora SOBREVIVEN:
//   - La cuenta (User): el re-login por telegramId / qvaPayUuid /
//     Google re-encuentra el mismo usuario (upsert por identidad).
//   - Las licencias premium activas CON su fecha de vencimiento.
//   - El tiempo de trial TRANSCURRIDO: el trial se computa desde
//     user.createdAt (license-guard) → borrar el palomar NO re-activa
//     el trial una y otra vez (anti-abuso pedido por el dueño).
// Se borra (en orden FK):
//   1. Historial de perfil de palomas
//   2. Planes de tratamiento y asociaciones
//   3. Capturas, transacciones, notificaciones
//   4. Reproducciones, tratamientos
//   5. Palomas
//   6. Listas configurables y estadísticas mensuales
//   7. Estado de sync offline y log de operaciones
//   8. Solicitudes de licencia pendientes/históricas y avisos
//   9. Perfil del PALOMAR (loftName/loftPhoto/location → null) y
//      tipsCompleted → false: vuelve a pasar el onboarding
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { verifyStepUpCode } from "@/lib/export-stepup";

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

    // ── v4.9.0 (PG-25): step-up con código de un solo uso ──
    const code = typeof body.code === "string" ? body.code : "";
    if (!code) {
      return NextResponse.json(
        {
          error:
            "Se requiere confirmación adicional: solicita el código en la pantalla de borrado y reintrodúcelo",
          code: "STEP_UP_REQUIRED",
        },
        { status: 401 },
      );
    }
    const verdict = await verifyStepUpCode(userId, "RESET", code);
    if (!verdict.ok) {
      const messages: Record<typeof verdict.reason, string> = {
        "no-challenge": "No hay código activo: pide uno nuevo en la pantalla de borrado",
        expired: "El código caducó (10 min): pide uno nuevo",
        "too-many": "Demasiados intentos fallidos: pide un código nuevo",
        mismatch: "Código incorrecto",
        "already-used": "Ese código ya se usó: pide uno nuevo",
        "store-error": "No se pudo verificar el código ahora mismo — inténtalo de nuevo",
      };
      return NextResponse.json(
        { error: messages[verdict.reason], code: "STEP_UP_" + verdict.reason.toUpperCase().replace(/-/g, "_") },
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

      // 3. Capturas, transacciones, notificaciones.
      //    v4.3.10: las LICENCIAS YA NO SE BORRAN — la premium activa
      //    sobrevive con su fecha de vencimiento (bug del dueño).
      await Promise.all([
        tx.capture.deleteMany({ where: { userId: user.id } }),
        tx.transaction.deleteMany({ where: { userId: user.id } }),
        tx.notification.deleteMany({ where: { userId: user.id } }),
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

      // 8. Solicitudes de licencia (histórico de aprobaciones/rechazos)
      //    y avisos de market. Las LICENCIAS en sí no se tocan (v4.3.10).
      await tx.licenseRequest.deleteMany({ where: { userId: user.id } });

      // 9. v4.3.10: el usuario SOBREVIVE — se conserva la cuenta, la
      //    licencia premium activa y el trial transcurrido (createdAt).
      //    Solo se limpia el PERFIL DEL PALOMAR: el usuario vuelve a
      //    pasar el onboarding (Configurar Palomar) al re-entrar.
      //    googleEmail/googleToken NO se tocan: la identidad de login
      //    de la web es el vínculo de Google y debe seguir operativa.
      await tx.user.update({
        where: { id: user.id },
        data: {
          loftName: null,
          loftPhoto: null,
          location: null,
          tipsCompleted: false,
        },
      });
    }); // fin de la transacción de reset

    return NextResponse.json({
      message:
        "Todos los datos del palomar han sido eliminados. Tu cuenta y tu licencia se han conservado.",
      resetUser: user.username,
    });
  } catch (error) {
    console.error("Error al reiniciar datos:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al reiniciar los datos" },
      { status: 500 },
    );
  }
}
