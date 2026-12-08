// ============================================
// GENÉTICA — ADAPTADOR DE BD (V5 Fase B, plan V5 §5 P1)
// ============================================
// Une el motor puro (genetics.ts) con Prisma: carga el pedigrí del
// usuario en TRES rondas acotadas por índice (misma técnica que
// pedigree.ts v4.4.0: 1+2+4+8+16 consultas cortas con índice userId
// — no un grafo recursivo descontrolado sobre serverless).
//
// SEGURIDAD (regla de todo el repo): filtro SIEMPRE por userId; las
// tumbas (deletedAt) se excluyen; las bajas (INACTIVE) SÍ cuentan
// porque siguen siendo genealogía del palomar.
//
// COI cacheado (plan §5: "COI recalculado por trabajo programado"):
// computeCoiForPigeon escribe Pigeon.coi/coiComputedAt/coiDepth para
// que el listado no recalcule en cada tarjeta; el cron
// /api/genetics/recompute lo invoca en lote.
// ============================================
import { db } from '@/lib/db';
import {
  computeCoi,
  computePairCoi,
  type PedigreeMember,
} from '@/lib/genetics';

/** Profundidad de pedigrí del P1 (plan V5: 5 generaciones). */
export const PEDIGREE_DEPTH = 5;

/** Selector mínimo que cargamos de cada ejemplar (nada de PII extra). */
const GENETICS_SELECT = {
  id: true,
  name: true,
  fatherId: true,
  motherId: true,
} as const;

type GeneticsRow = {
  id: string;
  name: string;
  fatherId: string | null;
  motherId: string | null;
};

/**
 * Carga el pedigrí completo (hasta PEDIGREE_DEPTH generaciones) de un
 * ejemplar: rondas 1+2+4+8+16 con `id IN (...)` + filtro userId.
 * Devuelve el mapa id→miembro del MOTOR PURO.
 */
export async function loadPedigreeMap(
  pigeonId: string,
  userId: string,
  depth = PEDIGREE_DEPTH
): Promise<Map<string, PedigreeMember>> {
  const byId = new Map<string, PedigreeMember>();
  let frontier: string[] = [pigeonId];
  for (let level = 0; level <= depth && frontier.length > 0; level++) {
    const missing = frontier.filter((id) => !byId.has(id));
    if (missing.length > 0) {
      const rows = await db.pigeon.findMany({
        where: { id: { in: missing }, userId, deletedAt: null },
        select: GENETICS_SELECT,
      });
      for (const r of rows as GeneticsRow[]) {
        byId.set(r.id, { id: r.id, name: r.name, fatherId: r.fatherId, motherId: r.motherId });
      }
    }
    // siguiente frontera: padres de los recién cargados
    frontier = frontier
      .map((id) => byId.get(id))
      .filter((m): m is PedigreeMember => Boolean(m))
      .flatMap((m) => [m.fatherId, m.motherId])
      .filter((pid): pid is string => Boolean(pid) && !byId.has(pid as string))
      .filter((pid, i, arr) => arr.indexOf(pid) === i); // dedupe
  }
  return byId;
}

/**
 * COI de un ejemplar + actualización de la cache de la columna.
 * Lo llaman el cron y la ruta GET (la primera lectura repuebla la
 * cache si el linaje cambió — updatedAt como sello barato).
 */
export async function computeCoiForPigeon(
  pigeonId: string,
  userId: string
): Promise<{ coi: number | null; commonAncestors: { id: string; name: string; viaFather: number; viaMother: number }[] } | null> {
  const byId = await loadPedigreeMap(pigeonId, userId);
  if (!byId.has(pigeonId)) return null; // ajeno o inexistente
  const result = computeCoi(pigeonId, byId, PEDIGREE_DEPTH);

  // repoblar la cache de columna (solo si cambió: no despertar writes
  // innecesarios en Neon serverless por lecturas idénticas)
  await db.pigeon.updateMany({
    where: {
      id: pigeonId,
      userId,
      OR: [{ coi: { not: result.coi } }, { coi: null }],
    },
    data: {
      coi: result.coi,
      coiComputedAt: new Date(),
      coiDepth: PEDIGREE_DEPTH,
    },
  });
  return { coi: result.coi, commonAncestors: result.commonAncestors };
}

/**
 * COI de pareja con la tabla de cache (PigeonKinshipCache):
 *   - clave (aId,bId) ORDENADA (macho×hembra y hembra×macho = 1 fila)
 *   - sellos aAncestorsAt/bAncestorsAt = updatedAt de cada ejemplar:
 *     si el linaje de cualquiera cambió desde el cálculo, la entrada
 *     está vencida y se recalcula.
 * Devuelve el COI esperado de la descendencia + explicación.
 */
export interface PairCoiDbResult {
  expectedCoi: number;
  relationship: number;
  commonAncestors: { id: string; name: string; viaA: number; viaB: number }[];
  multiplePaths: boolean;
  cached: boolean;
}

export async function computePairCoiForPigeons(
  aId: string,
  bId: string,
  userId: string
): Promise<PairCoiDbResult | null> {
  // ambos ejemplares deben existir y ser del usuario
  const pair = await db.pigeon.findMany({
    where: { id: { in: [aId, bId] }, userId, deletedAt: null },
    select: { id: true, updatedAt: true },
  });
  if (pair.length < 2) return null;
  const aUpdatedAt = pair.find((p) => p.id === aId)!.updatedAt;
  const bUpdatedAt = pair.find((p) => p.id === bId)!.updatedAt;

  // clave ordenada del par (misma fila para ambos órdenes)
  const [loId, hiId] = aId < bId ? [aId, bId] : [bId, aId];

  // ¿cache fresca? (sellos coinciden EXACTAMENTE con updatedAt actual)
  const cachedEntry = await db.pigeonKinshipCache.findUnique({
    where: { userId_aId_bId: { userId, aId: loId, bId: hiId } },
  });
  if (
    cachedEntry &&
    cachedEntry.aAncestorsAt.getTime() === aUpdatedAt.getTime() &&
    cachedEntry.bAncestorsAt.getTime() === bUpdatedAt.getTime()
  ) {
    return {
      expectedCoi: cachedEntry.coi,
      relationship: cachedEntry.coi * 2,
      commonAncestors: [], // la cache no guarda la explicación: se recalcula solo si el usuario la pide
      multiplePaths: false,
      cached: true,
    };
  }

  // cálculo fresco: pedigrí de AMBOS en un solo mapa (los ancestros
  // compartidos se cargan una vez)
  const byId = new Map<string, PedigreeMember>();
  const [mapA, mapB] = await Promise.all([
    loadPedigreeMap(aId, userId),
    loadPedigreeMap(bId, userId),
  ]);
  for (const [k, v] of mapA) byId.set(k, v);
  for (const [k, v] of mapB) byId.set(k, v);

  const result = computePairCoi(aId, bId, byId, PEDIGREE_DEPTH);

  // upsert de la cache (explicación de sellos arriba)
  await db.pigeonKinshipCache.upsert({
    where: { userId_aId_bId: { userId, aId: loId, bId: hiId } },
    create: {
      userId,
      aId: loId,
      bId: hiId,
      coi: result.expectedCoi,
      aAncestorsAt: aId < bId ? aUpdatedAt : bUpdatedAt,
      bAncestorsAt: aId < bId ? bUpdatedAt : aUpdatedAt,
    },
    update: {
      coi: result.expectedCoi,
      aAncestorsAt: aId < bId ? aUpdatedAt : bUpdatedAt,
      bAncestorsAt: aId < bId ? bUpdatedAt : aUpdatedAt,
      computedAt: new Date(),
    },
  });

  return {
    expectedCoi: result.expectedCoi,
    relationship: result.relationship,
    commonAncestors: result.commonAncestors,
    multiplePaths: result.multiplePaths,
    cached: false,
  };
}
