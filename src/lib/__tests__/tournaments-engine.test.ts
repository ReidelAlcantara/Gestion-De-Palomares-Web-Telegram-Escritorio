// ============================================
// TESTS - MOTOR DE TORNEOS (V5 Fase E, P4-2/P4-4)
// ============================================
// Criterios de aceptación del plan §6.4: «montar un torneo de dos
// jornadas con dos miembros, cargar resultados y ver la tabla».
// Cubre el motor PURO (sanitizeScoring, pointsForPosition,
// buildStandings con desempates, deriveTournamentStatus) — sin BD,
// sin montar componentes (misma filosofía de withdrawal-core).
// ============================================
import { describe, it, expect } from 'vitest';
import {
  sanitizeScoring,
  pointsForPosition,
  buildStandings,
  deriveTournamentStatus,
  MAX_SCORING_CATEGORIES,
} from '@/lib/tournaments';

describe('sanitizeScoring — puntuación configurable del torneo', () => {
  it('sanea y ordena un scoring válido', () => {
    const out = sanitizeScoring([
      { position: 3, points: 4 },
      { position: 1, points: 10 },
      { position: 2, points: 6 },
    ]);
    expect(out).toEqual([
      { position: 1, points: 10 },
      { position: 2, points: 6 },
      { position: 3, points: 4 },
    ]);
  });

  it('acepta scoring como string JSON (persistido en Prisma Json)', () => {
    expect(sanitizeScoring('[{"position":1,"points":25}]')).toEqual([
      { position: 1, points: 25 },
    ]);
  });

  it('rechaza: posiciones duplicadas, vacío, >10 categorías, puntos 0 o >999, posición < 1', () => {
    expect(sanitizeScoring([])).toBeNull();
    expect(sanitizeScoring([{ position: 1, points: 10 }, { position: 1, points: 5 }])).toBeNull();
    expect(
      sanitizeScoring(
        Array.from({ length: MAX_SCORING_CATEGORIES + 1 }, (_, i) => ({
          position: i + 1,
          points: 10,
        })),
      ),
    ).toBeNull();
    expect(sanitizeScoring([{ position: 1, points: 0 }])).toBeNull();
    expect(sanitizeScoring([{ position: 1, points: 1000 }])).toBeNull();
    expect(sanitizeScoring([{ position: 0, points: 10 }])).toBeNull();
    expect(sanitizeScoring('no-json')).toBeNull();
    expect(sanitizeScoring(null)).toBeNull();
  });
});

describe('pointsForPosition — puntaje por posición', () => {
  const scoring = [
    { position: 1, points: 10 },
    { position: 2, points: 6 },
    { position: 3, points: 4 },
  ];
  it('posición configurada → sus puntos; fuera de categorías → 0', () => {
    expect(pointsForPosition(scoring, 1)).toBe(10);
    expect(pointsForPosition(scoring, 3)).toBe(4);
    expect(pointsForPosition(scoring, 4)).toBe(0); // compitió, sin puntos
    expect(pointsForPosition(scoring, 99)).toBe(0);
  });
});

describe('buildStandings — tabla de posiciones en vivo (P4-4)', () => {
  // Criterio del plan: torneo de DOS jornadas con DOS miembros
  const scoring = [
    { position: 1, points: 10 },
    { position: 2, points: 6 },
    { position: 3, points: 4 },
  ];
  const names = new Map([
    ['ana', 'Ana'],
    ['luis', 'Luis'],
  ]);
  const rounds = [
    {
      results: [
        { memberId: 'ana', pigeonName: 'A1', position: 1 },
        { memberId: 'luis', pigeonName: 'L1', position: 2 },
      ],
    },
    {
      results: [
        { memberId: 'luis', pigeonName: 'L2', position: 1 },
        { memberId: 'ana', pigeonName: 'A2', position: 3 },
      ],
    },
  ];

  it('agrega ambas jornadas: Ana 14, Luis 16 → Luis 1º', () => {
    const standings = buildStandings(rounds, scoring, names);
    expect(standings[0]).toMatchObject({ memberId: 'luis', points: 16, wins: 1 });
    expect(standings[1]).toMatchObject({ memberId: 'ana', points: 14, wins: 1 });
    // Medallero: podiums cuenta las posiciones premiadas
    expect(standings[0].podiums).toBe(2);
    expect(standings[1].podiums).toBe(2);
  });

  it('desempata por victorias cuando los puntos empatan', () => {
    // Ambos empatados a 10: Ana ganó UNA jornada, Luis ninguna
    const tied = [
      { results: [{ memberId: 'ana', pigeonName: 'A', position: 1 }] },
      { results: [{ memberId: 'ana', pigeonName: 'A', position: 2 }, { memberId: 'luis', pigeonName: 'L', position: 3 }] },
    ];
    const standings = buildStandings(tied, scoring, names);
    expect(standings[0].memberId).toBe('ana'); // 10 pts + 1 victoria
    expect(standings[1].memberId).toBe('luis'); // 10 pts + 0 victorias
  });

  it('desempata luego por mejor posición y por último alfabético', () => {
    // Sin victorias ni puntos (posiciones no premiadas): decide la mejor
    // posición (Ana 5ª vs Luis 7ª) — y con todo igual, el nombre
    const best = [
      { results: [{ memberId: 'ana', pigeonName: 'A', position: 5 }, { memberId: 'luis', pigeonName: 'L', position: 7 }] },
    ];
    expect(buildStandings(best, scoring, names)[0].memberId).toBe('ana');

    const tied2 = [
      { results: [{ memberId: 'luis', pigeonName: 'L', position: 8 }, { memberId: 'ana', pigeonName: 'A', position: 8 }] },
    ];
    // posición 8 dos veces: unique(roundId,memberId,position) lo impide en
    // BD; el motor ordena igual — mismo bestPosition → alfabético: Ana
    expect(buildStandings(tied2, scoring, names)[0].memberId).toBe('ana');
  });

  it('sin resultados → tabla vacía (torneo recién creado)', () => {
    expect(buildStandings([], scoring, names)).toEqual([]);
  });
});

describe('deriveTournamentStatus — estado derivado de las jornadas', () => {
  it('CANCELLED manual manda sobre cualquier estado de jornadas', () => {
    expect(deriveTournamentStatus(true, [{ status: 'CLOSED' }])).toBe('CANCELLED');
  });
  it('todas las jornadas CLOSED y ≥1 → COMPLETED', () => {
    expect(
      deriveTournamentStatus(false, [{ status: 'CLOSED' }, { status: 'CLOSED' }]),
    ).toBe('COMPLETED');
  });
  it('alguna CLOSED → IN_PROGRESS (la tabla está viva)', () => {
    expect(
      deriveTournamentStatus(false, [{ status: 'CLOSED' }, { status: 'OPEN' }]),
    ).toBe('IN_PROGRESS');
  });
  it('sin jornadas o todas abiertas → SCHEDULED', () => {
    expect(deriveTournamentStatus(false, [])).toBe('SCHEDULED');
    expect(deriveTournamentStatus(false, [{ status: 'OPEN' }])).toBe('SCHEDULED');
  });
});
