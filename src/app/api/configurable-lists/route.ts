// ============================================
// API: /api/configurable-lists - Listas Configurables
// ============================================
// GET  - Obtener items de una lista configurable.
//        Parámetro de query requerido: type
//        Tipos válidos: colors, breeds, roles, weather,
//                        categories, diseases, medications
//
// POST - Agregar un nuevo item a una lista configurable.
//        Previene duplicados por usuario/tipo/valor.
//
// DELETE - Eliminar un item de una lista configurable.
//          Parámetros de query: type y value
//
// Estas listas son usadas en los dropdowns de la app:
//   - colors → Colores de palomas (Mi Palomar, Capturas)
//   - breeds → Razas de palomas (Mi Palomar, Capturas)
//   - roles → Roles personalizados (Mi Palomar)
//   - weather → Condiciones climáticas (Capturas)
//   - categories → Categorías de artículos (Compra Venta)
//   - diseases → Enfermedades personalizadas (Tratamientos)
//   - medications → Medicamentos personalizados (Tratamientos)
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireActiveLicense } from "@/lib/license-guard";
import { ConfigurableListType } from "@/generated/prisma/client";

// ============================================
// Mapeo de nombres cortos a tipos internos de la BD
// ============================================
// v4.2.0: usa el mapa compartido (auditoría M2 — faltaba 'frequencies',
// aceptado por el sync push y sembrado por /api/seed pero rechazado
// aquí con 400). Una sola fuente de verdad con el resto del sistema.
import { CATALOG_LIST_TYPE_TO_ENUM } from "@/lib/catalog-lists";

const LIST_TYPE_MAP: Record<string, string> = CATALOG_LIST_TYPE_TO_ENUM;

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");

    // Validar que se proporcione el tipo de lista
    if (!type) {
      return NextResponse.json(
        {
          error:
            'El parámetro "type" es requerido. Tipos: colors, breeds, roles, weather, categories, diseases, medications',
        },
        { status: 400 },
      );
    }

    // Mapear el nombre corto al tipo interno
    const listType = LIST_TYPE_MAP[type];
    if (!listType) {
      return NextResponse.json(
        {
          error: `Tipo de lista inválido: "${type}". Tipos válidos: ${Object.keys(LIST_TYPE_MAP).join(", ")}`,
        },
        { status: 400 },
      );
    }

    // Extraer userId de los headers
    const userId = await extractUserId(request);

    // Rechazar si no hay autenticación válida
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Obtener todos los items de la lista, ordenados por sortOrder
    const items = await db.configurableList.findMany({
      where: {
        userId: user.id,
        listType: listType as ConfigurableListType,
      },
      orderBy: { sortOrder: "asc" },
      select: {
        id: true,
        value: true,
        sortOrder: true,
      },
    });

    // Devolver solo los valores (strings) para simplificar el uso en dropdowns
    return NextResponse.json(items.map((item) => item.value));
  } catch (error) {
    console.error("Error al obtener lista configurable:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al obtener la lista" },
      { status: 500 },
    );
  }
}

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
    const { type, value } = body;

    // Validar campos requeridos
    if (!type || !value || !value.trim()) {
      return NextResponse.json(
        { error: 'Los campos "type" y "value" son requeridos.' },
        { status: 400 },
      );
    }

    // Mapear el nombre corto al tipo interno
    const listType = LIST_TYPE_MAP[type];
    if (!listType) {
      return NextResponse.json(
        { error: `Tipo de lista inválido: "${type}".` },
        { status: 400 },
      );
    }

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Calcular el siguiente sortOrder
    const maxSort = await db.configurableList.aggregate({
      where: { userId: user.id, listType: listType as ConfigurableListType },
      _max: { sortOrder: true },
    });
    const nextSort = ((maxSort as any)._max?.sortOrder ?? -1) + 1;

    // Crear el nuevo item (upsert para evitar duplicados)
    const item = await db.configurableList.upsert({
      where: {
        userId_listType_value: {
          userId: user.id,
          listType: listType as ConfigurableListType,
          value: value.trim(),
        },
      },
      update: {}, // No actualizar si ya existe
      create: {
        userId: user.id,
        listType: listType as ConfigurableListType,
        value: value.trim(),
        sortOrder: nextSort,
      },
    });

    return NextResponse.json(
      {
        id: item.id,
        value: item.value,
        message:
          item.createdAt.getTime() === item.updatedAt.getTime()
            ? "Item agregado exitosamente"
            : "El item ya existía en la lista",
      },
      {
        status:
          item.createdAt.getTime() === item.updatedAt.getTime() ? 201 : 200,
      },
    );
  } catch (error) {
    console.error("Error al agregar item a lista:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al agregar el item" },
      { status: 500 },
    );
  }
}

// ============================================
// DELETE - Eliminar un item de una lista configurable
// ============================================
export async function DELETE(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const type = searchParams.get("type");
    const value = searchParams.get("value");

    // Validar parámetros
    if (!type || !value) {
      return NextResponse.json(
        { error: 'Los parámetros "type" y "value" son requeridos.' },
        { status: 400 },
      );
    }

    // Mapear el nombre corto al tipo interno
    const listType = LIST_TYPE_MAP[type];
    if (!listType) {
      return NextResponse.json(
        { error: `Tipo de lista inválido: "${type}".` },
        { status: 400 },
      );
    }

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

    // Buscar el usuario
    const user = await db.user.findUnique({ where: { id: userId } });

    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    // Eliminar el item por userId + listType + value (clave única).
    // FIX (auditoría M2): searchParams.get() YA decodifica la URL — el
    // decodeURIComponent() extra rompía valores con '%' (500 por URIError)
    // o con '+'/'%XX' literales (borraba un valor inexistente en silencio).
    await db.configurableList.deleteMany({
      where: {
        userId: user.id,
        listType: listType as ConfigurableListType,
        value,
      },
    });

    return NextResponse.json({ message: "Item eliminado exitosamente" });
  } catch (error) {
    console.error("Error al eliminar item de lista:", error);
    return NextResponse.json(
      { error: "Error interno del servidor al eliminar el item" },
      { status: 500 },
    );
  }
}
