// ============================================
// TESTS: COPILOTO IA — cuota y materialización (V5 Fase G, P5-1/P5-2)
// ============================================
// Contrato de las piezas con BD (mock del db como en el resto de la
// suite del repo):
//   · checkCopilotQuota: ventana de CALENDARIO UTC (00:00) y límite 30
//     compartido por canal;
//   · materializeCopilotInsights: idempotente por (usuario, semana
//     ISO) — la cache no se recalcula si la semana no cambió; la
//     Notification COPILOT_INSIGHTS no se duplica por relatedId; la
//     purga de retención borra las consultas >90 días.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock del db (top level — vitest hoisted antes del módulo)
const countMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
const findFirstMock = vi.hoisted(() => vi.fn());
const deleteManyMock = vi.hoisted(() => vi.fn());
const findManyMock = vi.hoisted(() => vi.fn());
const findUniqueMock = vi.hoisted(() => vi.fn());
const upsertMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  db: {
    copilotQuery: {
      count: (...a: unknown[]) => countMock(...a),
      create: (...a: unknown[]) => createMock(...a),
      deleteMany: (...a: unknown[]) => deleteManyMock(...a),
    },
    notification: {
      findFirst: (...a: unknown[]) => findFirstMock(...a),
      create: (...a: unknown[]) => createMock(...a),
    },
    user: {
      findMany: (...a: unknown[]) => findManyMock(...a),
    },
    copilotInsight: {
      findUnique: (...a: unknown[]) => findUniqueMock(...a),
      upsert: (...a: unknown[]) => upsertMock(...a),
    },
    capture: { count: vi.fn(async () => 0) },
    treatment: { count: vi.fn(async () => 0) },
    medicationStock: { count: vi.fn(async () => 0) },
    breeding: { findMany: vi.fn(async () => []) },
  },
}));

// El módulo BAJO test se importa DESPUÉS de declarar los mocks
import { checkCopilotQuota, recordCopilotQuery, startOfUTCDay } from '@/lib/copilot-quota';
import { materializeCopilotInsights, COPILOT_QUERY_RETENTION_DAYS } from '@/lib/copilot-insights';

describe('checkCopilotQuota — ventana de calendario UTC', () => {
  beforeEach(() => {
    countMock.mockReset();
  });

  it('cuenta las consultas desde las 00:00 UTC de HOY (no rodante)', async () => {
    countMock.mockResolvedValue(5);
    const now = new Date('2026-12-14T15:30:00Z');
    const q = await checkCopilotQuota('user-1', now);
    expect(q.allowed).toBe(true);
    expect(q.used).toBe(5);
    expect(q.remaining).toBe(25);
    // El filtro del count arranca en la medianoche UTC del día
    const where = countMock.mock.calls[0][0].where;
    expect(where.createdAt.gte.toISOString()).toBe('2026-12-14T00:00:00.000Z');
  });

  it('a las 29 consultas queda 1; a las 30 se bloquea (429 en la ruta)', async () => {
    countMock.mockResolvedValue(29);
    expect((await checkCopilotQuota('u')).remaining).toBe(1);
    countMock.mockResolvedValue(30);
    const q = await checkCopilotQuota('u');
    expect(q.allowed).toBe(false);
    expect(q.remaining).toBe(0);
  });

  it('startOfUTCDay trunca horas/minutos/segundos', () => {
    expect(startOfUTCDay(new Date('2026-12-14T23:59:59Z')).toISOString())
      .toBe('2026-12-14T00:00:00.000Z');
  });

  it('recordCopilotQuery persiste SIN la pregunta (solo intención+canal)', async () => {
    createMock.mockReset();
    await recordCopilotQuery('u', 'CAPTURE_PERFORMANCE', {
      source: 'BOT',
      recordsUsed: 12,
      latencyMs: 340,
    });
    const data = createMock.mock.calls[0][0].data;
    expect(data.intent).toBe('CAPTURE_PERFORMANCE');
    expect(data.source).toBe('BOT');
    expect(data.recordsUsed).toBe(12);
    expect(data.latencyMs).toBe(340);
    // Nada de PII: el payload no lleva ningún campo de texto del usuario
    expect(Object.keys(data).some(k => /question|text|prompt/i.test(k))).toBe(false);
  });
});

describe('materializeCopilotInsights — idempotencia por semana ISO', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Purga por defecto: 0 filas (cada test la sobreescribe si quiere)
    deleteManyMock.mockResolvedValue({ count: 0 });
  });

  it('NO recalcula la cache si la semana ISO no cambió (una vez por palomar)', async () => {
    // Usuario activo con cache de la MISMA semana
    findManyMock.mockResolvedValue([{ id: 'user-1' }]);
    findUniqueMock.mockResolvedValue({ userId: 'user-1', isoWeek: '2026-W51' });

    const res = await materializeCopilotInsights(new Date('2026-12-16T10:00:00Z'));
    expect(upsertMock).not.toHaveBeenCalled();
    expect(res.updated).toBe(0);
  });

  it('crea la Notification SOLO si no existe (relatedId dedupe) y purga la retención', async () => {
    findManyMock.mockResolvedValue([{ id: 'user-1' }]);
    // Cache vieja (semana pasada) → se recalcula
    findUniqueMock.mockResolvedValue({ userId: 'user-1', isoWeek: '2026-W50' });
    // Sin notificación previa para esta semana
    findFirstMock.mockResolvedValue(null);
    upsertMock.mockResolvedValue({});
    deleteManyMock.mockResolvedValue({ count: 7 });

    const res = await materializeCopilotInsights(new Date('2026-12-16T10:00:00Z'));

    // Cache refrescada + notificación creada una sola vez + purga
    expect(upsertMock).toHaveBeenCalledTimes(1);
    expect(createMock).toHaveBeenCalledTimes(1);
    const notifData = createMock.mock.calls[0][0].data;
    expect(notifData.type).toBe('COPILOT_INSIGHTS');
    expect(notifData.relatedId).toBe('copilot-insights:user-1:2026-W51');
    expect(notifData.scheduledAt.toISOString()).toBe('2026-12-14T09:00:00.000Z');
    expect(res).toEqual({ updated: 1, notified: 1, purged: 7 });

    // La purga usa la retención documentada (90 días)
    const purgeWhere = deleteManyMock.mock.calls[0][0].where;
    expect(COPILOT_QUERY_RETENTION_DAYS).toBe(90);
    expect(purgeWhere.createdAt).toBeDefined();
  });

  it('replay del tick con la Notification ya creada NO duplica', async () => {
    findManyMock.mockResolvedValue([{ id: 'user-1' }]);
    findUniqueMock.mockResolvedValue({ userId: 'user-1', isoWeek: '2026-W50' });
    // Ya existe la notificación de esta semana (replay del tick)
    findFirstMock.mockResolvedValue({ id: 'existing' });
    upsertMock.mockResolvedValue({});
    deleteManyMock.mockResolvedValue({ count: 0 });

    const res = await materializeCopilotInsights(new Date('2026-12-16T10:00:00Z'));
    expect(createMock).not.toHaveBeenCalled();
    expect(res.notified).toBe(0);
    expect(res.updated).toBe(1);
  });
});
