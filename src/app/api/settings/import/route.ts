// ============================================
// API: /api/settings/import - Importar Datos
// ============================================
// POST - Importa datos desde un respaldo JSON.
//
// v4.3.1 (hallazgos #1/#2 del informe): REESCRITO por tres defectos:
//   (a) Las crías importaban maleId/femaleId en NULL (campos
//       requeridos) → el create lanzaba, el catch silencioso lo
//       contaba como "skipped" y la respuesta era 200 "exitoso" con
//       TODA la sección de crías descartada. Ahora: mapa
//       {oldId → newId} de las palomas importadas y REMAPEO de los
//       padres biológicos y adoptivos.
//   (b) Sin transacción: un fallo a mitad dejaba medio respaldo
//       aplicado. Ahora TODO va en un único db.$transaction.
//   (c) Sin límites ni señal de fallo: ahora hay límite total
//       (5000), whitelist por entidad (paridad con sync/push) y el
//       skipped se devuelve con los primeros errores concretos (207).
// ============================================
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { extractUserId } from "@/lib/auth";
import { requireProFeature } from "@/lib/freemium";

const MAX_TOTAL_RECORDS = 5000;

// Whitelists por entidad (mass-assignment seguro — paridad con las
// WHITELISTS de /api/sync/push)
const WHITELISTS: Record<
  string,
  { fields: string[]; dates: string[]; required: string[] }
> = {
  pigeons: {
    // v4.3.19 (N-01, 5ª verificación): ringNumber entra al whitelist —
    // la v4.3.15 añadió la anilla al modelo pero no al import, y un
    // respaldo restaurado la perdía silenciosamente (importaba NULL).
    fields: ["name", "ringNumber", "color", "breed", "sex", "birthDate", "role", "photo", "observations", "bajaType", "bajaDate", "bajaReason", "status"],
    dates: ["birthDate", "bajaDate"],
    required: ["name", "color", "sex", "role"],
  },
  breedings: {
    fields: ["useFosters", "firstEggDate", "secondEggDate", "notes", "state", "failedReason"],
    dates: ["firstEggDate", "secondEggDate"],
    required: [],
  },
  treatments: {
    fields: ["disease", "medication", "dosage", "frequency", "startDate", "endDate", "veterinarian", "observations", "isAllLoft"],
    dates: ["startDate", "endDate"],
    required: ["disease", "medication", "dosage", "frequency", "startDate", "endDate"],
  },
  captures: {
    fields: ["capturedName", "ringNumber", "capturedColor", "capturedSex", "capturedBreed", "captureDate", "captureTime", "weatherConditions", "observations"],
    dates: ["captureDate"],
    required: ["capturedName", "capturedColor", "captureDate"],
  },
  transactions: {
    fields: ["type", "itemType", "pigeonName", "pigeonColor", "pigeonSex", "pigeonRole", "pigeonObservations", "articleName", "articleCategory", "articleDescription", "value", "contact", "observations"],
    dates: [],
    required: ["type", "itemType", "value"],
  },
};

function pickImportFields(
  row: Record<string, unknown>,
  entity: string,
): Record<string, unknown> {
  const wl = WHITELISTS[entity];
  const out: Record<string, unknown> = {};
  for (const key of wl.fields) {
    if (key in row && row[key] !== undefined) {
      out[key] =
        wl.dates.includes(key) && typeof row[key] === "string" && row[key] !== null
          ? new Date(row[key] as string)
          : row[key];
    }
  }
  return out;
}

interface ImportIssue {
  entity: string;
  index: number;
  error: string;
}

export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // v4.7.0 (freemium): importar respaldo es una función del plan Pro
    const proDeny = await requireProFeature(userId, 'import');
    if (proDeny) return proDeny;

    const body = await request.json();

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "El formato del archivo es inválido. Se esperaba un objeto JSON." },
        { status: 400 }
      );
    }

    if (body.appName !== "PalomaGest") {
      return NextResponse.json(
        { error: "El archivo no parece ser un respaldo de PalomaGest." },
        { status: 400 }
      );
    }

    // v4.3.3 (P1-22 del informe): versión del ESQUEMA de respaldo. Los
    // respaldos pre-v4.3.3 no traen schemaVersion → se tratan como 1.
    // Un respaldo de una versión FUTURA no se importa a ciegas: el
    // formato puede ser incompatible y fallar a mitad con estado parcial.
    // v4.3.19 (N-01): v3 = respaldos que incluyen Pigeon.ringNumber
    // (añadido en v4.3.15). Retrocompatible: un v1/v2 importa sin anilla.
    const IMPORT_SCHEMA_VERSION = 3;
    const schemaVersion = typeof body.schemaVersion === "number" ? body.schemaVersion : 1;
    if (schemaVersion > IMPORT_SCHEMA_VERSION) {
      return NextResponse.json(
        {
          error: `El respaldo usa el esquema v${schemaVersion}, más nuevo que el soportado (v${IMPORT_SCHEMA_VERSION}). Actualiza la app e inténtalo de nuevo.`,
        },
        { status: 422 }
      );
    }

    const user = await db.user.findUnique({ where: { id: userId } });
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const sections = (["pigeons", "breedings", "treatments", "captures", "transactions", "configurableLists"] as const)
      .map((k) => ({
        k,
        rows: Array.isArray(body[k])
          ? (body[k] as unknown[]).filter(
              (r): r is Record<string, unknown> => !!r && typeof r === "object" && !Array.isArray(r)
            )
          : [],
      }));
    const totalRecords = sections.reduce((acc, s) => acc + s.rows.length, 0);
    if (totalRecords > MAX_TOTAL_RECORDS) {
      return NextResponse.json(
        {
          error: `El respaldo trae ${totalRecords} registros y el límite por importación es ${MAX_TOTAL_RECORDS}. Exporta en partes más pequeñas.`,
        },
        { status: 413 }
      );
    }

    let importedCount = 0;
    let skippedCount = 0;
    const issues: ImportIssue[] = [];
    const pigeonIdMap = new Map<string, string>();

    await db.$transaction(async (tx) => {
      const pigeonsSection = sections.find((s) => s.k === "pigeons")!;
      for (let i = 0; i < pigeonsSection.rows.length; i++) {
        const p = pigeonsSection.rows[i];
        try {
          const data = pickImportFields(p, "pigeons");
          for (const req of WHITELISTS.pigeons.required) {
            if (!data[req]) throw new Error(`campo requerido "${req}" ausente`);
          }
          if (!data.status) data.status = "ACTIVE";
          const created = await tx.pigeon.create({
            data: { ...(data as Record<string, unknown>), userId: user.id } as never,
            select: { id: true },
          });
          if (typeof p.id === "string") pigeonIdMap.set(p.id, created.id);
          importedCount++;
        } catch (err) {
          skippedCount++;
          if (issues.length < 5) {
            issues.push({ entity: "pigeons", index: i, error: err instanceof Error ? err.message : String(err) });
          }
        }
      }

      const mapPigeonRef = (oldId: unknown): string | null => {
        if (typeof oldId !== "string" || !oldId) return null;
        return pigeonIdMap.get(oldId) ?? null;
      };

      const breedingsSection = sections.find((s) => s.k === "breedings")!;
      for (let i = 0; i < breedingsSection.rows.length; i++) {
        const b = breedingsSection.rows[i];
        try {
          const data = pickImportFields(b, "breedings");
          const maleId = mapPigeonRef(b.maleId);
          const femaleId = mapPigeonRef(b.femaleId);
          if (!maleId || !femaleId) {
            throw new Error("padre/madre no encontrados en las palomas importadas");
          }
          const fosterMaleId = mapPigeonRef(b.fosterMaleId);
          const fosterFemaleId = mapPigeonRef(b.fosterFemaleId);
          const useFosters = data.useFosters === true && !!fosterMaleId && !!fosterFemaleId;
          await tx.breeding.create({
            data: {
              ...(data as Record<string, unknown>),
              maleId,
              femaleId,
              fosterMaleId: useFosters ? fosterMaleId : null,
              fosterFemaleId: useFosters ? fosterFemaleId : null,
              useFosters,
              userId: user.id,
            } as never,
          });
          importedCount++;
        } catch (err) {
          skippedCount++;
          if (issues.length < 5) {
            issues.push({ entity: "breedings", index: i, error: err instanceof Error ? err.message : String(err) });
          }
        }
      }

      for (const key of ["treatments", "captures", "transactions"] as const) {
        const section = sections.find((s) => s.k === key)!;
        for (let i = 0; i < section.rows.length; i++) {
          const row = section.rows[i];
          try {
            const data = pickImportFields(row, key);
            for (const req of WHITELISTS[key].required) {
              if (!data[req]) throw new Error(`campo requerido "${req}" ausente`);
            }
            if (key === "transactions") {
              const value = Number(data.value);
              if (!Number.isFinite(value) || value <= 0) {
                throw new Error("value debe ser un número > 0");
              }
              data.value = value;
            }
            await tx[key].create({ data: { ...(data as Record<string, unknown>), userId: user.id } as never });
            importedCount++;
          } catch (err) {
            skippedCount++;
            if (issues.length < 5) {
              issues.push({ entity: key, index: i, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }
      }

      const listsSection = sections.find((s) => s.k === "configurableLists")!;
      for (let i = 0; i < listsSection.rows.length; i++) {
        const cl = listsSection.rows[i];
        try {
          const listType = typeof cl.listType === "string" ? cl.listType : null;
          const value = typeof cl.value === "string" ? cl.value : null;
          if (!listType || !value) throw new Error("listType/value ausentes");
          const sortOrder = Number.isFinite(Number(cl.sortOrder)) ? Number(cl.sortOrder) : 0;
          await tx.configurableList.upsert({
            where: {
              userId_listType_value: { userId: user.id, listType: listType as never, value },
            },
            update: { sortOrder },
            create: { listType: listType as never, value, sortOrder, userId: user.id },
          });
          importedCount++;
        } catch (err) {
          skippedCount++;
          if (issues.length < 5) {
            issues.push({ entity: "configurableLists", index: i, error: err instanceof Error ? err.message : String(err) });
          }
        }
      }
    });

    const success = skippedCount === 0;
    return NextResponse.json(
      {
        message: success
          ? "Datos importados exitosamente"
          : `Importación parcial: ${importedCount} registros importados, ${skippedCount} omitidos.`,
        success,
        imported: importedCount,
        skipped: skippedCount,
        issues,
        exportDate: body.exportDate || "Desconocida",
        appVersion: body.appVersion || "Desconocida",
      },
      { status: success ? 200 : 207 }
    );
  } catch (error) {
    console.error("Error al importar datos:", error);
    return NextResponse.json(
      {
        error:
          "Error interno del servidor al importar los datos. Verifica que el formato sea correcto.",
      },
      { status: 500 }
    );
  }
}
