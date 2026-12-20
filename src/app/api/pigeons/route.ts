// ============================================
// API: /api/pigeons - Lista y Creación de Palomas
// ============================================
// GET  - Listar palomas con filtros (status, role, sex, search)
//        Incluye edad calculada para cada paloma.
// POST - Crear nueva paloma con validación de campos requeridos.
//        Auto-pobla colorEditableAt, sexEditableAt, roleEditableAt
//        si se proporciona birthDate (desde cría de reproducción).
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
// V5 Fase A (P8-1, roles del palomar): SOLO el GET adopta el contexto
// de cuidador (lectura del palomar del dueño, permiso canReadLoftData).
// Las mutaciones de esta ruta (POST/PUT/DELETE) siguen operando sobre
// el usuario autenticado — un cuidador nunca crea/edita/borra en el
// palomar ajeno (matriz de permisos de loft-team.ts).
import { resolveLoftAccess } from "@/lib/loft-team";
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from "@/lib/freemium";
import { calculateAge, type AgeResult } from "@/lib/age-calculator";
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from "@/lib/pagination";

// ============================================
// Tipo auxiliar para la respuesta de paloma con edad
// ============================================
interface PigeonWithAge {
  id: string;
  name: string;
  // v4.3.19 (N-02): anilla en el listado — antes solo el detalle la
  // devolvía, y los selectores/buscadores de lista no podían verla
  ringNumber: string | null;
  // V5 Fase H (P7-4): chip/RFID del ejemplar en el listado — la
  // búsqueda de telemetría necesita verlo sin abrir el detalle.
  chipCode: string | null;
  color: string;
  breed: string | null;
  sex: string;
  birthDate: string | null;
  role: string;
  photo: string | null;
  status: string;
  bajaType: string | null;
  bajaDate: string | null;
  bajaReason: string | null;
  observations: string | null;
  motherId: string | null;
  fatherId: string | null;
  createdAt: string;
  updatedAt: string;
  // Edad calculada (null si no tiene fecha de nacimiento)
  age: AgeResult | null;
  // Nombre de la madre (si existe)
  motherName: string | null;
  // Nombre del padre (si existe)
  fatherName: string | null;
}

// ============================================
// GET /api/pigeons - Listar todas las palomas
// Parámetros de query opcionales:
//   - status: 'ACTIVE' o 'INACTIVE' (filtrar por estado)
//   - role: rol exacto para filtrar (ej: 'SEDUCTOR')
//   - sex: 'MALE', 'FEMALE' o 'UNDEFINED'
//   - search: texto para buscar por nombre (búsqueda parcial, case-insensitive)
//   - limit/offset: paginación (sprint 2, auditoría 2026-11-14). Sin
//     ?limit se devuelve el listado completo — lo consumen el espejo
//     offline, los KPIs de Mi Palomar y los selectores de palomas.
//     Dashboard y CommandPalette ya pedían limit=5 que antes el
//     servidor ignoraba (descargaba el palomar entero para 5 filas).
// ============================================
export async function GET(request: NextRequest) {
  try {
    // V5 Fase A (P8-1): el dueño lista sus palomas (v4 clásico) y el
    // cuidador invitado lista las del dueño (lectura permitida: la
    // captora del registro de capturas vive en el palomar del dueño).
    // Sin header de contexto → comportamiento idéntico a la v4.
    const access = await resolveLoftAccess(request);

    // SEGURIDAD (Fase 0): rechazar requests sin autenticación válida
    if (!access.ok) {
      return NextResponse.json(
        { error: "No autorizado: se requiere autenticación válida" },
        { status: access.status },
      );
    }

    // Extraer parámetros de búsqueda de la URL
    const { searchParams } = new URL(request.url);
    const status = searchParams.get("status");
    const role = searchParams.get("role");
    const sex = searchParams.get("sex");
    const search = searchParams.get("search");

    // Sprint 2 (auditoría 2026-11-14): paginación limit/offset/cursor.
    // Validación fail-fast: parámetro inválido → 400 sin tocar la BD
    // Fase 3 (PG-21): defaultLimit — sin ?limit la ruta responde 100
    // filas + x-next-cursor (el espejo encadena páginas por cursor)
    const pagination = parseListPagination(searchParams, {
      defaultLimit: DEFAULT_LIST_LIMIT,
    });
    if (!pagination.ok) {
      return NextResponse.json({ error: pagination.error }, { status: 400 });
    }

    // Construir la cláusula WHERE de forma dinámica
    const where: Record<string, unknown> = {
      userId: access.userId, // filtro estricto por el DUEÑO de los datos (Fase 0 + V5 P8-1)
      deletedAt: null, // soft delete (v3.8.0): excluir tumbas
    };

    // Filtrar por estado si se proporciona
    if (status) {
      where.status = status;
    }

    // Filtrar por rol si se proporciona
    if (role) {
      where.role = role;
    }

    // Filtrar por sexo si se proporciona
    if (sex) {
      where.sex = sex;
    }

    // Búsqueda por nombre o anilla (case-insensitive, parcial).
    // v4.3.19 (N-02): incluye ringNumber — el changelog de v4.3.15
    // prometía buscar por anilla; ahora el servidor la indexa en OR
    // V5 Fase H (P7-4): el chip/RFID entra al OR — el criador que
    // escanea un chip vacío encuentra al ejemplar sin tipear nada
    if (search && search.trim()) {
      const term = search.trim();
      where.OR = [
        { name: { contains: term, mode: "insensitive" } },
        { ringNumber: { contains: term, mode: "insensitive" } },
        { chipCode: { contains: term, mode: "insensitive" } },
      ];
    }

    // Fase 3 (PG-21): keyset por (createdAt, id) — entra como AND para
    // no pisar el OR del search de arriba
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, "createdAt"),
      ];
    }

    // Consultar palomas con sus relaciones (madre y padre)
    const pigeons = await db.pigeon.findMany({
      where,
      // Incluir nombres de madre y padre para mostrar en tarjetas
      include: {
        mother: { select: { name: true } },
        father: { select: { name: true } },
      },
      // Orden estable (Fase 3): createdAt desc + id desc como
      // desempate — el cursor keyset lo exige (misma ordenación
      // observable que antes para el usuario)
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      // Fase 3 (PG-21): take viene del ?limit o del defaultLimit (100)
      // — NUNCA undefined en esta ruta; skip solo con ?offset (compat)
      take: pagination.take,
      skip: pagination.skip,
    });

    // Mapear resultados incluyendo la edad calculada
    const pigeonsWithAge: PigeonWithAge[] = pigeons.map((p) => ({
      id: p.id,
      name: p.name,
      ringNumber: p.ringNumber, // v4.3.19 (N-02)
      chipCode: p.chipCode, // V5 Fase H (P7-4)
      color: p.color,
      breed: p.breed,
      sex: p.sex,
      birthDate: p.birthDate?.toISOString() ?? null,
      role: p.role,
      photo: p.photo,
      status: p.status,
      bajaType: p.bajaType,
      bajaDate: p.bajaDate?.toISOString() ?? null,
      bajaReason: p.bajaReason,
      observations: p.observations,
      motherId: p.motherId,
      fatherId: p.fatherId,
      createdAt: p.createdAt.toISOString(),
      updatedAt: p.updatedAt.toISOString(),
      // Calcular edad solo si tiene fecha de nacimiento
      age: p.birthDate ? calculateAge(new Date(p.birthDate)) : null,
      motherName: p.mother?.name ?? null,
      fatherName: p.father?.name ?? null,
    }));

    // Fase 3 (PG-21): header x-next-cursor cuando la página salió llena —
    // el cliente encadena páginas hasta la corta (fetchAllPages)
    const nextCursor = buildNextListCursor(pigeons, pagination.take, "createdAt");
    const response = NextResponse.json(pigeonsWithAge);
    if (nextCursor) {
      response.headers.set("x-next-cursor", nextCursor);
    }
    return response;
  } catch (error) {
    console.error("Error al listar palomas:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener las palomas" },
      { status: 500 },
    );
  }
}

// ============================================
// POST /api/pigeons - Crear nueva paloma
// Campos requeridos en el body:
//   - name: nombre de la paloma (string, obligatorio)
//   - color: color de la paloma (string, obligatorio)
//   - sex: sexo 'MALE' | 'FEMALE' | 'UNDEFINED' (string, obligatorio)
//   - role: rol de la paloma (string, obligatorio)
//
// Campos opcionales:
//   - breed: raza de la paloma
//   - birthDate: fecha de nacimiento (ISO string)
//   - motherId: ID de la paloma madre
//   - fatherId: ID del paloma padre
//   - photo: URL de la foto
//   - observations: observaciones libres
//
// Lógica especial:
//   Si se proporciona birthDate, se calculan automáticamente:
//   - colorEditableAt = birthDate + 15 días
//   - sexEditableAt = birthDate + 90 días
//   - roleEditableAt = birthDate + 90 días
//   Esto aplica para pichones nacidos de reproducción.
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
    // v4.25.0 (auditoría 4.24.0, N-04 — P1): este guard es solo
    // fast-fail; la reserva REAL corre dentro de la transacción de
    // creación, bajo el candado por usuario compartido con sync y
    // register-chick — antes el count y el create corrían sueltos y
    // dos POST concurrentes leían el mismo conteo (TOCTOU).
    const quotaDeny = await requireFreeTierQuota(userId, 'pigeon');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();

    // Validar campos requeridos
    const { name, color, sex, role } = body;

    if (!name || !name.trim()) {
      return NextResponse.json(
        { error: "El nombre es obligatorio" },
        { status: 400 },
      );
    }
    if (!color || !color.trim()) {
      return NextResponse.json(
        { error: "El color es obligatorio" },
        { status: 400 },
      );
    }
    if (!sex || !["MALE", "FEMALE", "UNDEFINED"].includes(sex)) {
      return NextResponse.json(
        { error: "El sexo debe ser MALE, FEMALE o UNDEFINED" },
        { status: 400 },
      );
    }
    if (!role || !role.trim()) {
      return NextResponse.json(
        { error: "El rol es obligatorio" },
        { status: 400 },
      );
    }
    // v4.3.19 (N-03, 5ª verificación): la anilla se validaba SOLO en la
    // UI (maxLength=40); el servidor aceptaba cualquier longitud/tipo.
    // Contrato del servidor: string ≤ 40 chars tras el trim.
    if (
      body.ringNumber !== undefined &&
      body.ringNumber !== null &&
      (typeof body.ringNumber !== "string" || body.ringNumber.trim().length > 40)
    ) {
      return NextResponse.json(
        { error: "La anilla debe ser un texto de 40 caracteres o menos" },
        { status: 400 },
      );
    }
    // V5 Fase H (P7-4, telemetría): chip/RFID opcional — contrato del
    // servidor string ≤ 64 tras trim (mismo estilo del contrato de la
    // anilla; SIN unicidad forzada, ver el comentario del schema).
    if (
      body.chipCode !== undefined &&
      body.chipCode !== null &&
      (typeof body.chipCode !== "string" || body.chipCode.trim().length > 64)
    ) {
      return NextResponse.json(
        { error: "El chip/RFID debe ser un texto de 64 caracteres o menos" },
        { status: 400 },
      );
    }
    // v4.3.13 (P1-01, verificación externa 2026-11-24): validar el enum
    // del rol también en el POST — sin esto un valor inválido llegaba al
    // create de Prisma y producía 500.
    if (!["SEDUCTOR", "REPRODUCTOR", "CORREDOR", "CAPTURE", "CHICK", "UNDEFINED"].includes(role)) {
      return NextResponse.json(
        { error: "El rol debe ser SEDUCTOR, REPRODUCTOR, CORREDOR, CAPTURE, CHICK o UNDEFINED" },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Calcular fechas de edición condicional si se proporciona fecha de nacimiento
    // Estas restricciones aplican para pichones nacidos de reproducción
    let colorEditableAt: Date | undefined;
    let sexEditableAt: Date | undefined;
    let roleEditableAt: Date | undefined;

    if (body.birthDate) {
      const birth = new Date(body.birthDate);
      // El color puede editarse 15 días después del nacimiento
      colorEditableAt = new Date(birth.getTime() + 15 * 24 * 60 * 60 * 1000);
      // El sexo y rol pueden editarse 90 días (3 meses) después del nacimiento
      sexEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
      roleEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
    }

    // v4.2.0 (auditoría M6): los padres referenciados deben ser
    // PROPIOS — sin esto se podían crear genealogías apuntando a
    // palomas de otros usuarios (fuga de datos por los include)
    const parentIds = [body.motherId, body.fatherId].filter(Boolean);
    // v4.3.1 (ciclos genealógicos): padre=madre no tiene sentido
    // biológico y rompe el pedigrí (dos IDs iguales).
    if (body.motherId && body.motherId === body.fatherId) {
      return NextResponse.json(
        { error: "El padre y la madre no pueden ser la misma paloma" },
        { status: 400 },
      );
    }
    if (parentIds.length > 0) {
      const own = await db.pigeon.count({
        where: { id: { in: parentIds as string[] }, userId: user.id },
      });
      if (own !== parentIds.length) {
        return NextResponse.json(
          { error: "La madre o el padre no existen en tu palomar" },
          { status: 400 },
        );
      }
    }

    // Crear la paloma en la base de datos
    // v4.25.0 (N-04): create + historial en UNA transacción con el
    // candado de cuota del usuario y la reserva DENTRO — el conteo y
    // la creación ya no tienen ventana de carrera entre ellos ni
    // frente a pushes de sync o registros de pichones concurrentes.
    let quotaDenyTx: NextResponse | null = null;
    const pigeon = await db.$transaction(async (tx) => {
      await acquireUserQuotaLock(tx, userId);
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'pigeon');
      if (deny) {
        quotaDenyTx = deny;
        return null;
      }
      const created = await tx.pigeon.create({
        data: {
          userId: user.id,
          name: name.trim(),
          // v4.3.15: No. de anilla (opcional) — pedido del usuario
          // 25/11/2026; se guarda normalizado (trim) o NULL.
          ringNumber: body.ringNumber?.trim() || null,
          // V5 Fase H (P7-4): chip/RFID opcional, normalizado (trim) o NULL
          chipCode: body.chipCode?.trim() || null,
          color: color.trim(),
          breed: body.breed?.trim() || null,
          sex,
          birthDate: body.birthDate ? new Date(body.birthDate) : null,
          role: role.trim(),
          motherId: body.motherId || null,
          fatherId: body.fatherId || null,
          photo: body.photo || null,
          observations: body.observations?.trim() || null,
          status: "ACTIVE",
          // Fechas de edición condicional (solo para pichones con fecha de nacimiento)
          colorEditableAt,
          sexEditableAt,
          roleEditableAt,
        },
      });

      // Registrar en el historial permanente del perfil (misma tx:
      // paloma y su historia de alta confirman juntas o se revierten juntas)
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: created.id,
          module: "GENERAL",
          action: "CREATED",
          summary: `Paloma "${created.name}" registrada en el palomar`,
          metadata: JSON.stringify({
            name: created.name,
            ringNumber: created.ringNumber,
            chipCode: created.chipCode, // V5 Fase H (P7-4)
            color: created.color,
            sex: created.sex,
            role: created.role,
            breed: created.breed,
            birthDate: created.birthDate,
          }),
        },
      });
      return created;
    });
    if (quotaDenyTx) return quotaDenyTx;
    // Defensivo (tipado): la tx solo devuelve null cuando la cuota
    // rechazó — caso ya devuelto arriba; aquí pigeon es la fila creada.
    if (!pigeon) {
      return NextResponse.json(
        { error: "No se pudo crear la paloma" },
        { status: 500 },
      );
    }

    // Devolver la paloma creada con edad calculada
    return NextResponse.json(
      {
        ...pigeon,
        birthDate: pigeon.birthDate?.toISOString() ?? null,
        bajaDate: pigeon.bajaDate?.toISOString() ?? null,
        createdAt: pigeon.createdAt.toISOString(),
        updatedAt: pigeon.updatedAt.toISOString(),
        age: pigeon.birthDate ? calculateAge(new Date(pigeon.birthDate)) : null,
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error al crear paloma:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al crear la paloma" },
      { status: 500 },
    );
  }
}
