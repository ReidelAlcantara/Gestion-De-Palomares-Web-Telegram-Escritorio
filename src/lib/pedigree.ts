// ============================================
// PEDIGREE (server-only) - PalomaGest v4.4.0 · V5 Fase B (5 generaciones)
// ============================================
// Árbol de ANCESTROS del ejemplar y cálculo de parentesco entre dos
// ejemplares. Sirve a:
//   - GET /api/pigeons/[id]/pedigree  (árbol visual del perfil + PDF)
//   - GET /api/pigeons/kinship        (aviso de consanguinidad al
//                                      elegir pareja en AddBreedingForm)
//
// V5 Fase B (plan V5 §4: «pedigrí 5 gen.»): el árbol pasa de 3 a 5
// generaciones (31 posiciones: 2 padres + 4 abuelos + 8 bisabuelos
// + 16 tatarabuelos). La RESPUESTA de la API añade `generations: 5`
// y el nodo `deep` (gen 4-5) como EXTENSIÓN aditiva: los clientes
// v4 siguen leyendo father/mother/abuelos sin romperse (compatibilidad
// primero, principio §2.1 del plan V5).
//
// Diseño:
//   - Carga por niveles con `id IN (...)` + filtro userId (mismas
//     rondas cortas con índice que v4.4.0, ahora 1+2+4+8+16).
//   - Filtro SIEMPRE por userId (los vínculos se validan propios desde
//     v4.2.0, pero filas pre-validación podrían apuntar afuera: no
//     filtrar filtraría nombres de palomas ajenas).
//   - Tumbas (deletedAt) excluidas: dejaron de existir en el palomar.
//     Las bajas (INACTIVE) SÍ cuentan: siguen siendo genealogía.
// ============================================
import { db } from '@/lib/db';

export interface PedigreeNode {
  id: string;
  name: string;
  color: string;
  breed: string | null;
  sex: string;
  role: string;
  ringNumber: string | null;
}

/** Un nodo de las generaciones 4-5 (bis/tatarabuelos), compacto. */
export interface DeepPedigreeNode {
  id: string;
  name: string;
  ringNumber: string | null;
  /** Posición en el árbol: índice 1-16 dentro de su generación. */
  slot: number;
}

export interface PedigreeTree {
  pigeon: PedigreeNode;
  father: PedigreeNode | null;
  mother: PedigreeNode | null;
  paternalGrandfather: PedigreeNode | null;
  paternalGrandmother: PedigreeNode | null;
  maternalGrandfather: PedigreeNode | null;
  maternalGrandmother: PedigreeNode | null;
  /** V5 Fase B: 1 = 3 generaciones (v4), 5 = pedigrí completo. */
  generations?: number;
  /** V5 Fase B: gen 4 (bisabuelos, 8 posiciones; null = hueco). */
  greatGrandparents?: (DeepPedigreeNode | null)[];
  /** V5 Fase B: gen 5 (tatarabuelos, 16 posiciones; null = hueco). */
  greatGreatGrandparents?: (DeepPedigreeNode | null)[];
}

const PEDIGREE_SELECT = {
  id: true,
  name: true,
  color: true,
  breed: true,
  sex: true,
  role: true,
  ringNumber: true,
  fatherId: true,
  motherId: true,
} as const;

/** Selector compacto para generaciones profundas (menos bytes). */
const DEEP_SELECT = {
  id: true,
  name: true,
  ringNumber: true,
  fatherId: true,
  motherId: true,
} as const;

type PedigreeRow = {
  id: string;
  name: string;
  color: string;
  breed: string | null;
  sex: string;
  role: string;
  ringNumber: string | null;
  fatherId: string | null;
  motherId: string | null;
};

type DeepRow = {
  id: string;
  name: string;
  ringNumber: string | null;
  fatherId: string | null;
  motherId: string | null;
};

function toNode(row: PedigreeRow): PedigreeNode {
  return {
    id: row.id,
    name: row.name,
    color: row.color,
    breed: row.breed,
    sex: row.sex,
    role: row.role,
    ringNumber: row.ringNumber,
  };
}

function toDeepNode(row: DeepRow, slot: number): DeepPedigreeNode {
  return { id: row.id, name: row.name, ringNumber: row.ringNumber, slot };
}

/** Carga por ids con filtro de usuario; ignora lo que no exista. */
async function loadByIds(ids: string[], userId: string): Promise<Map<string, PedigreeRow>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await db.pigeon.findMany({
    where: { id: { in: unique }, userId, deletedAt: null },
    select: PEDIGREE_SELECT,
  });
  return new Map(rows.map((r) => [r.id, r as PedigreeRow]));
}

/** Carga compacta para generaciones profundas (4-5). */
async function loadDeepByIds(ids: string[], userId: string): Promise<Map<string, DeepRow>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const rows = await db.pigeon.findMany({
    where: { id: { in: unique }, userId, deletedAt: null },
    select: DEEP_SELECT,
  });
  return new Map(rows.map((r) => [r.id, r as DeepRow]));
}

/**
 * Árbol de 5 generaciones del ejemplar (o null si no existe/es ajeno).
 * V5 Fase B: gen 1-3 con el CONTRATO v4.4.0 intacto (nombres de campo
 * idénticos — los clientes viejos no se rompen) y gen 4-5 como campos
 * NUEVOS opcionales (`greatGrandparents`/`greatGreatGrandparents`,
 * arrays de 8/16 con huecos null).
 */
export async function getPedigree(
  pigeonId: string,
  userId: string
): Promise<PedigreeTree | null> {
  const pigeonMap = await loadByIds([pigeonId], userId);
  const pigeonRow = pigeonMap.get(pigeonId);
  if (!pigeonRow) return null;

  // Gen 2: padre y madre
  const parentsMap = await loadByIds(
    [pigeonRow.fatherId, pigeonRow.motherId].filter(Boolean) as string[],
    userId
  );
  const father = pigeonRow.fatherId ? parentsMap.get(pigeonRow.fatherId) : undefined;
  const mother = pigeonRow.motherId ? parentsMap.get(pigeonRow.motherId) : undefined;

  // Gen 3: los cuatro abuelos
  const grandIds = [
    father?.fatherId, father?.motherId,
    mother?.fatherId, mother?.motherId,
  ].filter(Boolean) as string[];
  const grandsMap = await loadByIds(grandIds, userId);

  // Gen 4 (V5 Fase B): los ocho bisabuelos — padres de los abuelos
  const grandRows = grandIds
    .map((id) => grandsMap.get(id))
    .filter((g): g is PedigreeRow => Boolean(g));
  const greatIds = grandRows.flatMap((g) =>
    [g.fatherId, g.motherId].filter(Boolean) as string[]
  );
  const greatsMap = await loadDeepByIds(greatIds, userId);

  // Slot 1-8 en orden de lectura (abuelo paterno-paterno primero):
  // los huecos (null) conservan la posición del árbol visual
  const greatGrandparents: (DeepPedigreeNode | null)[] = [];
  for (const g of grandRows) {
    greatGrandparents.push(g.fatherId && greatsMap.has(g.fatherId)
      ? toDeepNode(greatsMap.get(g.fatherId)!, greatGrandparents.length + 1)
      : null);
    greatGrandparents.push(g.motherId && greatsMap.has(g.motherId)
      ? toDeepNode(greatsMap.get(g.motherId)!, greatGrandparents.length + 1)
      : null);
  }
  // rellenar hasta 8 si faltan abuelos (posiciones huecas explícitas)
  while (greatGrandparents.length < 8) greatGrandparents.push(null);

  // Gen 5 (V5 Fase B): los dieciséis tatarabuelos — padres de los bis
  const greatRows = [...greatsMap.values()];
  const greatGreatIds = greatRows.flatMap((g) =>
    [g.fatherId, g.motherId].filter(Boolean) as string[]
  );
  const greatGreatsMap = await loadDeepByIds(greatGreatIds, userId);

  const greatGreatGrandparents: (DeepPedigreeNode | null)[] = [];
  for (const g of greatRows) {
    greatGreatGrandparents.push(g.fatherId && greatGreatsMap.has(g.fatherId)
      ? toDeepNode(greatGreatsMap.get(g.fatherId)!, greatGreatGrandparents.length + 1)
      : null);
    greatGreatGrandparents.push(g.motherId && greatGreatsMap.has(g.motherId)
      ? toDeepNode(greatGreatsMap.get(g.motherId)!, greatGreatGrandparents.length + 1)
      : null);
  }
  while (greatGreatGrandparents.length < 16) greatGreatGrandparents.push(null);

  return {
    pigeon: toNode(pigeonRow),
    father: father ? toNode(father) : null,
    mother: mother ? toNode(mother) : null,
    paternalGrandfather: father?.fatherId && grandsMap.has(father.fatherId)
      ? toNode(grandsMap.get(father.fatherId)!)
      : null,
    paternalGrandmother: father?.motherId && grandsMap.has(father.motherId)
      ? toNode(grandsMap.get(father.motherId)!)
      : null,
    maternalGrandfather: mother?.fatherId && grandsMap.has(mother.fatherId)
      ? toNode(grandsMap.get(mother.fatherId)!)
      : null,
    maternalGrandmother: mother?.motherId && grandsMap.has(mother.motherId)
      ? toNode(grandsMap.get(mother.motherId)!)
      : null,
    // V5 Fase B: extensión aditiva (ver cabecera del archivo)
    generations: 5,
    greatGrandparents,
    greatGreatGrandparents,
  };
}

// ============================================
// PARENTESCO (consanguinidad) — mejora 4
// ============================================
export interface CommonAncestor {
  id: string;
  name: string;
  viaA: string; // cómo llega desde A ("padre", "abuelo paterno"...)
  viaB: string;
}

export interface KinshipResult {
  related: boolean;
  /** Texto listo para mostrar ("hermanos", "padre e hija", ...) */
  relationship: string | null;
  commonAncestors: CommonAncestor[];
  /** true si los análisis no pudieron hacerse (paloma inexistente) */
  unknown: boolean;
}

const VIA_LABELS = {
  self: 'la propia paloma',
  father: 'padre',
  mother: 'madre',
  paternalGrandfather: 'abuelo paterno',
  paternalGrandmother: 'abuela paterna',
  maternalGrandfather: 'abuelo materno',
  maternalGrandmother: 'abuela materna',
} as const;

type AncestorPath = { id: string; via: keyof typeof VIA_LABELS };

/** ids de la paloma y sus ancestros (hasta 3 generaciones) con su vía. */
function ancestorPaths(tree: NonNullable<Awaited<ReturnType<typeof getPedigree>>>): AncestorPath[] {
  return [
    { id: tree.pigeon.id, via: 'self' },
    { id: tree.father?.id ?? '', via: 'father' },
    { id: tree.mother?.id ?? '', via: 'mother' },
    { id: tree.paternalGrandfather?.id ?? '', via: 'paternalGrandfather' },
    { id: tree.paternalGrandmother?.id ?? '', via: 'paternalGrandmother' },
    { id: tree.maternalGrandfather?.id ?? '', via: 'maternalGrandfather' },
    { id: tree.maternalGrandmother?.id ?? '', via: 'maternalGrandmother' },
  ].filter((p): p is AncestorPath => p.id !== '');
}

/** Nombres legibles de ambos árboles para describir el parentesco. */
function nameOf(tree: NonNullable<Awaited<ReturnType<typeof getPedigree>>>, id: string): string {
  const all = [
    tree.pigeon, tree.father, tree.mother,
    tree.paternalGrandfather, tree.paternalGrandmother,
    tree.maternalGrandfather, tree.maternalGrandmother,
  ].filter(Boolean) as PedigreeNode[];
  return all.find((n) => n.id === id)?.name ?? 'desconocido';
}

/**
 * Parentesco entre dos ejemplares del MISMO usuario, hasta 3
 * generaciones. No juzga: informa. El aviso final (recomendar o no el
 * cruce) es decisión del criador — la app colombófila real consiente
 * cruces entre parientes con control.
 */
export async function getKinship(
  aId: string,
  bId: string,
  userId: string
): Promise<KinshipResult> {
  const [treeA, treeB] = await Promise.all([
    getPedigree(aId, userId),
    getPedigree(bId, userId),
  ]);
  if (!treeA || !treeB) {
    return { related: false, relationship: null, commonAncestors: [], unknown: true };
  }

  // ¿B es ancestro de A (o viceversa)? — cruce ascendiente/descendiente
  const pathsA = ancestorPaths(treeA);
  const pathsB = ancestorPaths(treeB);
  const direct = pathsA.find(
    (p) => p.via !== 'self' && (p.id === bId)
  );
  const directReverse = pathsB.find(
    (p) => p.via !== 'self' && (p.id === aId)
  );
  // direct: B es ancestro de A → "B es {vía} de A"
  if (direct) {
    return {
      related: true,
      relationship: `${nameOf(treeA, direct.id)} es ${VIA_LABELS[direct.via]} de ${treeA.pigeon.name}`,
      commonAncestors: [{
        id: direct.id,
        name: nameOf(treeA, direct.id),
        viaA: VIA_LABELS[direct.via],
        viaB: 'la propia paloma',
      }],
      unknown: false,
    };
  }
  // directReverse: A es ancestro de B → "A es {vía} de B"
  if (directReverse) {
    return {
      related: true,
      relationship: `${nameOf(treeB, directReverse.id)} es ${VIA_LABELS[directReverse.via]} de ${treeB.pigeon.name}`,
      commonAncestors: [{
        id: directReverse.id,
        name: nameOf(treeB, directReverse.id),
        viaA: 'la propia paloma',
        viaB: VIA_LABELS[directReverse.via],
      }],
      unknown: false,
    };
  }

  // Ancestros comunes: mapear id → vías en cada lado
  const mapA = new Map<string, string[]>();
  for (const p of pathsA) {
    if (p.via === 'self') continue;
    mapA.set(p.id, [...(mapA.get(p.id) ?? []), VIA_LABELS[p.via]]);
  }
  const common: CommonAncestor[] = [];
  for (const p of pathsB) {
    if (p.via === 'self') continue;
    const viasA = mapA.get(p.id);
    if (viasA) {
      common.push({
        id: p.id,
        name: nameOf(treeB, p.id),
        viaA: viasA.join(' y '),
        viaB: VIA_LABELS[p.via],
      });
    }
  }

  if (common.length === 0) {
    return { related: false, relationship: null, commonAncestors: [], unknown: false };
  }

  // Clasificar la relación por el grado del ancestro compartido
  const isParentLevel = (via: string) => via === 'padre' || via === 'madre';
  const bothParentsShared =
    common.length >= 2 &&
    common.filter((c) => isParentLevel(c.viaA) && isParentLevel(c.viaB)).length >= 2;
  const oneParentShared =
    common.some((c) => isParentLevel(c.viaA) && isParentLevel(c.viaB));

  let relationship: string;
  if (bothParentsShared) relationship = 'hermanos (comparten padre y madre)';
  else if (oneParentShared) relationship = 'medio hermanos (comparten un progenitor)';
  else relationship = 'parientes (comparten ascendientes)';

  return { related: true, relationship, commonAncestors: common, unknown: false };
}
