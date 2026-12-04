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
import { readJsonWithByteLimit, BodyTooLargeError, BodyNotJsonError } from "@/lib/body-limit";

const MAX_TOTAL_RECORDS = 5000;
// v4.25.0 (N-10, auditoría 4.24.0 — P2): tope DURO de bytes del body,
// aplicado por stream ANTES de parsear. El límite de 5.000 REGISTROS no
// protegía el parseo: un JSON con pocos registros y estructuras anidadas
// gigantes consumía memoria antes de la validación de cantidad. 5.000
// registros completos caben de sobra en ~25 MB (los respaldos reales
// rondan unas decenas de KB por sección); con Content-Length ausente
// (chunked) el tope se aplica trozo a trozo (ver src/lib/body-limit.ts).
const MAX_BODY_BYTES = 25 * 1024 * 1024;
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

    // v4.25.0 (N-10): lectura con tope de bytes ANTES de parsear — el
    // rechazo 413 llega sin consumir la memoria del JSON completo.
    const body = await readJsonWithByteLimit<Record<string, unknown>>(request, MAX_BODY_BYTES);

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

    // v4.3.3 (P1-22) + v4.9.0 (PG-17): versión del ESQUEMA de respaldo.
    // Los respaldos pre-v4.3.3 no traen schemaVersion → se tratan como 1.
    // Un respaldo de una versión FUTURA no se importa a ciegas: el
    // formato puede ser incompatible y fallar a mitad con estado parcial.
    // v4.3.19 (N-01): v3 = respaldos que incluyen Pigeon.ringNumber.
    // v4.9.0 (PG-16/PG-17): v4 = incluye manifest (conteos/truncados).
    const IMPORT_SCHEMA_VERSION = 4;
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

    // v4.9.0 (PG-17, auditoría 2026-11-28): secciones restaurables
    // AMPLIADAS — el respaldo y la restauración vuelven a ser simétricos
    // (los respaldos v3 traían treatmentPigeons/monthlyStatistics/
    // profileHistory sin que el import los restaurara). notifications y
    // licenses siguen siendo solo referencia (documentado en el manifest
    // del respaldo: el licenseKey es un secreto y los avisos se
    // regeneran con el uso).
    const sections = (["pigeons", "breedings", "treatments", "captures", "transactions", "configurableLists", "treatmentPigeons", "monthlyStatistics", "profileHistory"] as const)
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
    const treatmentIdMap = new Map<string, string>();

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

      // v4.9.0 (PG-17, bug latente descubierto al implementar la
      // restauración simétrica): el código usaba tx[key] con el nombre
      // de la SECCIÓN en plural ('treatments', 'captures',
      // 'transactions') — los modelos Prisma son SINGULARES (tx.treatment,
      // tx.capture, tx.transaction), así que tx[key] era undefined y
      // TODAS las filas de esas tres secciones saltaban al catch y se
      // contaban como «omitidas»: el import real nunca restauró
      // tratamientos, capturas ni transacciones.
      const SECTION_MODELS = {
        treatments: 'treatment',
        captures: 'capture',
        transactions: 'transaction',
      } as const;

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
            // El accessor se tipa explícito: la unión de firmas create de
            // los tres modelos no es directamente asignable a un callable
            // único para TS (las tres aceptan exactamente estos args).
            // (OJO: nunca llamarla `model` — regla de Next
            // no-assign-module-variable.)
            const targetModel = tx[SECTION_MODELS[key]] as unknown as {
              create: (args: { data: Record<string, unknown>; select?: { id: true } }) => Promise<{ id: string }>;
            };
            const created = await targetModel.create({
              data: { ...(data as Record<string, unknown>), userId: user.id },
              select: { id: true },
            });
            // v4.9.0 (PG-17): id map de tratamientos — lo usa la
            // restauración de treatmentPigeons más abajo
            if (key === "treatments" && typeof row.id === "string") {
              treatmentIdMap.set(row.id, created.id);
            }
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

      // ─────────────────────────────────────────────
      // v4.9.0 (PG-17, auditoría 2026-11-28): secciones que el export
      // incluía pero el import DESCARTABA en silencio. Ahora se
      // restauran con remapeo de ids (las FK apuntan a los registros
      // NUEVOS creados arriba, no a los ids viejos del respaldo).
      // ─────────────────────────────────────────────

      // treatmentPigeons: asociaciones tratamiento↔paloma (remapeadas)
      {
        const tpSection = sections.find((s) => s.k === "treatmentPigeons")!;
        for (let i = 0; i < tpSection.rows.length; i++) {
          const tp = tpSection.rows[i];
          try {
            const oldTreatmentId = typeof tp.treatmentId === "string" ? tp.treatmentId : null;
            const oldPigeonId = typeof tp.pigeonId === "string" ? tp.pigeonId : null;
            if (!oldTreatmentId || !oldPigeonId) throw new Error("treatmentId/pigeonId ausentes");
            const treatmentId = treatmentIdMap.get(oldTreatmentId);
            const pigeonId = pigeonIdMap.get(oldPigeonId);
            if (!treatmentId || !pigeonId) {
              throw new Error("tratamiento o paloma referenciados no están en el respaldo");
            }
            await tx.treatmentPigeon.create({
              data: { treatmentId, pigeonId },
            });
            importedCount++;
          } catch (err) {
            skippedCount++;
            if (issues.length < 5) {
              issues.push({ entity: "treatmentPigeons", index: i, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }
      }

      // monthlyStatistics: snapshots mensuales (upsert por año/mes)
      {
        const msSection = sections.find((s) => s.k === "monthlyStatistics")!;
        for (let i = 0; i < msSection.rows.length; i++) {
          const ms = msSection.rows[i];
          try {
            const year = Number(ms.year);
            const month = Number(ms.month);
            if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
              throw new Error("year/month inválidos");
            }
            const fields = [
              "totalPigeons", "activePigeons", "inactivePigeons", "totalCaptures",
              "totalBreeding", "completedBreeding", "totalTreatments",
            ] as const;
            const data: Record<string, number> = {};
            for (const f of fields) {
              const n = Number(ms[f]);
              data[f] = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
            }
            const money = (v: unknown) => {
              const n = Number(v);
              return Number.isFinite(n) && n >= 0 ? n : 0;
            };
            await tx.monthlyStatistics.upsert({
              where: { userId_year_month: { userId: user.id, year, month } },
              update: {
                ...data,
                totalIncome: money(ms.totalIncome),
                totalExpenses: money(ms.totalExpenses),
              },
              create: {
                userId: user.id,
                year,
                month,
                ...data,
                totalIncome: money(ms.totalIncome),
                totalExpenses: money(ms.totalExpenses),
              },
            });
            importedCount++;
          } catch (err) {
            skippedCount++;
            if (issues.length < 5) {
              issues.push({ entity: "monthlyStatistics", index: i, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }
      }

      // profileHistory: historial de vida de cada paloma (pigeonId remapeado)
      {
        const phSection = sections.find((s) => s.k === "profileHistory")!;
        for (let i = 0; i < phSection.rows.length; i++) {
          const ph = phSection.rows[i];
          try {
            const oldPigeonId = typeof ph.pigeonId === "string" ? ph.pigeonId : null;
            if (!oldPigeonId) throw new Error("pigeonId ausente");
            const pigeonId = pigeonIdMap.get(oldPigeonId);
            if (!pigeonId) throw new Error("paloma referenciada no está en el respaldo");
            const historyModule = typeof ph.module === "string" ? ph.module : "";
            const action = typeof ph.action === "string" ? ph.action : "";
            const summary = typeof ph.summary === "string" ? ph.summary.slice(0, 500) : "";
            if (!historyModule || !action || !summary) throw new Error("module/action/summary ausentes");
            const relatedId = typeof ph.relatedId === "string" ? ph.relatedId.slice(0, 64) : null;
            const metadata = typeof ph.metadata === "string" ? ph.metadata.slice(0, 4000) : null;
            const createdAt =
              typeof ph.createdAt === "string" && !Number.isNaN(Date.parse(ph.createdAt))
                ? new Date(ph.createdAt)
                : new Date();
            await tx.pigeonProfileHistory.create({
              data: { pigeonId, module: historyModule as never, action: action as never, summary, relatedId, metadata, createdAt },
            });
            importedCount++;
          } catch (err) {
            skippedCount++;
            if (issues.length < 5) {
              issues.push({ entity: "profileHistory", index: i, error: err instanceof Error ? err.message : String(err) });
            }
          }
        }
      }
    });

    const success = skippedCount === 0;
    // v4.9.0 (PG-17): el resumen reporta también qué secciones del
    // respaldo NO se restauran (referenciales), para que el usuario
    // sepa exactamente qué recuperó.
    const informational = {
      notifications: "no se restauran (histórico de avisos — se regeneran con el uso)",
      licenses: "no se restauran (credenciales excluidas del respaldo por seguridad)",
    };
    return NextResponse.json(
      {
        message: success
          ? "Datos importados exitosamente"
          : `Importación parcial: ${importedCount} registros importados, ${skippedCount} omitidos.`,
        success,
        imported: importedCount,
        skipped: skippedCount,
        issues,
        notRestored: informational,
        exportDate: body.exportDate || "Desconocida",
        appVersion: body.appVersion || "Desconocida",
      },
      { status: success ? 200 : 207 }
    );
  } catch (error) {
    // v4.25.0 (N-10): el rechazo por tamaño/JSON inválido del lector
    // con tope NO es un 500 — respuesta 413/400 clara y sin stack.
    if (error instanceof BodyTooLargeError) {
      return NextResponse.json(
        { error: error.message },
        { status: 413 }
      );
    }
    if (error instanceof BodyNotJsonError) {
      return NextResponse.json(
        { error: "El archivo de respaldo no es un JSON válido." },
        { status: 400 }
      );
    }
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
