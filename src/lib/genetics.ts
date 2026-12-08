// ============================================
// GENÉTICA DE PALOMARES — COI (V5 Fase B, plan V5 §5 P1)
// ============================================
// Motor PURO de parentesco/consanguinidad: sin BD, sin React, sin
// efectos — testeable con vitest sin jsdom (mismo patrón que i18n.ts).
// Las rutas API y el cron lo consumen; el frontend solo recibe
// resultados ya calculados.
//
// QUÉ CALCULA:
//   - COI (coeficiente de consanguinidad) de UN ejemplar: probabilidad
//     de que sus dos alelos en un locus sean idénticos por descendencia
//     (Wright, 1922). Se calcula con el ALGORITMO TABULAR (Emik & Terrill,
//     1949) — el estándar de la genética animal: una matriz de
//     parentesco n×n que se llena por filas usando las ya calculadas.
//   - COI esperado de la DESCENDENCIA de una pareja (futuro pichón):
//     es el parentesco (relationship) entre macho y hembra: F_hijo =
//     φ(macho, hembra)/2... NO — exacto: F_descendencia = φ(a,b)/2
//     SOLO si a y b no están consanguíneos ellos mismos; el tabular
//     resuelve el caso general sin suposición: el COI del hipotético
//     hijo X con padres a y b es la fórmula de la diagonal:
//     F_X = (φ_aa + φ_bb)/8 + φ_ab/2 ... y como φ incluye el propio
//     inbreeding de a y b (φ_xx = 1+F_x), la fórmula clásica queda:
//     F_X = (1/2)·φ_ab cuando no hay duplicidad de ancestros más el
//     término de consanguinidad de los padres. Implementamos la forma
//     canónica del tabular: el hijo imaginario se añade como fila n+1
//     y se lee su diagonal.
//
// PRECISIÓN DEL ALGORITMO TABULAR (por qué este y no "sumas de caminos"):
//   - El método de caminos (path counting) necesita enumerar TODOS los
//     caminos de cada ancestro común sin repetir nodos: con 5
//     generaciones y ancestros repetidos (un mismo reproductor en
//     varias posiciones — justo el caso de los palomares de raza) la
//     enumeración explota combinatoriamente y es fácil contar dos
//     veces el mismo camino.
//   - El tabular llena la matriz por filas ya resueltas y NUNCA
//     recuenta: a_ij = (a_{f(i),j} + a_{m(i),j})/2 con la convención
//     de que las columnas de los ancestros de j mayores que i valen
//     (1+F_j)/2. Coste O(n²) con n = ejemplares del pedigrí y error
//     de redondeo acotado al double de cada fila.
//
// LÍMITE DE 5 GENERACIONES (regla de producto): el plan V5 fija el
// pedigrí a 5 generaciones (31 posiciones). El COI se calcula sobre
// ese subárbal: los ancestros más allá no se registran en el nicho
// colombófilo cubano con frecuencia y meterlos adivinados infla el
// número (principio "no inventar datos" del plan §2).
// ============================================

/** Fila mínima del pedigrí que el motor necesita (adaptador de BD). */
export interface PedigreeMember {
  id: string;
  fatherId: string | null;
  motherId: string | null;
  /** Nombre para explicaciones legibles (opcional en cálculo puro). */
  name?: string;
}

/** Resultado del COI de un ejemplar. */
export interface CoiResult {
  /** COI 0–1 (null si no hay ancestros conocidos: nada que calcular). */
  coi: number | null;
  /** Generaciones reales disponibles del pedigrí (1 = solo el propio). */
  generations: number;
  /** Número de posiciones del árbol con ejemplar conocido (de 31). */
  knownPositions: number;
  /** Ancestros comunes al lado paterno y materno (causa del COI). */
  commonAncestors: { id: string; name: string; viaFather: number; viaMother: number }[];
}

/**
 * Construye el mapa de miembros del pedigrí y devuelve la lista
 * plana (orden no importa para el tabular).
 * SEMÁNTICA de maxDepth (regla del plan V5 «pedigrí 5 gen.»): número
 * TOTAL de generaciones del certificado — la raíz ES la generación 1.
 * Un pedigrí de 5 generaciones son las 31 posiciones clásicas: raíz +
 * 2 padres + 4 abuelos + 8 bisabuelos + 16 tatarabuelos (4 niveles de
 * ancestros). Iterar `depth < maxDepth` corta exactamente ahí: el
 * ancestro del nivel 5 (tataratarabuelo) NO entra — el COI queda
 * alineado con el árbol que el criador VE en el perfil.
 */
export function collectPedigree(
  rootId: string,
  byId: ReadonlyMap<string, PedigreeMember>,
  maxDepth = 5
): PedigreeMember[] {
  const seen = new Set<string>();
  const members: PedigreeMember[] = [];

  // BFS por niveles: nivel 0 = el propio, nivel k = ancestros a k saltos
  let level: { id: string | null }[] = [{ id: rootId }];
  for (let depth = 0; depth < maxDepth; depth++) {
    const nextLevel: { id: string | null }[] = [];
    for (const slot of level) {
      if (!slot.id || seen.has(slot.id)) {
        // posición desconocida o ya visitada: se rellenan hijos nulos
        // (el mismo ejemplar repetido en el árbol cuenta UNA vez para
        // el tabular; su valor de parentesco ya refleja el duplicado)
        nextLevel.push({ id: null }, { id: null });
        continue;
      }
      seen.add(slot.id);
      const m = byId.get(slot.id);
      if (!m) continue; // id referenciado pero fila no cargada: hueco
      members.push(m);
      nextLevel.push({ id: m.fatherId }, { id: m.motherId });
    }
    level = nextLevel;
  }
  return members;
}

/**
 * ALGORITMO TABULAR (Emik & Terrill 1949) — núcleo del P1.
 * Devuelve la matriz de parentesco φ (relación aditiva) de Wright.
 * Filas = miembros; φ(i,j) = 2·a_ij donde a es la relación aditiva
 * clásica. Diagonal: φ(i,i) = 1 + F_i (F_i = COI del propio).
 *
 * IMPLEMENTACIÓN: recursión con MEMORIA (memo sobre pares i<j con
 * orden canónico) — equivalente matemático a la matriz por filas,
 * pero sin materializar O(n²) celdas cuando solo se necesitan unas
 * pocas (el planificador consulta pares sueltos, no la matriz entera).
 *   φ(i,j) con i,j sin padre/madre conocido: 0 si i≠j, 1 si i=j.
 *   φ(i,j) = (φ(father(i), j) + φ(mother(i), j)) / 2
 *   φ(i,i) = 1 + (φ(father(i), mother(i)) / 2)
 * Miembro sin padres conocidos: φ(i,i)=1 (F=0, fundador del linaje).
 */
export function kinshipMatrix(
  members: readonly PedigreeMember[]
): Map<string, number> {
  // índice por id para resolución de padres
  const byId = new Map(members.map((m) => [m.id, m]));
  const memo = new Map<string, number>();

  /** φ(i,j) con fila SIEMPRE del miembro con padres conocidos. */
  function phiRaw(aId: string, bId: string): number {
    if (aId === bId) {
      const a = byId.get(aId);
      if (!a || (!a.fatherId && !a.motherId)) return 1; // fundador: F=0
      if (a.fatherId && a.motherId) {
        // F_i = φ(padre,madre)/2 → φ(i,i) = 1 + F_i
        return 1 + phiRaw(a.fatherId, a.motherId) / 2;
      }
      return 1; // un solo padre conocido: sin cruz de padres, F=0
    }
    const [x, y] = aId < bId ? [aId, bId] : [bId, aId];
    const key = `${x}|${y}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;

    // FILA DEL MÁS JOVEN (corrección del tabular): la recurrencia
    // φ(i,j) = (φ(padre_i, j) + φ(madre_i, j))/2 exige que i sea
    // DESCENDIENTE (con padres). Si el menor id resulta ser el
    // ANCESTRO (sin padres), se evalúa la fila del otro miembro:
    // elegirlo a él hace que el ancestro quede como COLUMNA (donde
    // su valor ya está resuelto) y la suma converja. Elegir por id
    // (bug original) devolvía 0 para pares abuelo↔nieto y colapsaba
    // la diagonal a 1 (COI siempre 0).
    const xMember = byId.get(x);
    const yMember = byId.get(y);
    const xHasParents = Boolean(xMember && (xMember.fatherId || xMember.motherId));
    const yHasParents = Boolean(yMember && (yMember.fatherId || yMember.motherId));
    const child = xHasParents ? xMember : yHasParents ? yMember : null;
    const other = child === xMember ? y : x;
    if (!child) {
      memo.set(key, 0);
      return 0;
    }
    let sum = 0;
    if (child.fatherId) sum += phiRaw(child.fatherId, other);
    if (child.motherId) sum += phiRaw(child.motherId, other);
    // convención tabular: dividir siempre entre 2 (padre desconocido
    // aporta 0); mantiene la escala de Wright intacta con huecos
    const value = sum / 2;
    memo.set(key, value);
    return value;
  }

  const result = new Map<string, number>();
  for (const m of members) {
    result.set(m.id, phiRaw(m.id, m.id));
  }
  return result;
}

/**
 * COI de un ejemplar con pedigrí hasta 5 generaciones.
 * F_i = φ(i,i) − 1 (la diagonal menos el 1 base).
 */
export function computeCoi(
  rootId: string,
  byId: ReadonlyMap<string, PedigreeMember>,
  maxDepth = 5
): CoiResult {
  // posiciones del árbol por nivel para detectar ancestros comunes
  // (quién aparece por ambas ramas: la causa legible del COI)
  const fatherSide = ancestorIds(rootId, byId, 'father', maxDepth);
  const motherSide = ancestorIds(rootId, byId, 'mother', maxDepth);

  const members = collectPedigree(rootId, byId, maxDepth);
  if (members.length <= 1) {
    return {
      coi: null,
      generations: 1,
      knownPositions: members.length,
      commonAncestors: [],
    };
  }
  const diagonal = kinshipMatrix(members);
  const selfPhi = diagonal.get(rootId) ?? 1;
  const coi = selfPhi - 1;

  // Ancestros comunes por ambas vías (explicación del número)
  const common: CoiResult['commonAncestors'][number][] = [];
  for (const [id, viaFather] of fatherSide) {
    const viaMother = motherSide.get(id);
    if (viaMother !== undefined) {
      common.push({
        id,
        name: byId.get(id)?.name ?? id,
        viaFather,
        viaMother,
      });
    }
  }

  return {
    coi: coi > 0 ? Number(coi.toFixed(6)) : coi === 0 ? 0 : coi,
    generations: maxDepth,
    knownPositions: members.length,
    commonAncestors: common,
  };
}

/** ids de ancestros por una vía (padre o madre) con su generación. */
function ancestorIds(
  rootId: string,
  byId: ReadonlyMap<string, PedigreeMember>,
  side: 'father' | 'mother',
  maxDepth: number
): Map<string, number> {
  const out = new Map<string, number>();
  const root = byId.get(rootId);
  if (!root) return out;
  const first = side === 'father' ? root.fatherId : root.motherId;
  if (!first) return out;

  // BFS descendiendo SOLO por la rama del lado elegido
  let level: { id: string | null; gen: number }[] = [{ id: first, gen: 1 }];
  while (level.length > 0) {
    const next: { id: string | null; gen: number }[] = [];
    for (const slot of level) {
      if (!slot.id) continue;
      if (!out.has(slot.id)) out.set(slot.id, slot.gen);
      const m = byId.get(slot.id);
      if (!m || slot.gen >= maxDepth) continue;
      next.push({ id: m.fatherId, gen: slot.gen + 1 });
      next.push({ id: m.motherId, gen: slot.gen + 1 });
    }
    level = next;
  }
  return out;
}

// ============================================
// COI DE PAREJA (planificador) — COI esperado del futuro pichón
// ============================================
export interface PairCoiResult {
  /** COI esperado de la descendencia 0–1 (0 si no comparten ancestros). */
  expectedCoi: number;
  /** φ(macho,hembra): parentesco entre los progenitores (0–1). */
  relationship: number;
  /** Ancestros comunes con la generación a la que aparece por cada lado. */
  commonAncestors: { id: string; name: string; viaA: number; viaB: number }[];
  /** Verdadero si algún ancestro común aparece 2+ generaciones arriba. */
  multiplePaths: boolean;
}

/**
 * COI esperado de la descendencia de una pareja: F_hijo = φ(a,b)/2
 * (fórmula clásica; si a o b son ellos mismos consanguíneos, su F ya
 * está dentro de φ vía la diagonal — el tabular lo resuelve solo).
 */
export function computePairCoi(
  aId: string,
  bId: string,
  byId: ReadonlyMap<string, PedigreeMember>,
  maxDepth = 5
): PairCoiResult {
  if (aId === bId) {
    // pareja consigo mismo: no es un cruce válido (la UI jamás lo manda)
    return { expectedCoi: 1, relationship: 1, commonAncestors: [], multiplePaths: false };
  }

  // recolectar el pedigrí conjunto (a y b comparten el mismo mapa)
  const members = [
    ...collectPedigree(aId, byId, maxDepth),
    ...collectPedigree(bId, byId, maxDepth),
  ];
  // deduplicar por id (el mismo ancestro compartido entra una vez)
  const uniqueMembers = [...new Map(members.map((m) => [m.id, m])).values()];

  const byIdAll = new Map(uniqueMembers.map((m) => [m.id, m] as const));

  // ancestros de cada lado con su generación mínima
  const ancA = allAncestorsWithGen(aId, byIdAll, maxDepth);
  const ancB = allAncestorsWithGen(bId, byIdAll, maxDepth);

  const common: PairCoiResult['commonAncestors'][number][] = [];
  for (const [id, genA] of ancA) {
    const gensB = ancB.get(id);
    if (gensB !== undefined) {
      common.push({
        id,
        name: byIdAll.get(id)?.name ?? id,
        viaA: genA,
        viaB: gensB,
      });
    }
  }
  // El parentesco por ASCENDIENTE DIRECTO (padre×hija, abuelo×nieta)
  // NO genera "ancestros comunes" — uno de los progenitores ES el
  // ancestro del otro. El early-return por common vacío devolvía 0
  // para esos cruces (bug del caso canónico 5). Se calcula SIEMPRE φ;
  // los ancestros comunes son la explicación, no la condición.

  // φ(a,b) con la matriz del pedigrí conjunto
  const diagonal = kinshipMatrix(uniqueMembers);
  const relationship = pairPhi(aId, bId, diagonal, byIdAll);
  const expectedCoi = relationship / 2;

  return {
    expectedCoi: Number(expectedCoi.toFixed(6)),
    relationship: Number(relationship.toFixed(6)),
    commonAncestors: common,
    multiplePaths: common.length > 1,
  };
}

/** φ(a,b) evaluando la recursión sobre el memo global de la matriz. */
function pairPhi(
  aId: string,
  bId: string,
  diagonal: Map<string, number>,
  byId: ReadonlyMap<string, PedigreeMember>
): number {
  // reimplementamos la recursión con memo propio (la matriz diagonal
  // solo guardó auto-parentescos; para pares usamos la misma lógica)
  const memo = new Map<string, number>();

  function phi(a: string, b: string): number {
    if (a === b) {
      return diagonal.get(a) ?? 1;
    }
    const [x, y] = a < b ? [a, b] : [b, a];
    const key = `${x}|${y}`;
    const cached = memo.get(key);
    if (cached !== undefined) return cached;
    // fila del miembro CON padres (corrección del tabular, ver arriba)
    const xMember = byId.get(x);
    const yMember = byId.get(y);
    const xHasParents = Boolean(xMember && (xMember.fatherId || xMember.motherId));
    const yHasParents = Boolean(yMember && (yMember.fatherId || yMember.motherId));
    const child = xHasParents ? xMember : yHasParents ? yMember : null;
    const other = child === xMember ? y : x;
    if (!child) {
      memo.set(key, 0);
      return 0;
    }
    let sum = 0;
    if (child.fatherId) sum += phi(child.fatherId, other);
    if (child.motherId) sum += phi(child.motherId, other);
    const value = sum / 2;
    memo.set(key, value);
    return value;
  }

  return phi(aId, bId);
}

/** Ancestros de un ejemplar (ambas vías) con generación mínima. */
function allAncestorsWithGen(
  rootId: string,
  byId: ReadonlyMap<string, PedigreeMember>,
  maxDepth: number
): Map<string, number> {
  const out = new Map<string, number>();
  const root = byId.get(rootId);
  if (!root) return out;
  let level: { id: string | null; gen: number }[] = [
    { id: root.fatherId, gen: 1 },
    { id: root.motherId, gen: 1 },
  ];
  while (level.length > 0) {
    const next: { id: string | null; gen: number }[] = [];
    for (const slot of level) {
      if (!slot.id) continue;
      if (!out.has(slot.id)) out.set(slot.id, slot.gen);
      const m = byId.get(slot.id);
      if (!m || slot.gen >= maxDepth) continue;
      next.push({ id: m.fatherId, gen: slot.gen + 1 });
      next.push({ id: m.motherId, gen: slot.gen + 1 });
    }
    level = next;
  }
  return out;
}
