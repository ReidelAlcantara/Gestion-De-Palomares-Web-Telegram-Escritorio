// ============================================
// API: /api/breedings - Lista y Creación de Reproducciones
// ============================================
// GET  - Listar reproducciones con filtros (state, search).
//        Incluye relaciones: male, female, fosterMale, fosterFemale, chicks.
// POST - Crear reproducción con validaciones de negocio:
//        - Macho debe ser MALE, hembra debe ser FEMALE
//        - Ninguno puede estar en otra reproducción activa
//        - Si usa corredores: no pueden ser los padres biológicos
//        - Si usa corredores: padres biológicos quedan libres
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from "@/lib/freemium";
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from "@/lib/pagination";
import { BreedingState } from "@/generated/prisma/client";

// ============================================
// Estados de reproducción activa (no terminada)
// ============================================
const ACTIVE_STATES: BreedingState[] = [
  "CROSS_REGISTERED",
  "EGGS_LAID",
  "INCUBATING",
  "CHICKS_BORN",
];

// ============================================
// GET /api/breedings - Listar reproducciones
// Parámetros de query opcionales:
//   - state: estado exacto para filtrar
//   - search: texto para buscar por nombre de macho/hembra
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
    const state = searchParams.get("state");
    const search = searchParams.get("search");

    // Construir cláusula WHERE dinámica
    const where: Record<string, unknown> = {
      userId, // filtro estricto por usuario (Fase 0)
      // v4.2.0 (auditoría A3): ídem tratamientos — respetar las tumbas
      // del sync (sin esto las reproducciones borradas reaparecían)
      deletedAt: null,
    };

    if (state) {
      where.state = state;
    }

    // Búsqueda por nombre del macho o la hembra
    // v4.3.13 (P1-08, verificación externa 2026-11-24): mode insensitive
    // (pigeons/captures/transactions ya lo tenían)
    if (search && search.trim()) {
      where.OR = [
        { male: { name: { contains: search.trim(), mode: 'insensitive' } } },
        { female: { name: { contains: search.trim(), mode: 'insensitive' } } },
      ];
    }

    // Consultar reproducciones con todas sus relaciones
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
    // no pisar el OR del search de macho/hembra
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, "createdAt"),
      ];
    }

    const breedings = await db.breeding.findMany({
      where,
      include: {
        male: {
          select: { id: true, name: true, color: true, sex: true, role: true },
        },
        female: {
          select: { id: true, name: true, color: true, sex: true, role: true },
        },
        fosterMale: {
          select: { id: true, name: true, color: true, sex: true, role: true },
        },
        fosterFemale: {
          select: { id: true, name: true, color: true, sex: true, role: true },
        },
        chicks: {
          select: {
            id: true,
            name: true,
            color: true,
            sex: true,
            role: true,
            birthDate: true,
            status: true,
          },
          orderBy: { createdAt: "desc" },
        },
      },
      // Orden estable (Fase 3): createdAt desc + id desc (keyset)
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pagination.take,
      skip: pagination.skip,
    });

    // Mapear resultados con fechas serializadas y conteo de pichones
    const result = breedings.map((b) => ({
      id: b.id,
      maleId: b.maleId,
      femaleId: b.femaleId,
      firstEggDate: b.firstEggDate?.toISOString() ?? null,
      secondEggDate: b.secondEggDate?.toISOString() ?? null,
      expectedHatchDate: b.expectedHatchDate?.toISOString() ?? null,
      useFosters: b.useFosters,
      fosterMaleId: b.fosterMaleId,
      fosterFemaleId: b.fosterFemaleId,
      state: b.state,
      notes: b.notes,
      failedReason: b.failedReason,
      createdAt: b.createdAt.toISOString(),
      updatedAt: b.updatedAt.toISOString(),
      male: b.male,
      female: b.female,
      fosterMale: b.fosterMale,
      fosterFemale: b.fosterFemale,
      chickCount: b.chicks.length,
      chicks: b.chicks.map((c) => ({
        ...c,
        birthDate: c.birthDate?.toISOString() ?? null,
      })),
    }));

    return NextResponse.json(result);
  } catch (error) {
    console.error("Error al listar reproducciones:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener reproducciones" },
      { status: 500 },
    );
  }
}

// ============================================
// POST /api/breedings - Crear nueva reproducción
// Campos requeridos en el body:
//   - maleId: ID del paloma macho (debe ser MALE)
//   - femaleId: ID de la paloma hembra (debe ser FEMALE)
//
// Campos opcionales:
//   - firstEggDate: fecha del primer huevo (ISO string)
//   - secondEggDate: fecha del segundo huevo (ISO string)
//   - useFosters: boolean para usar corredores
//   - fosterMaleId: ID del macho corredor
//   - fosterFemaleId: ID de la hembra corredora
//   - notes: observaciones
//
// Reglas de validación:
//   1. Macho debe ser MALE, hembra FEMALE
//   2. Ninguno puede estar en reproducción activa
//   3. Corredores no pueden ser los padres biológicos
//   4. Si usa corredores, se calcula fecha esperada de eclosión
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
    const quotaDeny = await requireFreeTierQuota(userId, 'breeding');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();
    const {
      maleId,
      femaleId,
      firstEggDate,
      secondEggDate,
      useFosters,
      fosterMaleId,
      fosterFemaleId,
      notes,
    } = body;

    // Validar campos requeridos
    if (!maleId || !femaleId) {
      return NextResponse.json(
        { error: "El macho y la hembra son obligatorios" },
        { status: 400 },
      );
    }

    if (maleId === femaleId) {
      return NextResponse.json(
        { error: "El macho y la hembra no pueden ser la misma paloma" },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Verificar que macho y hembra existen y pertenecen al usuario
    const male = await db.pigeon.findUnique({ where: { id: maleId } });
    const female = await db.pigeon.findUnique({ where: { id: femaleId } });

    if (!male || male.userId !== userId) {
      return NextResponse.json(
        { error: "No se encontró la paloma macho o no tienes permiso" },
        { status: 404 },
      );
    }
    if (!female || female.userId !== userId) {
      return NextResponse.json(
        { error: "No se encontró la paloma hembra o no tienes permiso" },
        { status: 404 },
      );
    }

    if (male.sex !== "MALE") {
      return NextResponse.json(
        { error: "La paloma seleccionada como macho no es macho" },
        { status: 400 },
      );
    }
    if (female.sex !== "FEMALE") {
      return NextResponse.json(
        { error: "La paloma seleccionada como hembra no es hembra" },
        { status: 400 },
      );
    }
    if (male.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "La paloma macho no está activa" },
        { status: 400 },
      );
    }
    if (female.status !== "ACTIVE") {
      return NextResponse.json(
        { error: "La paloma hembra no está activa" },
        { status: 400 },
      );
    }

    // Verificar que macho no esté en otra reproducción activa
    const maleActiveBreeding = await db.breeding.findFirst({
      where: {
        deletedAt: null,
        userId, // filtro estricto por usuario (Fase 0)
        maleId,
        state: { in: ACTIVE_STATES },
      },
    });
    if (maleActiveBreeding) {
      return NextResponse.json(
        { error: `"${male.name}" ya está en una reproducción activa` },
        { status: 400 },
      );
    }

    // Verificar que hembra no esté en otra reproducción activa
    const femaleActiveBreeding = await db.breeding.findFirst({
      where: {
        deletedAt: null,
        userId, // filtro estricto por usuario (Fase 0)
        femaleId,
        state: { in: ACTIVE_STATES },
      },
    });
    if (femaleActiveBreeding) {
      return NextResponse.json(
        { error: `"${female.name}" ya está en una reproducción activa` },
        { status: 400 },
      );
    }

    // Validar corredores si se usan
    if (useFosters) {
      // Los corredores no pueden ser los padres biológicos
      if (fosterMaleId && fosterMaleId === maleId) {
        return NextResponse.json(
          { error: "El macho corredor no puede ser el padre biológico" },
          { status: 400 },
        );
      }
      if (fosterFemaleId && fosterFemaleId === femaleId) {
        return NextResponse.json(
          { error: "La hembra corredora no puede ser la madre biológica" },
          { status: 400 },
        );
      }
      if (fosterMaleId && fosterMaleId === fosterFemaleId) {
        return NextResponse.json(
          {
            error:
              "El macho y la hembra corredores no pueden ser la misma paloma",
          },
          { status: 400 },
        );
      }

      // Verificar que los corredores existen y están activos (y pertenecen al usuario)
      if (fosterMaleId) {
        const fm = await db.pigeon.findUnique({ where: { id: fosterMaleId } });
        if (!fm || fm.userId !== userId)
          return NextResponse.json(
            { error: "No se encontró el macho corredor o no tienes permiso" },
            { status: 404 },
          );
        if (fm.status !== "ACTIVE")
          return NextResponse.json(
            { error: "El macho corredor no está activo" },
            { status: 400 },
          );

        // Verificar que no esté en otra reproducción activa como corredor o reproductor
        const fmActive = await db.breeding.findFirst({
          where: {
            deletedAt: null,
            state: { in: ACTIVE_STATES },
            OR: [
              { maleId: fosterMaleId },
              { femaleId: fosterMaleId },
              { fosterMaleId: fosterMaleId },
              { fosterFemaleId: fosterMaleId },
            ],
          },
        });
        if (fmActive) {
          return NextResponse.json(
            { error: `"${fm.name}" ya está ocupada en otra reproducción` },
            { status: 400 },
          );
        }
      }

      if (fosterFemaleId) {
        const ff = await db.pigeon.findUnique({
          where: { id: fosterFemaleId },
        });
        // v4.2.0 (auditoría M6): ownership de la hembra corredora (el
        // macho corredor ya se verificaba — la hembra no)
        if (!ff || ff.userId !== userId)
          return NextResponse.json(
            { error: "No se encontró la hembra corredora o no tienes permiso" },
            { status: 404 },
          );
        if (ff.status !== "ACTIVE")
          return NextResponse.json(
            { error: "La hembra corredora no está activa" },
            { status: 400 },
          );

        const ffActive = await db.breeding.findFirst({
          where: {
            deletedAt: null,
            state: { in: ACTIVE_STATES },
            OR: [
              { maleId: fosterFemaleId },
              { femaleId: fosterFemaleId },
              { fosterMaleId: fosterFemaleId },
              { fosterFemaleId: fosterFemaleId },
            ],
          },
        });
        if (ffActive) {
          return NextResponse.json(
            { error: `"${ff.name}" ya está ocupada en otra reproducción` },
            { status: 400 },
          );
        }
      }
    }

    // Calcular fecha esperada de eclosión si hay segundo huevo
    let expectedHatchDate: Date | null = null;
    if (secondEggDate) {
      const secondEgg = new Date(secondEggDate);
      // Eclosión esperada: segundo huevo + 17 días
      expectedHatchDate = new Date(
        secondEgg.getTime() + 17 * 24 * 60 * 60 * 1000,
      );
    }

    // Determinar estado inicial: si ya tiene huevos, EGGS_LAID; si no, CROSS_REGISTERED
    const initialState =
      firstEggDate || secondEggDate ? "EGGS_LAID" : "CROSS_REGISTERED";

    // ============================================
    // Crear la reproducción + historiales en una transacción
    // ============================================
    // v4.25.0 (auditoría 4.24.0, N-04): el candado de cuota y la
    // reserva corren DENTRO de la transacción — antes el conteo del
    // fast-fail y el create corrían en operaciones separadas (TOCTOU
    // frente a POST/sync concurrentes del mismo usuario).
    let quotaDenyTx: NextResponse | null = null;
    const breeding = await db.$transaction(async (tx) => {
      await acquireUserQuotaLock(tx, userId);
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'breeding');
      if (deny) {
        quotaDenyTx = deny;
        return null;
      }
      const created = await tx.breeding.create({
        data: {
          userId: user.id,
          maleId,
          femaleId,
          firstEggDate: firstEggDate ? new Date(firstEggDate) : null,
          secondEggDate: secondEggDate ? new Date(secondEggDate) : null,
          expectedHatchDate,
          useFosters: !!useFosters,
          fosterMaleId: useFosters ? fosterMaleId || null : null,
          fosterFemaleId: useFosters ? fosterFemaleId || null : null,
          state: initialState,
          notes: notes?.trim() || null,
        },
      });

      // Registrar en el historial de perfil de macho y hembra
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: maleId,
          module: "BREEDING",
          action: "CREATED",
          summary: `Reproducción registrada con ${female.name} (ID: ${created.id})`,
          relatedId: created.id,
          metadata: JSON.stringify({
            breedingId: created.id,
            partnerName: female.name,
          }),
        },
      });
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: femaleId,
          module: "BREEDING",
          action: "CREATED",
          summary: `Reproducción registrada con ${male.name} (ID: ${created.id})`,
          relatedId: created.id,
          metadata: JSON.stringify({
            breedingId: created.id,
            partnerName: male.name,
          }),
        },
      });

      return created;
    });
    // v4.25.0 (N-04): la cuota rechazó DENTRO de la tx (revertida,
    // cero filas) — devolver el 402 con code FREE_LIMIT_REACHED.
    if (quotaDenyTx) return quotaDenyTx;
    if (!breeding) {
      return NextResponse.json(
        { error: "No se pudo crear la reproducción" },
        { status: 500 },
      );
    }

    return NextResponse.json(
      {
        ...breeding,
        firstEggDate: breeding.firstEggDate?.toISOString() ?? null,
        secondEggDate: breeding.secondEggDate?.toISOString() ?? null,
        expectedHatchDate: breeding.expectedHatchDate?.toISOString() ?? null,
        createdAt: breeding.createdAt.toISOString(),
        updatedAt: breeding.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error al crear reproducción:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al crear la reproducción" },
      { status: 500 },
    );
  }
}
