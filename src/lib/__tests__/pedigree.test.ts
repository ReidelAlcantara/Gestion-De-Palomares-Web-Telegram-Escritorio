// ============================================
// TESTS — v4.4.0: pedigree de 3 generaciones y parentesco
// ============================================
// Cubre src/lib/pedigree.ts:
//   - getPedigree: árbol completo, huecos (null), filtro por userId
//   - getKinship: hermanos, medios hermanos, primos/parientes,
//     ascendiente directo y sin parentesco
//
// Familia de prueba (todas del usuario 'u-1'):
//   GP-M + GM-F ──→ F (padre)
//   GP2-M + GM2-F ─→ M (madre)
//   F + M ────────→ C1 y C2 (hermanos entre sí)
//   F + OTRA ─────→ C3 (medio hermano de C1)
//   GP-M + GM-F ──→ TIO (hermano de F → sus hijos son primos de C1)
//   GP2-M + GM2-F ─→ TIA2 (hermana de M)
//   La paloma AJENA no debe aparecer nunca (filtro userId).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock de BD: findMany resuelve por los ids del where ──
const dbMock = vi.hoisted(() => ({ pigeon: { findMany: vi.fn() } }));
vi.mock('@/lib/db', () => ({ db: dbMock }));

import { getPedigree, getKinship } from '@/lib/pedigree';

type Row = {
  id: string; name: string; color: string; breed: string | null;
  sex: string; role: string; ringNumber: string | null;
  fatherId: string | null; motherId: string | null;
  userId: string; deletedAt: Date | null;
};

const row = (
  id: string, name: string, sex: string,
  fatherId: string | null, motherId: string | null
): Row => ({
  id, name, color: 'Azul', breed: null, sex, role: 'REPRODUCTOR',
  ringNumber: null, fatherId, motherId, userId: 'u-1', deletedAt: null,
});

const FAMILY: Row[] = [
  row('GP-M', 'Abuelo Paterno', 'MALE', null, null),
  row('GM-F', 'Abuela Paterna', 'FEMALE', null, null),
  row('GP2-M', 'Abuelo Materno', 'MALE', null, null),
  row('GM2-F', 'Abuela Materna', 'FEMALE', null, null),
  row('F', 'Padre', 'MALE', 'GP-M', 'GM-F'),
  row('M', 'Madre', 'FEMALE', 'GP2-M', 'GM2-F'),
  row('C1', 'Hijo Uno', 'MALE', 'F', 'M'),
  row('C2', 'Hijo Dos', 'FEMALE', 'F', 'M'),
  row('C3', 'Medio Hermano', 'MALE', 'F', 'OTRA'),
  row('TIO', 'Tío', 'MALE', 'GP-M', 'GM-F'),
  row('PRIMO', 'Primo', 'MALE', 'TIO', 'OTRA'),
  row('SUEGRA', 'Ajena', 'FEMALE', null, null), // userId distinto abajo
];
// La ajena pertenece a otro usuario
FAMILY[FAMILY.length - 1] = { ...FAMILY[FAMILY.length - 1], userId: 'u-2' };

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.pigeon.findMany.mockImplementation(
    async ({ where }: { where: { id: { in: string[] }; userId: string } }) =>
      FAMILY.filter(
        (r) =>
          where.id.in.includes(r.id) &&
          r.userId === where.userId &&
          r.deletedAt === null
      )
  );
});

describe('getPedigree', () => {
  it('construye el árbol de 3 generaciones completo', async () => {
    const tree = await getPedigree('C1', 'u-1');
    expect(tree).not.toBeNull();
    expect(tree!.pigeon.name).toBe('Hijo Uno');
    expect(tree!.father?.name).toBe('Padre');
    expect(tree!.mother?.name).toBe('Madre');
    expect(tree!.paternalGrandfather?.name).toBe('Abuelo Paterno');
    expect(tree!.paternalGrandmother?.name).toBe('Abuela Paterna');
    expect(tree!.maternalGrandfather?.name).toBe('Abuelo Materno');
    expect(tree!.maternalGrandmother?.name).toBe('Abuela Materna');
  });

  it('deja en null los ancestros no registrados (hijos de desconocidos)', async () => {
    const tree = await getPedigree('C3', 'u-1');
    expect(tree!.father?.name).toBe('Padre');
    expect(tree!.mother).toBeNull(); // OTRA no está en el palomar
    expect(tree!.paternalGrandfather?.name).toBe('Abuelo Paterno');
    expect(tree!.maternalGrandfather).toBeNull();
    expect(tree!.maternalGrandmother).toBeNull();
  });

  it('devuelve null para una paloma inexistente o ajena', async () => {
    expect(await getPedigree('NOPE', 'u-1')).toBeNull();
    expect(await getPedigree('SUEGRA', 'u-1')).toBeNull();
  });
});

describe('getKinship', () => {
  it('hermanos: comparten padre y madre (toda la ascendencia)', async () => {
    const k = await getKinship('C1', 'C2', 'u-1');
    expect(k.related).toBe(true);
    expect(k.relationship).toContain('hermanos');
    // hermanos completos comparten TODA la ascendencia visible (3 gens)
    expect(k.commonAncestors.map((a) => a.name).sort()).toEqual([
      'Abuela Materna', 'Abuela Paterna', 'Abuelo Materno', 'Abuelo Paterno', 'Madre', 'Padre',
    ]);
  });

  it('medios hermanos: comparten solo la rama del progenitor común', async () => {
    const k = await getKinship('C1', 'C3', 'u-1');
    expect(k.related).toBe(true);
    expect(k.relationship).toContain('medio hermanos');
    // C1 y C3 comparten al padre F y los padres de F (abuelos paternos)
    expect(k.commonAncestors.map((a) => a.name).sort()).toEqual([
      'Abuela Paterna', 'Abuelo Paterno', 'Padre',
    ]);
  });

  it('primos: comparten abuelos', async () => {
    const k = await getKinship('C1', 'PRIMO', 'u-1');
    expect(k.related).toBe(true);
    expect(k.relationship).toContain('parientes');
    const names = k.commonAncestors.map((a) => a.name).sort();
    expect(names).toContain('Abuelo Paterno');
    expect(names).toContain('Abuela Paterna');
  });

  it('ascendiente directo: el padre cruzado con la hija', async () => {
    const k = await getKinship('F', 'C1', 'u-1');
    expect(k.related).toBe(true);
    expect(k.relationship).toContain('padre de Hijo Uno');
  });

  it('sin parentesco: ramas sin ancestros comunes', async () => {
    // C2 (hija de F+M) vs TIO (hijo de GP-M+GM): comparten GP-M/GM-F
    // → sí emparentan. Caso negativo real: madre vs tío materno no…
    // M (GP2) y TIO (GP-M): sin ancestros en común
    const k = await getKinship('M', 'TIO', 'u-1');
    expect(k.related).toBe(false);
    expect(k.relationship).toBeNull();
    expect(k.commonAncestors).toHaveLength(0);
  });

  it('unknown: paloma inexistente o ajena', async () => {
    const k = await getKinship('C1', 'NOPE', 'u-1');
    expect(k.unknown).toBe(true);
    expect(k.related).toBe(false);
  });
});
