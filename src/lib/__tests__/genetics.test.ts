// ============================================
// TESTS — V5 Fase B (P1): motor de genética (COI y planificador)
// ============================================
// Cubre src/lib/genetics.ts (motor PURO) y src/lib/genetics-planner.ts:
//   - computeCoi: casos canónicos de la genética animal
//     (hermanos, medios hermanos, primos, padre×hija, abuelo×nieta,
//     doble backcross, profundidad de 5 generaciones)
//   - kinshipMatrix: diagonal de fundadores y descendientes
//   - computePairCoi: COI esperado de la descendencia + ancestros
//     comunes + caso ascendiente directo (padre×hija sin ancestros
//     "comunes" pero con parentesco — bug del early-return)
//   - planCrossings: orden por COI ascendente, explicación legible,
//     mismo-linaje al final en empate
//   - límites: pedigree de 5 generaciones se corta en la profundidad
//
// Referencias de los valores esperados (literatura estándar de
// genética animal — Wright):
//   F(hijo de hermanos completos) = 0.25
//   F(hijo de medios hermanos)    = 0.125
//   F(hijo de primos hermanos)    = 0.0625
//   F(hijo de padre×hija)         = 0.25
//   F(hijo de abuelo×nieta)       = 0.125
// ============================================
import { describe, it, expect } from 'vitest';

import {
  computeCoi,
  computePairCoi,
  kinshipMatrix,
  collectPedigree,
  type PedigreeMember,
} from '@/lib/genetics';
import { planCrossings, riskLevelFor, COI_LINE_THRESHOLD, type PlannerCandidate } from '@/lib/genetics-planner';

/** Constructor del mapa de pedigrí (ids y vínculos). */
function mkMap(rows: [string, string | null, string | null, string?][]): Map<string, PedigreeMember> {
  const m = new Map<string, PedigreeMember>();
  for (const [id, f, mo, name] of rows) {
    m.set(id, { id, fatherId: f, motherId: mo, name: name ?? id });
  }
  return m;
}

describe('kinshipMatrix (tabular)', () => {
  it('fundadores sin padres: diagonal 1 (F=0)', () => {
    const byId = mkMap([['A', null, null], ['B', null, null]]);
    const d = kinshipMatrix([...byId.values()]);
    expect(d.get('A')).toBe(1);
    expect(d.get('B')).toBe(1);
  });

  it('hermanos completos comparten φ=0.5', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['F1', 'A', 'B'], ['F2', 'A', 'B'],
    ]);
    const d = kinshipMatrix([...byId.values()]);
    // φ(F1,F1)=1; el parentesco entre hermanos es 0.5: la diagonal
    // del HIJO de ambos lo refleja (F=0.25 → diagonal 1.25)
    const child = mkMap([['X', 'F1', 'F2'], ['A', null, null], ['B', null, null], ['F1', 'A', 'B'], ['F2', 'A', 'B']]);
    const dx = kinshipMatrix([...child.values()]);
    expect(dx.get('X')).toBeCloseTo(1.25, 10);
    expect(d.get('F1')).toBe(1);
  });
});

describe('computeCoi (COI del ejemplar, 5 generaciones)', () => {
  it('hijo de hermanos completos: F = 0.25', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['F1', 'A', 'B'], ['F2', 'A', 'B'],
      ['X', 'F1', 'F2'],
    ]);
    const r = computeCoi('X', byId);
    expect(r.coi).toBeCloseTo(0.25, 6);
    expect(r.generations).toBe(5);
  });

  it('hijo de medios hermanos: F = 0.125', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null], ['C', null, null],
      ['H1', 'A', 'B'], ['H2', 'A', 'C'],
      ['Y', 'H1', 'H2'],
    ]);
    expect(computeCoi('Y', byId).coi).toBeCloseTo(0.125, 6);
  });

  it('hijo de primos hermanos: F = 0.0625', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['G1', 'A', 'B'], ['G2', 'A', 'B'],
      ['T1', 'G1', null], ['T2', 'G2', null],
      ['P', 'T1', 'T2'],
    ]);
    expect(computeCoi('P', byId).coi).toBeCloseTo(0.0625, 6);
  });

  it('hijo de padre×hija: F = 0.25', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['H', 'A', 'B'],
      ['D', 'A', 'H'],
    ]);
    expect(computeCoi('D', byId).coi).toBeCloseTo(0.25, 6);
  });

  it('doble backcross (A×hija y A×nieta de esa hija): F = 0.375', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['H', 'A', 'B'],
      ['D', 'A', 'H'],
      ['E', 'A', 'D'],
    ]);
    expect(computeCoi('E', byId).coi).toBeCloseTo(0.375, 6);
  });

  it('sin ancestros: coi null (nada que calcular)', () => {
    const byId = mkMap([['A', null, null]]);
    const r = computeCoi('A', byId);
    expect(r.coi).toBeNull();
    expect(r.commonAncestors).toHaveLength(0);
  });

  it('se corta a 5 generaciones: el ancestro del nivel 6 no entra', () => {
    // cadena vertical de 7: A0→A1→…→A6 (cada uno padre del siguiente)
    const rows: [string, string | null, string | null][] = [];
    for (let i = 0; i < 7; i++) rows.push([`A${i}`, i === 0 ? null : `A${i - 1}`, null]);
    const byId = mkMap(rows);
    // pedigrí de 5 generaciones = raíz + 4 niveles de ancestros:
    // A6 (gen 1) + A5..A2 = 5 nodos; A1 sería gen 6 → fuera
    const members = collectPedigree('A6', byId, 5);
    expect(members.length).toBe(5);
    expect(members.some((m) => m.id === 'A1')).toBe(false);
    expect(members.some((m) => m.id === 'A2')).toBe(true);
  });

  it('ancestros comunes: quién causa el COI y a qué generación', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['F1', 'A', 'B'], ['F2', 'A', 'B'],
      ['X', 'F1', 'F2'],
    ]);
    const r = computeCoi('X', byId);
    // A y B son los ancestros comunes (bisabuelos de X: gen 2 por cada lado)
    expect(r.commonAncestors.length).toBe(2);
    const a = r.commonAncestors.find((c) => c.id === 'A')!;
    expect(a.viaFather).toBe(2);
    expect(a.viaMother).toBe(2);
  });
});

describe('computePairCoi (COI esperado de la camada)', () => {
  it('hermanos completos: F de la camada = 0.25', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['F1', 'A', 'B'], ['F2', 'A', 'B'],
    ]);
    const r = computePairCoi('F1', 'F2', byId);
    expect(r.expectedCoi).toBeCloseTo(0.25, 6);
    expect(r.relationship).toBeCloseTo(0.5, 6);
    expect(r.commonAncestors.map((c) => c.id).sort()).toEqual(['A', 'B']);
  });

  it('sin parentesco: 0 y sin ancestros comunes', () => {
    const byId = mkMap([['M1', 'X1', null], ['M2', 'Y1', null], ['X1', null, null], ['Y1', null, null]]);
    const r = computePairCoi('M1', 'M2', byId);
    expect(r.expectedCoi).toBe(0);
    expect(r.commonAncestors).toHaveLength(0);
  });

  it('padre×hija (ascendiente DIRECTO, sin ancestros comunes): F = 0.25', () => {
    // regresión del bug del early-return: A es padre de H → common vacío
    // pero el COI esperado de A×H es 0.25 (φ(A,H)=0.5)
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['H', 'A', 'B'],
    ]);
    const r = computePairCoi('A', 'H', byId);
    expect(r.expectedCoi).toBeCloseTo(0.25, 6);
    expect(r.relationship).toBeCloseTo(0.5, 6);
    expect(r.commonAncestors).toHaveLength(0);
  });

  it('abuelo×nieta: F = 0.125', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null], ['C', null, null],
      ['H', 'A', 'B'],
      ['N', 'C', 'H'],
    ]);
    expect(computePairCoi('A', 'N', byId).expectedCoi).toBeCloseTo(0.125, 6);
  });

  it('ejemplar consanguíneo SIN parentesco con la pareja: F camada = 0', () => {
    // X = hijo de hermanos (F=0.25); X × F3 sin parentesco: el COI de
    // la CAMADA depende del parentesco ENTRE progenitores (φ(X,F3)),
    // no del COI individual de X. La genética mendeliana: sin
    // parentesco entre padres, la camada no es consanguínea por la
    // pareja (el F de X afecta a la VARIANZA genética, no al COI).
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['F1', 'A', 'B'], ['F2', 'A', 'B'],
      ['X', 'F1', 'F2'],
      ['F3', 'Z1', 'Z2'], ['Z1', null, null], ['Z2', null, null],
    ]);
    const r = computePairCoi('X', 'F3', byId);
    expect(r.expectedCoi).toBe(0);
  });
});

describe('planCrossings (planificador)', () => {
  const anchor: PlannerCandidate = { id: 'ANCHOR', name: 'Ancla', sex: 'MALE', lineageName: 'Línea A' };

  it('ordena por COI ascendente (menos consanguinidad primero)', () => {
    const byId = mkMap([
      // CERCANA: prima del ancla (comparte abuelos)
      ['A', null, null], ['B', null, null],
      ['ANCHOR', 'A', 'B'],
      ['T2', 'A', 'B'], // hermana del padre... directamente: T2 tía
      // LEJANA: sin parentesco
      ['CERCANA', 'T2', null],
      ['LEJANA', 'Z1', null], ['Z1', null, null],
    ]);
    const cands: PlannerCandidate[] = [
      { id: 'CERCANA', name: 'Cercana', sex: 'FEMALE' },
      { id: 'LEJANA', name: 'Lejana', sex: 'FEMALE' },
    ];
    const r = planCrossings(anchor, cands, byId);
    expect(r.recommendations[0].candidate.id).toBe('LEJANA');
    expect(r.recommendations[1].candidate.id).toBe('CERCANA');
    expect(r.recommendations[0].expectedCoi).toBeLessThan(r.recommendations[1].expectedCoi);
  });

  it('cada recomendación trae explicación legible (criterio de salida Fase B)', () => {
    const byId = mkMap([
      ['A', null, null], ['B', null, null],
      ['ANCHOR', 'A', 'B'],
      ['T2', 'A', 'B'],
      ['CERCANA', 'T2', null],
    ]);
    const cands: PlannerCandidate[] = [{ id: 'CERCANA', name: 'Cercana', sex: 'FEMALE' }];
    const r = planCrossings(anchor, cands, byId);
    const rec = r.recommendations[0];
    expect(rec.explanation).toContain('Cercana');
    expect(rec.explanation.length).toBeGreaterThan(40);
  });

  it('empate de COI: mismo linaje al final (diversidad primero)', () => {
    const byId = mkMap([['A', null, null], ['ANCHOR', 'A', null], ['B', null, null], ['C', null, null]]);
    const cands: PlannerCandidate[] = [
      { id: 'B', name: 'B', sex: 'FEMALE', lineageName: 'Línea A' },
      { id: 'C', name: 'C', sex: 'FEMALE' },
    ];
    const r = planCrossings(anchor, cands, byId);
    // mismo COI (0): la del MISMO linaje del ancla queda última
    expect(r.recommendations[0].candidate.id).toBe('C');
    expect(r.recommendations[1].candidate.id).toBe('B');
    expect(r.recommendations[1].sameLineage).toBe(true);
  });

  it('nivel de riesgo por umbral (abierto/línea/cerrado)', () => {
    expect(riskLevelFor(0.01)).toBe('abierto');
    expect(riskLevelFor(COI_LINE_THRESHOLD)).toBe('linea');
    expect(riskLevelFor(0.125)).toBe('cerrado');
  });
});
