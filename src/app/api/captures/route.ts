// ============================================
// API: /api/captures - Lista y Creación de Capturas
// ============================================
// GET  - Listar capturas con filtros.
//        Incluye la paloma captora y datos completos.
//        Ordenado por fecha de captura descendente.
// POST - Crear nueva captura.
//        Auto-crea una paloma con rol CAPTURA en el palomar.
//        Registra historial para la nueva paloma y la captora.
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from "@/lib/freemium";
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from "@/lib/pagination";
// V5 Fase A (P8-1, roles del palomar): el cuidador invitado LEE el
// palomar del dueño y REGISTRA capturas desde aquí. resolveLoftAccess
// decide a nombre de quién filtra cada query (dueño o dueño-ajeno) —
// sin header de contexto el comportamiento es EXACTAMENTE el de la
// v4 (cero regresión para las cuentas de producción).
import { resolveLoftAccess, canCreateCapture } from "@/lib/loft-team";
import { sendGeneralNotification } from "@/lib/notifications";
// V5 Fase D (P3): validación de la jornada (roundId) y del clima pro —
// la dirección del viento contra la lista cerrada del motor de velocidad.
import { isValidWindDirection } from "@/lib/speed";

// ============================================
// GET /api/captures - Listar todas las capturas
// Parámetros de query opcionales:
//   - search: texto para buscar por nombre de capturada o anilla
//   - capturerId: ID de la paloma captora para filtrar
//   - weather: condiciones climáticas exactas
//   - from: fecha inicio (ISO string)
//   - to: fecha fin (ISO string)
// ============================================
export async function GET(request: NextRequest) {
  try {
    // V5 Fase A (P8-1): la sesión autentica y el contexto de palomar
    // decide CONTRA QUIÉN se filtra: el dueño ve sus capturas (como
    // siempre) y el cuidador invitado ve las del dueño (lectura
    // permitida por canReadLoftData — implícita en el GET de capturas,
    // primer módulo habilitado para el modo cuidador).
    const access = await resolveLoftAccess(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!access.ok) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: access.status },
      );
    }

    const { searchParams } = new URL(request.url);
    const search = searchParams.get("search");
    const capturerId = searchParams.get("capturerId");
    const weather = searchParams.get("weather");
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    // Construir cláusula WHERE dinámica
    const where: Record<string, unknown> = {
      userId: access.userId, // filtro estricto por el DUEÑO de los datos (Fase 0 + V5 P8-1)
      deletedAt: null, // soft delete (v3.8.0): excluir tumbas
    };

    if (search && search.trim()) {
      // Búsqueda por nombre de la capturada o número de anilla
      where.OR = [
        { capturedName: { contains: search, mode: 'insensitive'  } },
        { ringNumber: { contains: search, mode: 'insensitive'  } },
      ];
    }

    if (capturerId) {
      where.capturerPigeonId = capturerId;
    }

    if (weather) {
      where.weatherConditions = weather;
    }

    // Filtro por rango de fechas
    if (from || to) {
      where.captureDate = {};
      if (from) {
        (where.captureDate as Record<string, unknown>).gte = new Date(from);
      }
      if (to) {
        (where.captureDate as Record<string, unknown>).lte = new Date(to);
      }
    }

    // Sprint 4 (auditoría 2026-11-14): paginación limit/offset/cursor.
    // Fase 3 (PG-21): defaultLimit — sin ?limit la ruta responde 100
    // filas + x-next-cursor; el conjunto completo lo reconstruye el
    // cliente por páginas (fetchAllPages) alimentando el espejo
    const pagination = parseListPagination(searchParams, {
      defaultLimit: DEFAULT_LIST_LIMIT,
    });
    if (!pagination.ok) {
      return NextResponse.json({ error: pagination.error }, { status: 400 });
    }

    // Fase 3 (PG-21): keyset por (captureDate, id) — entra como AND
    // para no pisar el OR del search ni el rango from/to de arriba
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, "captureDate"),
      ];
    }

    const captures = await db.capture.findMany({
      where,
      include: {
        capturerPigeon: {
          select: {
            id: true,
            name: true,
            color: true,
            role: true,
            sex: true,
            photo: true,
            status: true,
          },
        },
      },
      // Orden estable (Fase 3): captureDate desc + id desc — el cursor
      // keyset lo exige (misma ordenación observable que antes)
      orderBy: [{ captureDate: "desc" }, { id: "desc" }],
      take: pagination.take,
      skip: pagination.skip,
    });

    // Fase 3 (PG-21): header x-next-cursor cuando la página salió llena
    const nextCursor = buildNextListCursor(captures, pagination.take, "captureDate");
    const response = NextResponse.json(captures);
    if (nextCursor) {
      response.headers.set("x-next-cursor", nextCursor);
    }
    return response;
  } catch (error) {
    console.error("Error al listar capturas:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener las capturas" },
      { status: 500 },
    );
  }
}

// ============================================
// POST /api/captures - Crear nueva captura
// Campos requeridos en el body:
//   - capturerPigeonId: ID de la paloma que capturó (string)
//   - capturedName: nombre de la paloma capturada (string)
//   - capturedColor: color de la paloma capturada (string)
//   - capturedSex: sexo 'MALE' | 'FEMALE' | 'UNDEFINED' (string)
//   - captureDate: fecha de la captura (ISO string)
//
// Campos opcionales:
//   - ringNumber: número de anilla
//   - capturedBreed: raza de la capturada
//   - captureTime: hora de la captura (HH:mm)
//   - weatherConditions: condiciones climáticas
//   - observations: observaciones
//   V5 Fase D (P3) — campos NUEVOS aditivos (todos opcionales):
//   - roundId: jornada en la que se registró (FK del usuario)
//   - rival: rival presente en la captura (opt-in, texto)
//   - windDirection: N|NE|E|SE|S|SO|O|NO — windSpeedKmh / temperatureC
//
// Lógica:
//   1. Crear registro Capture
//   2. Auto-crear paloma con rol='Captura'
//   3. Crear PigeonProfileHistory para la nueva paloma
//   4. Crear PigeonProfileHistory para la paloma captora
// ============================================
export async function POST(request: NextRequest) {
  try {
    // SEGURIDAD: autenticación y licencia ANTES de tocar el
    // body — un llamador sin sesión recibe 401 fail-fast y no
    // feedback de validación (mismo orden que los GET)
    // V5 Fase A (P8-1): resolveLoftAccess decide a nombre de qué
    // palomar se registra: dueño (v4 clásico) o cuidador invitado
    // (el registro cae en el palomar del dueño, con SU plan).
    const access = await resolveLoftAccess(request);

    // Rechazar si no hay autenticación válida
    if (!access.ok) {
      return NextResponse.json({ error: "Unauthorized" }, { status: access.status });
    }

    // P8-1: el cuidador puede REGISTRAR capturas (permiso explícito de
    // la matriz loft-team.ts — borrar/editar sigue siendo solo del
    // dueño en las demás rutas, que no leen el header de contexto).
    if (!canCreateCapture(access.role)) {
      return NextResponse.json(
        { error: "Tu rol no permite registrar capturas" },
        { status: 403 },
      );
    }

    // v4.7.0 (freemium real): la creación respeta los límites del
    // plan Free (8 palomas, 2 reproducciones, ...); el plan Pro es
    // ilimitado. Editar y borrar es siempre libre.
    // v4.25.0 (auditoría 4.24.0, N-04): fast-fail amable; la reserva
    // REAL corre dentro de la transacción de creación bajo el candado
    // por usuario (antes: count y create sueltos → TOCTOU con dos POST
    // concurrentes). Se reserva SOLO el cupo de captura, igual que el
    // camino de sync (la paloma auto-creada es parte del efecto de la
    // captura, paridad REST/sync).
    // V5 Fase A (P8-1): el cupo que manda es el del DUEÑO del palomar
    // (access.userId): el cuidador Free registra sobre un palomar Pro
    // sin fricción (la función es Pro por el DUEÑO que invita).
    const quotaDeny = await requireFreeTierQuota(access.userId, 'capture');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();

    // Validar campos requeridos
    const {
      capturerPigeonId,
      capturedName,
      capturedColor,
      capturedSex,
      captureDate,
    } = body;

    if (!capturerPigeonId) {
      return NextResponse.json(
        { error: "Debes seleccionar la paloma captora" },
        { status: 400 },
      );
    }
    if (!capturedName || !capturedName.trim()) {
      return NextResponse.json(
        { error: "El nombre de la paloma capturada es obligatorio" },
        { status: 400 },
      );
    }
    if (!capturedColor || !capturedColor.trim()) {
      return NextResponse.json(
        { error: "El color de la paloma capturada es obligatorio" },
        { status: 400 },
      );
    }
    if (
      !capturedSex ||
      !["MALE", "FEMALE", "UNDEFINED"].includes(capturedSex)
    ) {
      return NextResponse.json(
        { error: "El sexo debe ser MALE, FEMALE o UNDEFINED" },
        { status: 400 },
      );
    }
    if (!captureDate) {
      return NextResponse.json(
        { error: "La fecha de captura es obligatoria" },
        { status: 400 },
      );
    }

    // Verificar que la paloma captora existe y pertenece al palomar
    // objetivo (V5 Fase A: del DUEÑO — el cuidador solo puede señalar
    // captoras del palomar donde está invitado)
    const capturerPigeon = await db.pigeon.findUnique({
      where: { id: capturerPigeonId },
    });

    if (!capturerPigeon || capturerPigeon.userId !== access.userId) {
      return NextResponse.json(
        { error: "La paloma captora no existe o no tienes permiso" },
        { status: 404 },
      );
    }

    // Buscar el usuario DUEÑO del palomar objetivo
    const user = await db.user.findUnique({ where: { id: access.userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Parsear la fecha de captura
    const captureDateParsed = new Date(captureDate);

    // ============================================
    // V5 Fase D (P3): campos aditivos de jornada/rival/clima pro.
    // Validación ANTES de la transacción (fail-fast, mismo orden de
    // la validación clásica): jornada del usuario, dirección del
    // viento de la lista cerrada y hora HH:mm (el motor de velocidad
    // es el validador compartido con el camino offline).
    // ============================================
    let roundId: string | null = null;
    if (body.roundId !== undefined && body.roundId !== null && String(body.roundId) !== "") {
      const round = await db.round.findFirst({
        where: { id: String(body.roundId), userId: access.userId, deletedAt: null },
        select: { id: true },
      });
      if (!round) {
        return NextResponse.json(
          { error: "La jornada indicada no existe o no es tuya" },
          { status: 404 },
        );
      }
      roundId = round.id;
    }
    const rival =
      typeof body.rival === "string" && body.rival.trim()
        ? body.rival.trim().slice(0, 80)
        : null;
    const windDirection =
      body.windDirection !== undefined && body.windDirection !== null && String(body.windDirection) !== ""
        ? String(body.windDirection)
        : null;
    if (windDirection !== null && !isValidWindDirection(windDirection)) {
      return NextResponse.json(
        { error: "La dirección del viento debe ser N, NE, E, SE, S, SO, O o NO" },
        { status: 400 },
      );
    }
    const windSpeedKmh =
      body.windSpeedKmh !== undefined && body.windSpeedKmh !== null
        ? Math.round(Number(body.windSpeedKmh))
        : null;
    if (windSpeedKmh !== null && (!Number.isFinite(windSpeedKmh) || windSpeedKmh < 0 || windSpeedKmh > 200)) {
      return NextResponse.json(
        { error: "La velocidad del viento debe estar entre 0 y 200 km/h" },
        { status: 400 },
      );
    }
    const temperatureC =
      body.temperatureC !== undefined && body.temperatureC !== null
        ? Math.round(Number(body.temperatureC))
        : null;
    if (temperatureC !== null && (!Number.isFinite(temperatureC) || temperatureC < -50 || temperatureC > 60)) {
      return NextResponse.json(
        { error: "La temperatura debe estar entre -50 y 60 °C" },
        { status: 400 },
      );
    }

    // v4.25.0 (N-04): captura + paloma capturada + DOS historiales en
    // UNA transacción con el candado de cuota del usuario y la reserva
    // DENTRO. Antes los 4 writes corrían sueltos: un fallo a mitad
    // dejaba captura sin paloma (o historiales huérfanos), y el conteo
    // de cuota tenía ventana de carrera frente a POST/sync concurrentes.
    let quotaDenyTx: NextResponse | null = null;
    const created = await db.$transaction(async (tx) => {
      // V5 Fase A (P8-1): candado y reserva contra el DUEÑO del palomar
      // (access.userId) — el cuidador consume el plan de quien lo invitó.
      await acquireUserQuotaLock(tx, access.userId);
      const deny = await reserveFreeTierQuotaInTx(tx, access.userId, 'capture');
      if (deny) {
        quotaDenyTx = deny;
        return null;
      }

      // 1. Crear el registro de captura
      const captureRow = await tx.capture.create({
        data: {
          userId: user.id,
          capturerPigeonId,
          capturedName: capturedName.trim(),
          ringNumber: body.ringNumber?.trim() || null,
          capturedColor: capturedColor.trim(),
          capturedSex,
          capturedBreed: body.capturedBreed?.trim() || null,
          captureDate: captureDateParsed,
          captureTime: body.captureTime || null,
          weatherConditions: body.weatherConditions || null,
          observations: body.observations?.trim() || null,
          // V5 Fase D (P3): jornada + rival + clima pro (aditivos)
          roundId,
          rival,
          windDirection,
          windSpeedKmh,
          temperatureC,
        },
      });

      // 2. Auto-crear la paloma capturada con rol 'Captura'
      const newPigeonRow = await tx.pigeon.create({
        data: {
          userId: user.id,
          name: capturedName.trim(),
          color: capturedColor.trim(),
          breed: body.capturedBreed?.trim() || null,
          sex: capturedSex,
          role: "CAPTURE",
          birthDate: null, // Las palomas capturadas tienen fecha de nacimiento desconocida (evita edad incorrecta)
          status: "ACTIVE",
          // No hay restricciones de edición por edad para palomas capturadas
          // ya que no son pichones nacidos en el palomar
        },
      });

      // 3. Crear PigeonProfileHistory para la nueva paloma capturada
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: newPigeonRow.id,
          module: "CAPTURE",
          action: "CREATED",
          summary: `Paloma "${newPigeonRow.name}" capturada por "${capturerPigeon.name}" el ${captureDateParsed.toLocaleDateString("es-ES")}`,
          metadata: JSON.stringify({
            captureId: captureRow.id,
            capturedBy: capturerPigeon.name,
            capturedColor: capturedColor.trim(),
            capturedSex,
            ringNumber: body.ringNumber?.trim() || null,
            weatherConditions: body.weatherConditions || null,
          }),
          relatedId: captureRow.id,
        },
      });

      // 4. Crear PigeonProfileHistory para la paloma captora
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: capturerPigeonId,
          module: "CAPTURE",
          action: "CREATED",
          summary: `Capturó a "${capturedName.trim()}" el ${captureDateParsed.toLocaleDateString("es-ES")}`,
          metadata: JSON.stringify({
            captureId: captureRow.id,
            capturedName: capturedName.trim(),
            capturedColor: capturedColor.trim(),
            capturedSex,
          }),
          relatedId: captureRow.id,
        },
      });

      return { capture: captureRow, newPigeon: newPigeonRow };
    });
    if (quotaDenyTx) return quotaDenyTx;
    // Defensivo (tipado): solo null cuando la cuota rechazó (arriba)
    if (!created) {
      return NextResponse.json(
        { error: "No se pudo crear la captura" },
        { status: 500 },
      );
    }
    const capture = created.capture;
    const newPigeon = created.newPigeon;

    // ============================================
    // V5 Fase A (P8-1): si un CUIDADOR registró esta captura, el dueño
    // se entera en su bandeja (criterio de salida de la fase: «cuidador
    // registra y el dueño las ve»). La notificación GENERAL entra como
    // PENDING y el procesador de notificaciones vigente la lleva al bot
    // — mismo canal que cría/tratamientos, sin rutas nuevas.
    // ============================================
    if (access.role === 'CAREGIVER') {
      const caregiver = await db.user.findUnique({
        where: { id: access.actorUserId },
        select: { username: true },
      });
      await sendGeneralNotification(
        access.userId,
        "Tu cuidador registró una captura",
        `${caregiver?.username ?? 'Tu cuidador'} registró la captura de "${capturedName.trim()}" con "${capturerPigeon.name}" el ${captureDateParsed.toLocaleDateString("es-ES")}`,
        undefined,
        capture.id,
      ).catch((error) => {
        // Best-effort: la captura YA está guardada; una notificación
        // caída no debe fallar el 201 al cuidador (queda en logs).
        console.error('[LOFT-TEAM] Notificación al dueño falló:', error);
      });
    }

    return NextResponse.json(
      {
        ...capture,
        captureDate: capture.captureDate.toISOString(),
        createdAt: capture.createdAt.toISOString(),
        updatedAt: capture.updatedAt.toISOString(),
        // Incluir la paloma capturada creada para referencia
        capturedPigeonId: newPigeon.id,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error al crear captura:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al crear la captura" },
      { status: 500 },
    );
  }
}
