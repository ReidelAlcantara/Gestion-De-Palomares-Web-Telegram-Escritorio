// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0, N-08)
// Política de empates de rankings: puestos compartidos (competition
// ranking) con desempate determinista SOLO para el orden de listado,
// y premio por puesto compartido. Misma regla para la vista pública
// (/api/rankings) y la premiación (/api/rankings/award).
// ============================================
import { describe, it, expect } from 'vitest';
import { assignRanks, awardPointsForRank } from '@/lib/ranking-ties';

describe('N-08: assignRanks — puestos compartidos', () => {
  it('sin empates: puestos 1..N por conteo', () => {
    const ranked = assignRanks([
      { key: 'a', captures: 10, firstCaptureAt: new Date('2026-11-05') },
      { key: 'b', captures: 8, firstCaptureAt: new Date('2026-11-01') },
      { key: 'c', captures: 5, firstCaptureAt: new Date('2026-11-02') },
    ]);
    expect(ranked.map((r) => [r.key, r.rank])).toEqual([
      ['a', 1],
      ['b', 2],
      ['c', 3],
    ]);
  });

  it('empate en 1º: AMBOS comparten puesto 1 y el siguiente es 3º (1,1,3)', () => {
    const ranked = assignRanks([
      { key: 'a', captures: 10, firstCaptureAt: new Date('2026-11-05') },
      { key: 'b', captures: 10, firstCaptureAt: new Date('2026-11-01') },
      { key: 'c', captures: 8, firstCaptureAt: new Date('2026-11-02') },
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 3]);
  });

  it('tres empatados en 1º: todos puesto 1, nadie recibe 2º ni 3º', () => {
    const ranked = assignRanks([
      { key: 'a', captures: 7, firstCaptureAt: new Date('2026-11-05') },
      { key: 'b', captures: 7, firstCaptureAt: new Date('2026-11-01') },
      { key: 'c', captures: 7, firstCaptureAt: new Date('2026-11-02') },
    ]);
    expect(ranked.every((r) => r.rank === 1)).toBe(true);
  });

  it('empate en 3º dentro del top-5: 1,2,3,3,5', () => {
    const ranked = assignRanks([
      { key: 'a', captures: 9, firstCaptureAt: null },
      { key: 'b', captures: 8, firstCaptureAt: null },
      { key: 'c', captures: 7, firstCaptureAt: null },
      { key: 'd', captures: 7, firstCaptureAt: null },
      { key: 'e', captures: 6, firstCaptureAt: null },
    ]);
    expect(ranked.map((r) => r.rank)).toEqual([1, 2, 3, 3, 5]);
  });

  it('desempate determinista del ORDEN: primera captura más antigua primero', () => {
    const ranked = assignRanks([
      { key: 'b', captures: 10, firstCaptureAt: new Date('2026-11-10') },
      { key: 'a', captures: 10, firstCaptureAt: new Date('2026-11-01') },
    ]);
    // Ambos puesto 1, pero 'a' lista primero: alcanzó el conteo antes
    expect(ranked.map((r) => r.key)).toEqual(['a', 'b']);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1]);
  });

  it('desempate final por key (estable ante fechas idénticas/nulas)', () => {
    const ranked = assignRanks([
      { key: 'zzz', captures: 10, firstCaptureAt: null },
      { key: 'aaa', captures: 10, firstCaptureAt: null },
    ]);
    expect(ranked.map((r) => r.key)).toEqual(['aaa', 'zzz']);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1]);
  });

  it('el ORDEN de listado nunca cambia los PUESTOS (empates por conteo estricto)', () => {
    // La misma población en distinto orden de entrada produce los
    // mismos puestos — la base de datos ya no decide quién gana.
    const pop = [
      { key: 'a', captures: 10, firstCaptureAt: new Date('2026-11-01') },
      { key: 'b', captures: 10, firstCaptureAt: new Date('2026-11-02') },
      { key: 'c', captures: 9, firstCaptureAt: new Date('2026-11-03') },
    ];
    const r1 = assignRanks([...pop]);
    const r2 = assignRanks([...pop].reverse());
    expect(r1.map((r) => [r.key, r.rank])).toEqual(r2.map((r) => [r.key, r.rank]));
  });
});

describe('N-08: awardPointsForRank — premio por puesto compartido', () => {
  it('puesto 1 → 200, puesto 2 → 120, puesto 3 → 80, resto → 0', () => {
    expect(awardPointsForRank(1)).toBe(200);
    expect(awardPointsForRank(2)).toBe(120);
    expect(awardPointsForRank(3)).toBe(80);
    expect(awardPointsForRank(4)).toBe(0);
    expect(awardPointsForRank(10)).toBe(0);
  });

  it('dos empatados en 1º cobran 200 cada uno; el siguiente (3º) cobra 80', () => {
    const ranked = assignRanks([
      { key: 'a', captures: 10, firstCaptureAt: null },
      { key: 'b', captures: 10, firstCaptureAt: null },
      { key: 'c', captures: 8, firstCaptureAt: null },
    ]);
    expect(ranked.map((r) => awardPointsForRank(r.rank))).toEqual([200, 200, 80]);
  });
});
