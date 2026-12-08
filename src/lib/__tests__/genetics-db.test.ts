// ============================================
// TESTS — V5 Fase B (P1): adaptador de BD de genética
// ============================================
// Cubre src/lib/genetics-db.ts con la BD moqueda (patrón de
// pedigree.test.ts: findMany resuelve por los ids del where):
//   - loadPedigreeMap: carga por niveles con filtro userId y
//     exclusión de tumbas (deletedAt)
//   - computePairCoiForPigeons: la cache de PigeonKinshipCache —
//     primera llamada calcula y hace upsert; segunda llamada con
//     sellos intactos SIRVE de la cache (sin recalcular); si el
//     linaje cambió (updatedAt distinto) recalcula.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';

// ── Mock de BD ──
const dbMock = vi.hoisted(() => ({
  pigeon: { findMany: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), update: vi.fn() },
  pigeonKinshipCache: { findUnique: vi.fn(), upsert: vi.fn() },
}));
vi.mock('@/lib/db', () => ({ db: dbMock }));

import { loadPedigreeMap, computePairCoiForPigeons, computeCoiForPigeon } from '@/lib/genetics-db';

type Row = {
  id: string; name: string; fatherId: string | null; motherId: string | null;
  userId: string; deletedAt: Date | null; updatedAt: Date;
};

const row = (
  id: string, name: string, fatherId: string | null, motherId: string | null,
  userId = 'u-1', deletedAt: Date | null = null
): Row => ({ id, name, fatherId, motherId, userId, deletedAt, updatedAt: new Date('2026-12-08T10:00:00Z') });

// Familia: A y B fundadores; F1, F2 hermanos; X hijo de ambos
const FAMILY: Row[] = [
  row('A', 'Fundador A', null, null),
  row('B', 'Fundadora B', null, null),
  row('F1', 'Hermano Uno', 'A', 'B'),
  row('F2', 'Hermana Dos', 'A', 'B'),
  row('X', 'Hijo', 'F1', 'F2'),
  // ajena al usuario y tumba: jamás deben entrar al pedigrí
  row('AJENA', 'Ajena', null, null, 'u-2'),
  row('MUERTA', 'Tumba', null, null, 'u-1', new Date('2026-11-01T00:00:00Z')),
];

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.pigeon.findMany.mockImplementation(
    async ({ where }: { where: { id: { in: string[] }; userId: string } }) =>
      FAMILY.filter(
        (r) => where.id.in.includes(r.id) && r.userId === where.userId && r.deletedAt === null
      )
  );
  dbMock.pigeon.findFirst.mockImplementation(
    async ({ where }: { where: { id: { in: string[] }; userId: string } }) =>
      FAMILY.find((r) => where.id.in.includes(r.id) && r.userId === where.userId) ?? null
  );
});

describe('loadPedigreeMap', () => {
  it('carga el pedigrí completo del ejemplar con filtro de usuario', async () => {
    const m = await loadPedigreeMap('X', 'u-1');
    expect([...m.keys()].sort()).toEqual(['A', 'B', 'F1', 'F2', 'X']);
    expect(m.has('AJENA')).toBe(false); // ajena filtrada
    expect(m.has('MUERTA')).toBe(false); // tumba excluida
  });

  it('raíz inexistente: mapa vacío (nada que calcular)', async () => {
    const m = await loadPedigreeMap('NOPE', 'u-1');
    expect(m.size).toBe(0);
  });
});

describe('computeCoiForPigeon', () => {
  it('calcula el COI y escribe la cache de columna solo si cambió', async () => {
    dbMock.pigeon.updateMany.mockResolvedValue({ count: 1 });
    const r = await computeCoiForPigeon('X', 'u-1');
    expect(r?.coi).toBeCloseTo(0.25, 6); // hijo de hermanos
    expect(dbMock.pigeon.updateMany).toHaveBeenCalledTimes(1);
    const call = dbMock.pigeon.updateMany.mock.calls[0][0];
    expect(call.data.coi).toBeCloseTo(0.25, 6);
    expect(call.data.coiDepth).toBe(5);
    expect(call.where.id).toBe('X');
  });

  it('raíz ajena: null (sin fuga de datos de otro palomar)', async () => {
    expect(await computeCoiForPigeon('AJENA', 'u-1')).toBeNull();
    expect(await computeCoiForPigeon('NOPE', 'u-1')).toBeNull();
  });
});

describe('computePairCoiForPigeons (cache de parejas)', () => {
  it('primera llamada: calcula, hace upsert y devuelve la explicación', async () => {
    // sellos: updatedAt de F1 y F2 (mismo instante para ambas)
    dbMock.pigeonKinshipCache.findUnique.mockResolvedValue(null);
    dbMock.pigeonKinshipCache.upsert.mockResolvedValue({});

    const r = await computePairCoiForPigeons('F1', 'F2', 'u-1');
    expect(r?.expectedCoi).toBeCloseTo(0.25, 6); // hermanos → camada 0.25
    expect(r?.commonAncestors.map((c) => c.id).sort()).toEqual(['A', 'B']);
    expect(dbMock.pigeonKinshipCache.upsert).toHaveBeenCalledTimes(1);
    // clave ORDENADA lexicográficamente (F1 < F2 en este caso)
    const up = dbMock.pigeonKinshipCache.upsert.mock.calls[0][0];
    expect(up.where.userId_aId_bId).toEqual({ userId: 'u-1', aId: 'F1', bId: 'F2' });
    expect(up.create.coi).toBeCloseTo(0.25, 6);
    // el orden de la consulta no importa: F2×F1 usa la MISMA fila
    expect(r?.cached).toBe(false);
  });

  it('segunda llamada con sellos intactos: sirve de la cache', async () => {
    const stamp = new Date('2026-12-08T10:00:00Z');
    dbMock.pigeonKinshipCache.findUnique.mockResolvedValue({
      coi: 0.25,
      aAncestorsAt: stamp, // coincide con updatedAt de las filas
      bAncestorsAt: stamp,
      computedAt: new Date(),
    });
    dbMock.pigeonKinshipCache.upsert.mockClear();

    const r = await computePairCoiForPigeons('F1', 'F2', 'u-1');
    expect(r?.cached).toBe(true);
    expect(r?.expectedCoi).toBeCloseTo(0.25, 6);
    // sin recálculo: el upsert NO se llama con cache fresca
    expect(dbMock.pigeonKinshipCache.upsert).not.toHaveBeenCalled();
  });

  it('linaje cambiado (sello distinto): la cache se considera vencida y recalcula', async () => {
    const oldStamp = new Date('2026-12-01T10:00:00Z'); // ≠ updatedAt actual
    dbMock.pigeonKinshipCache.findUnique.mockResolvedValue({
      coi: 0.99, // valor viejo/falso de la cache
      aAncestorsAt: oldStamp,
      bAncestorsAt: oldStamp,
      computedAt: oldStamp,
    });
    dbMock.pigeonKinshipCache.upsert.mockResolvedValue({});

    const r = await computePairCoiForPigeons('F1', 'F2', 'u-1');
    expect(r?.cached).toBe(false);
    expect(r?.expectedCoi).not.toBe(0.99); // recalculado, no el valor vencido
    expect(dbMock.pigeonKinshipCache.upsert).toHaveBeenCalledTimes(1);
  });

  it('pareja con ejemplar ajeno: null', async () => {
    expect(await computePairCoiForPigeons('F1', 'AJENA', 'u-1')).toBeNull();
  });
});
