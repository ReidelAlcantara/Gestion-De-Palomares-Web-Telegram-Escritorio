// ============================================
// API: /api/transactions - Lista y Creación de Transacciones
// ============================================
// GET  - Listar transacciones con filtros (tipo, item, fecha).
//        Incluye relación con paloma si aplica.
//        Ordenado por fecha de creación descendente.
// POST - Crear transacción con lógica compleja:
//        - COMPRA + PALOMA: crea nueva paloma y la vincula
//        - COMPRA + ARTÍCULO: solo crea transacción
//        - VENTA + PALOMA: marca paloma como INACTIVA (baja por venta)
//        - VENTA + ARTÍCULO: solo crea transacción
//        Crea PigeonProfileHistory cuando aplica
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireFreeTierQuota, acquireUserQuotaLock, reserveFreeTierQuotaInTx } from "@/lib/freemium";
import { parseListPagination, listCursorCondition, buildNextListCursor, DEFAULT_LIST_LIMIT } from "@/lib/pagination";

// ============================================
// GET /api/transactions - Listar transacciones
// Parámetros de query opcionales:
//   - type: 'PURCHASE' o 'SALE'
//   - itemType: 'PIGEON' o 'ARTICLE'
//   - from: fecha inicio (ISO string)
//   - to: fecha fin (ISO string)
//   - search: texto para buscar por nombre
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
    const type = searchParams.get("type");
    const itemType = searchParams.get("itemType");
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const search = searchParams.get("search");

    const where: Record<string, unknown> = {
      userId, // filtro estricto por usuario (Fase 0)
      deletedAt: null, // soft delete (v3.8.0): excluir tumbas
    };

    if (type) {
      where.type = type;
    }

    if (itemType) {
      where.itemType = itemType;
    }

    // Filtro por rango de fechas
    if (from || to) {
      where.createdAt = {};
      if (from) {
        (where.createdAt as Record<string, unknown>).gte = new Date(from);
      }
      if (to) {
        (where.createdAt as Record<string, unknown>).lte = new Date(to);
      }
    }

    // Búsqueda por nombre de artículo o paloma
    if (search && search.trim()) {
      where.OR = [
        { pigeonName: { contains: search, mode: 'insensitive'  } },
        { articleName: { contains: search, mode: 'insensitive'  } },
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

    // Fase 3 (PG-21): keyset por (createdAt, id) — entra como AND para no
    // pisar el OR del search ni el rango from/to de createdAt
    if (pagination.cursor) {
      where.AND = [
        ...(Array.isArray(where.AND) ? where.AND : []),
        listCursorCondition(pagination.cursor, "createdAt"),
      ];
    }

    const transactions = await db.transaction.findMany({
      where,
      include: {
        pigeon: {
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
      // Orden estable (Fase 3): createdAt desc + id desc (keyset)
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: pagination.take,
      skip: pagination.skip,
    });

    // Fase 3 (PG-21): header x-next-cursor cuando la página salió llena
    const nextCursor = buildNextListCursor(transactions, pagination.take, "createdAt");
    const response = NextResponse.json(transactions);
    if (nextCursor) {
      response.headers.set("x-next-cursor", nextCursor);
    }
    return response;
  } catch (error) {
    console.error("Error al listar transacciones:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener transacciones" },
      { status: 500 },
    );
  }
}

// ============================================
// POST /api/transactions - Crear transacción
// Campos requeridos en el body:
//   - type: 'PURCHASE' o 'SALE'
//   - itemType: 'PIGEON' o 'ARTICLE'
//   - value: valor monetario (número)
//
// Lógica por combinación tipo + item:
//   COMPRA + PALOMA:
//     - pigeonName, pigeonColor, pigeonSex, pigeonRole (requeridos)
//     - pigeonBirthDate, pigeonPhoto, pigeonObservations (opcionales)
//     - Se crea la paloma en el palomar automáticamente
//   COMPRA + ARTÍCULO:
//     - articleName (requerido)
//     - articleDescription, articleCategory (opcionales)
//   VENTA + PALOMA:
//     - pigeonId (requerido, ID de paloma existente)
//     - La paloma se marca como INACTIVA con bajaType='SALE'
//   VENTA + ARTÍCULO:
//     - articleName (requerido)
//
// Campos comunes opcionales:
//   - contact: contacto del vendedor/comprador
//   - observations: observaciones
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
    // v4.25.0 (auditoría 4.24.0, N-04): fast-fail amable; la reserva
    // REAL corre dentro de cada transacción de creación bajo el
    // candado por usuario (antes: count y create sueltos → TOCTOU).
    // Como el camino de sync, se reserva el cupo de TRANSACCIÓN (la
    // paloma del PURCHASE es efecto secundario del registro económico).
    const quotaDeny = await requireFreeTierQuota(userId, 'transaction');
    if (quotaDeny) return quotaDeny;

    const body = await request.json();

    // Validar campos requeridos comunes
    const { type, itemType, value } = body;

    if (!type || !["PURCHASE", "SALE"].includes(type)) {
      return NextResponse.json(
        { error: "El tipo de transacción debe ser PURCHASE o SALE" },
        { status: 400 },
      );
    }

    if (!itemType || !["PIGEON", "ARTICLE"].includes(itemType)) {
      return NextResponse.json(
        { error: "El tipo de ítem debe ser PIGEON o ARTICLE" },
        { status: 400 },
      );
    }

    if (
      value === undefined ||
      value === null ||
      isNaN(Number(value)) ||
      Number(value) < 0
    ) {
      return NextResponse.json(
        {
          error:
            "El valor de la transacción es obligatorio y debe ser positivo",
        },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    let pigeonId: string | null = null;

    // ============================================
    // COMPRA DE PALOMA: Crear paloma nueva en el palomar
    // ============================================
    if (type === "PURCHASE" && itemType === "PIGEON") {
      if (!body.pigeonName?.trim()) {
        return NextResponse.json(
          { error: "El nombre de la paloma es obligatorio" },
          { status: 400 },
        );
      }
      if (!body.pigeonColor?.trim()) {
        return NextResponse.json(
          { error: "El color de la paloma es obligatorio" },
          { status: 400 },
        );
      }
      if (
        !body.pigeonSex ||
        !["MALE", "FEMALE", "UNDEFINED"].includes(body.pigeonSex)
      ) {
        return NextResponse.json(
          { error: "El sexo debe ser MALE, FEMALE o UNDEFINED" },
          { status: 400 },
        );
      }
      if (!body.pigeonRole?.trim()) {
        return NextResponse.json(
          { error: "El rol de la paloma es obligatorio" },
          { status: 400 },
        );
      }

      // v4.3.1 (hallazgo #6): paloma + historial + transacción en UNA
      // transacción de BD — antes un fallo tras crear la paloma dejaba
      // una paloma huérfana sin registro económico. Ahora: todo-atómico.
      // v4.25.0 (N-04): candado + reserva de cuota DENTRO de la tx.
      let quotaDenyPurchase: NextResponse | null = null;
      const purchase = await db.$transaction(async (tx) => {
        await acquireUserQuotaLock(tx, userId);
        const deny = await reserveFreeTierQuotaInTx(tx, userId, 'transaction');
        if (deny) {
          quotaDenyPurchase = deny;
          return null;
        }
        const pigeon = await tx.pigeon.create({
          data: {
            userId: user.id,
            name: body.pigeonName.trim(),
            color: body.pigeonColor.trim(),
            breed: body.pigeonBreed?.trim() || null,
            sex: body.pigeonSex,
            role: body.pigeonRole.trim(),
            birthDate: null, // Las palomas compradas tienen fecha de nacimiento desconocida por defecto (evita edad incorrecta)
            photo: body.pigeonPhoto || null,
            observations: body.pigeonObservations?.trim() || null,
            status: "ACTIVE",
          },
        });
        await tx.pigeonProfileHistory.create({
          data: {
            pigeonId: pigeon.id,
            module: "PURCHASE",
            action: "CREATED",
            summary: `Paloma "${pigeon.name}" adquirida por compra ($${Number(value).toFixed(2)})`,
            metadata: JSON.stringify({
              transactionType: "PURCHASE",
              value: Number(value),
              contact: body.contact || null,
            }),
          },
        });
        return tx.transaction.create({
          data: {
            userId: user.id,
            type,
            itemType,
            pigeonId: pigeon.id,
            pigeonName: body.pigeonName?.trim(),
            pigeonColor: body.pigeonColor?.trim(),
            pigeonSex: body.pigeonSex,
            pigeonRole: body.pigeonRole?.trim(),
            pigeonBirthDate: null,
            pigeonPhoto: body.pigeonPhoto || null,
            pigeonObservations: body.pigeonObservations?.trim() || null,
            articleName: null,
            articleCategory: null,
            articleDescription: null,
            value: Number(value),
            contact: body.contact?.trim() || null,
            observations: body.observations?.trim() || null,
          },
        });
      });
      // v4.25.0 (N-04): la cuota rechazó DENTRO de la tx (revertida,
      // cero filas creadas) — devolver el 402 con code FREE_LIMIT_REACHED.
      if (quotaDenyPurchase) return quotaDenyPurchase;
      if (!purchase) {
        return NextResponse.json(
          { error: "No se pudo registrar la compra" },
          { status: 500 },
        );
      }
      pigeonId = purchase.pigeonId;
      return NextResponse.json(
        {
          ...purchase,
          createdAt: purchase.createdAt.toISOString(),
          updatedAt: purchase.updatedAt.toISOString(),
        },
        { status: 201 }
      );
    }

    // ============================================
    // VENTA DE PALOMA: Marcar como INACTIVA (baja por venta)
    // ============================================
    if (type === "SALE" && itemType === "PIGEON") {
      if (!body.pigeonId) {
        return NextResponse.json(
          { error: "Debes seleccionar la paloma a vender" },
          { status: 400 },
        );
      }

      // Verificar que la paloma existe, está activa y pertenece al usuario
      const existingPigeon = await db.pigeon.findUnique({
        where: { id: body.pigeonId },
      });

      if (!existingPigeon || existingPigeon.userId !== userId) {
        return NextResponse.json(
          { error: "La paloma no existe o no tienes permiso" },
          { status: 404 },
        );
      }

      if (existingPigeon.status !== "ACTIVE") {
        return NextResponse.json(
          { error: "La paloma no está activa, no puede ser vendida" },
          { status: 400 },
        );
      }

      // v4.3.1 (hallazgo #6): baja + historial + transacción en UNA
      // transacción de BD — antes un fallo tras la baja dejaba la
      // paloma INACTIVE sin registro de la venta. Ahora: todo-atómico.
      // v4.25.0 (N-04): candado + reserva de cuota DENTRO de la tx.
      let quotaDenySale: NextResponse | null = null;
      const sale = await db.$transaction(async (tx) => {
        await acquireUserQuotaLock(tx, userId);
        const deny = await reserveFreeTierQuotaInTx(tx, userId, 'transaction');
        if (deny) {
          quotaDenySale = deny;
          return null;
        }
        await tx.pigeon.update({
          where: { id: body.pigeonId },
          data: {
            status: "INACTIVE",
            bajaType: "SALE",
            bajaDate: new Date(),
            bajaReason: body.observations?.trim() || "Venta registrada",
          },
        });
        await tx.pigeonProfileHistory.create({
          data: {
            pigeonId: body.pigeonId,
            module: "SALE",
            action: "BAJA_SALE",
            summary: `Paloma "${existingPigeon.name}" vendida por $${Number(value).toFixed(2)}`,
            metadata: JSON.stringify({
              transactionType: "SALE",
              value: Number(value),
              contact: body.contact || null,
              buyerContact: body.contact || null,
            }),
          },
        });
        return tx.transaction.create({
          data: {
            userId: user.id,
            type,
            itemType,
            pigeonId: body.pigeonId,
            pigeonName: null,
            pigeonColor: null,
            pigeonSex: null,
            pigeonRole: null,
            pigeonBirthDate: null,
            pigeonPhoto: null,
            pigeonObservations: null,
            articleName: null,
            articleCategory: null,
            articleDescription: null,
            value: Number(value),
            contact: body.contact?.trim() || null,
            observations: body.observations?.trim() || null,
          },
        });
      });
      // v4.25.0 (N-04): la cuota rechazó DENTRO de la tx (revertida,
      // la paloma NO quedó dada de baja) — devolver el 402.
      if (quotaDenySale) return quotaDenySale;
      if (!sale) {
        return NextResponse.json(
          { error: "No se pudo registrar la venta" },
          { status: 500 },
        );
      }
      pigeonId = body.pigeonId;
      return NextResponse.json(
        {
          ...sale,
          createdAt: sale.createdAt.toISOString(),
          updatedAt: sale.updatedAt.toISOString(),
        },
        { status: 201 }
      );
    }

    // ============================================
    // COMPRA DE ARTÍCULO: Validar nombre
    // ============================================
    if (type === "PURCHASE" && itemType === "ARTICLE") {
      if (!body.articleName?.trim()) {
        return NextResponse.json(
          { error: "El nombre del artículo es obligatorio" },
          { status: 400 },
        );
      }
    }

    // ============================================
    // VENTA DE ARTÍCULO: Validar nombre
    // ============================================
    if (type === "SALE" && itemType === "ARTICLE") {
      if (!body.articleName?.trim()) {
        return NextResponse.json(
          { error: "El nombre del artículo es obligatorio" },
          { status: 400 },
        );
      }
    }

    // ============================================
    // Crear la transacción en la base de datos
    // ============================================
    // v4.25.0 (N-04): candado + reserva + create en UNA transacción —
    // antes el create corría suelto con el conteo hecho fuera (TOCTOU).
    let quotaDenySimple: NextResponse | null = null;
    const transaction = await db.$transaction(async (tx) => {
      await acquireUserQuotaLock(tx, userId);
      const deny = await reserveFreeTierQuotaInTx(tx, userId, 'transaction');
      if (deny) {
        quotaDenySimple = deny;
        return null;
      }
      return tx.transaction.create({
        data: {
          userId: user.id,
          type,
          itemType,
          // Datos de paloma
          pigeonId: pigeonId,
          pigeonName:
            type === "PURCHASE" && itemType === "PIGEON"
              ? body.pigeonName?.trim()
              : null,
          pigeonColor:
            type === "PURCHASE" && itemType === "PIGEON"
              ? body.pigeonColor?.trim()
              : null,
          pigeonSex:
            type === "PURCHASE" && itemType === "PIGEON" ? body.pigeonSex : null,
          pigeonRole:
            type === "PURCHASE" && itemType === "PIGEON"
              ? body.pigeonRole?.trim()
              : null,
          pigeonBirthDate:
            type === "PURCHASE" && itemType === "PIGEON" && body.pigeonBirthDate
              ? new Date(body.pigeonBirthDate)
              : null,
          pigeonPhoto:
            type === "PURCHASE" && itemType === "PIGEON"
              ? body.pigeonPhoto || null
              : null,
          pigeonObservations:
            type === "PURCHASE" && itemType === "PIGEON"
              ? body.pigeonObservations?.trim() || null
              : null,
          // Datos de artículo
          articleName: itemType === "ARTICLE" ? body.articleName?.trim() : null,
          articleCategory:
            itemType === "ARTICLE" ? body.articleCategory || null : null,
          articleDescription:
            itemType === "ARTICLE"
              ? body.articleDescription?.trim() || null
              : null,
          // Campos comunes
          value: Number(value),
          contact: body.contact?.trim() || null,
          observations: body.observations?.trim() || null,
        },
        include: {
          pigeon: {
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
  
      });
    });
    if (quotaDenySimple) return quotaDenySimple;
    if (!transaction) {
      return NextResponse.json(
        { error: "No se pudo registrar la transacción" },
        { status: 500 },
      );
    }
    return NextResponse.json(
      {
        ...transaction,
        pigeonBirthDate: transaction.pigeonBirthDate?.toISOString() ?? null,
        createdAt: transaction.createdAt.toISOString(),
        updatedAt: transaction.updatedAt.toISOString(),
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("Error al crear transacción:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al crear la transacción" },
      { status: 500 },
    );
  }
}
