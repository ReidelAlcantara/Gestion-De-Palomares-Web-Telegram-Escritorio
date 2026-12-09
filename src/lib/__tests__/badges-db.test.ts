// ============================================
// TESTS: EVALUACIÓN DE INSIGNIAS (V5 Fase F, P6-7)
// ============================================
// Contrato de evaluateUserBadges (criterio de aceptación de la fase:
// «insignia otorgada al alcanzar el hito programado»):
//   · siembra idempotente del catálogo (upsert por código);
//   · solo inserta UserBadge NUEVOS (unique userId+badgeId; la carrera
//     concurrente la resuelve el unique con catch → continúa);
//   · materializa UNA Notification BADGE_EARNED por insignia nueva,
//     dedupe por relatedId `badge:{code}:{userId}` (replays no duplican);
//   · métricas contadas del usuario REAL (counts de cada fuente).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { evaluateUserBadges } from '@/lib/badges-db';

// Mock del db (hoisted antes del import).
const upsertMock = vi.hoisted(() => vi.fn());
const pigeonCountMock = vi.hoisted(() => vi.fn());
const captureCountMock = vi.hoisted(() => vi.fn());
const breedingCountMock = vi.hoisted(() => vi.fn());
const treatmentCountMock = vi.hoisted(() => vi.fn());
const userPointsFindUniqueMock = vi.hoisted(() => vi.fn());
const userBadgeFindManyMock = vi.hoisted(() => vi.fn());
const badgeFindUniqueMock = vi.hoisted(() => vi.fn());
const userBadgeCreateMock = vi.hoisted(() => vi.fn());
const notificationFindFirstMock = vi.hoisted(() => vi.fn());
const notificationCreateMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  db: {
    badge: {
      upsert: (...a: unknown[]) => upsertMock(...a),
      findUnique: (...a: unknown[]) => badgeFindUniqueMock(...a),
    },
    pigeon: { count: (...a: unknown[]) => pigeonCountMock(...a) },
    capture: { count: (...a: unknown[]) => captureCountMock(...a) },
    breeding: { count: (...a: unknown[]) => breedingCountMock(...a) },
    treatment: { count: (...a: unknown[]) => treatmentCountMock(...a) },
    userPoints: { findUnique: (...a: unknown[]) => userPointsFindUniqueMock(...a) },
    userBadge: {
      findMany: (...a: unknown[]) => userBadgeFindManyMock(...a),
      create: (...a: unknown[]) => userBadgeCreateMock(...a),
    },
    notification: {
      findFirst: (...a: unknown[]) => notificationFindFirstMock(...a),
      create: (...a: unknown[]) => notificationCreateMock(...a),
    },
  },
}));

const metrics = (n: number) => ({
  pigeons: n,
  captures: 0,
  breedings: 0,
  treatments: 0,
  points: 0,
});

describe('evaluateUserBadges — evaluación de hitos', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Counts base: 10 palomas (bronce del palomar), resto cero.
    pigeonCountMock.mockResolvedValue(10);
    captureCountMock.mockResolvedValue(0);
    breedingCountMock.mockResolvedValue(0);
    treatmentCountMock.mockResolvedValue(0);
    userPointsFindUniqueMock.mockResolvedValue(null);
  });

  it('hito alcanzado: insignia NUEVA insertada + notificación BADGE_EARNED (relatedId dedupe)', async () => {
    userBadgeFindManyMock.mockResolvedValue([]); // aún sin insignias
    badgeFindUniqueMock.mockResolvedValue({
      id: 'badge-row-1',
      code: 'palomar-10',
      nameEs: 'Palomar Bronce',
      descEs: '10 palomas registradas',
    });
    userBadgeCreateMock.mockResolvedValue({ id: 'ub-1' });
    notificationFindFirstMock.mockResolvedValue(null);
    notificationCreateMock.mockResolvedValue({});

    const result = await evaluateUserBadges('user-1');

    expect(userBadgeCreateMock).toHaveBeenCalledTimes(1);
    expect(userBadgeCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({ data: { userId: 'user-1', badgeId: 'badge-row-1' } })
    );
    expect(notificationCreateMock).toHaveBeenCalledTimes(1);
    const payload = notificationCreateMock.mock.calls[0][0].data;
    expect(payload.type).toBe('BADGE_EARNED');
    expect(payload.userId).toBe('user-1');
    expect(payload.relatedId).toBe('badge:palomar-10:user-1');
    expect(result.newBadges).toEqual(['palomar-10']);
    expect(result.totalEarned).toBe(1);
  });

  it('evaluación repetida (insignia ya ganada): NADA nuevo — idempotente', async () => {
    userBadgeFindManyMock.mockResolvedValue([{ badge: { code: 'palomar-10' } }]);

    const result = await evaluateUserBadges('user-1');

    expect(userBadgeCreateMock).not.toHaveBeenCalled();
    expect(notificationCreateMock).not.toHaveBeenCalled();
    expect(result.newBadges).toEqual([]);
    expect(result.totalEarned).toBe(1); // sigue ganada, solo que no es nueva
  });

  it('la carrera de la inserción la gana el unique (catch → continúa sin romper)', async () => {
    userBadgeFindManyMock.mockResolvedValue([]);
    badgeFindUniqueMock.mockResolvedValue({
      id: 'badge-row-1',
      code: 'palomar-10',
      nameEs: 'Palomar Bronce',
      descEs: '10 palomas',
    });
    userBadgeCreateMock.mockRejectedValue({ code: 'P2002' }); // unique violado

    const result = await evaluateUserBadges('user-1');
    expect(result.newBadges).toEqual([]);
    expect(notificationCreateMock).not.toHaveBeenCalled(); // sin insignia nueva, sin aviso
  });

  it('la siembra del catálogo es upsert por código (idempotente, 20 filas)', async () => {
    userBadgeFindManyMock.mockResolvedValue([]);
    badgeFindUniqueMock.mockResolvedValue(null); // catálogo vacío raro — no rompe
    await evaluateUserBadges('user-1');
    expect(upsertMock).toHaveBeenCalledTimes(20);
    // La clave del upsert es el código estable (no el id de BD).
    expect(upsertMock.mock.calls[0][0]).toMatchObject({ where: { code: 'palomar-10' } });
  });

  it('las métricas se cuentan de las fuentes reales del usuario', async () => {
    pigeonCountMock.mockResolvedValue(10);
    captureCountMock.mockResolvedValue(10);
    breedingCountMock.mockResolvedValue(5);
    treatmentCountMock.mockResolvedValue(5);
    userPointsFindUniqueMock.mockResolvedValue({ totalPoints: 10 });
    userBadgeFindManyMock.mockResolvedValue([]);

    const result = await evaluateUserBadges('user-1');
    expect(result.metrics).toEqual({
      pigeons: 10,
      captures: 10,
      breedings: 5,
      treatments: 5,
      points: 10,
    });
    // Cinco bronces (uno por categoría).
    expect(result.totalEarned).toBe(5);
  });
});
