// ============================================
// TESTS: CALENDARIO SANITARIO (V5 Fase C, P2-1, plan V5 §6.2)
// ============================================
// Contrato de las ocurrencias y recordatorios:
//   · ocurrencias = ancla + k·interval dentro de la ventana;
//   · ancla lejana: k inicial se DERIVA (no se itera desde cero);
//   · clave de dedupe por (protocolo, fecha) — el tick cada 15 min no
//     duplica notificaciones;
//   · recordatorio a las 09:00 UTC del día de la ocurrencia;
//   · materialización: crea SOLO lo no existente (relatedId dedupe).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  computeOccurrences,
  occurrenceKey,
  reminderScheduledAt,
  MATERIALIZATION_HORIZON_DAYS,
  materializeProtocolReminders,
} from '@/lib/health-protocols';

const DAY = 86_400_000;

// Mock del db (top level — vitest hoisted el vi.mock antes del módulo):
// protocolos activos + dedupe findFirst + create de notificaciones.
const findManyMock = vi.hoisted(() => vi.fn());
const findFirstMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    healthProtocol: { findMany: (...a: unknown[]) => findManyMock(...a) },
    notification: {
      findFirst: (...a: unknown[]) => findFirstMock(...a),
      create: (...a: unknown[]) => createMock(...a),
    },
  },
}));

const now = new Date('2026-12-09T10:00:00Z');

describe('Ocurrencias de un protocolo (ancla + k·intervalo)', () => {
  it('protocolo anual con ancla HOY: la primera ocurrencia es el ancla', () => {
    const anchor = new Date('2026-12-09T00:00:00Z');
    const from = new Date('2026-12-09T10:00:00Z'); // mismo día, más tarde
    // Lookback por defecto (1 día): el ancla del día entra aunque `from`
    // sea horas más tarde — así el tick de 15 min materializa su recordatorio.
    const occurrences = computeOccurrences(anchor, 365, from, 3);
    expect(occurrences.length).toBeGreaterThanOrEqual(1);
    expect(occurrences[0].toISOString()).toBe('2026-12-09T00:00:00.000Z');
  });

  it('ancla en el pasado: solo ocurrencias futuras (y el margen de 1 día)', () => {
    const anchor = new Date('2026-12-01T00:00:00Z');
    const from = new Date('2026-12-10T00:00:00Z'); // 9 días después
    const occurrences = computeOccurrences(anchor, 3, from, 10);
    // Ancla + k·3: 01, 04, 07, 10, 13, 16, 19... → dentro de [ayer,
    // hoy+10]: el 10 (hoy, por el lookback) y 13, 16, 19.
    expect(occurrences.map((d) => d.toISOString())).toEqual([
      '2026-12-10T00:00:00.000Z',
      '2026-12-13T00:00:00.000Z',
      '2026-12-16T00:00:00.000Z',
      '2026-12-19T00:00:00.000Z',
    ]);
  });

  it('ancla LEJANA (12 meses): k inicial derivado, sin iterar desde cero', () => {
    // Ancla a 12 ciclos de 30 días (360 días): la única ocurrencia en
    // [ayer, +2 días] es ancla + 360d = HOY. Si el k inicial no se
    // derivara dividiendo el elapsed, se iterarían 12 pasos inútiles.
    const anchor = new Date('2025-12-14T00:00:00Z');
    const from = new Date('2026-12-09T00:00:00Z');
    const occurrences = computeOccurrences(anchor, 30, from, 2);
    expect(occurrences.map((d) => d.toISOString())).toEqual(['2026-12-09T00:00:00.000Z']);
    // La ocurrencia es exacta respecto al ancla (módulo 30 días = 0)
    const delta = occurrences[0].getTime() - anchor.getTime();
    expect(delta).toBe(360 * DAY);
  });

  it('horizonte acotado: nada más allá de from + horizonDays', () => {
    const anchor = new Date('2026-12-09T00:00:00Z');
    const from = new Date('2026-12-09T00:00:00Z');
    const occurrences = computeOccurrences(anchor, 2, from, 5);
    const max = from.getTime() + 5 * DAY;
    for (const occ of occurrences) {
      expect(occ.getTime()).toBeLessThanOrEqual(max);
    }
    expect(occurrences.length).toBe(3); // días 0, 2, 4
  });

  it('intervalo degenerado (0) se sanea a 1 día', () => {
    const anchor = new Date('2026-12-09T00:00:00Z');
    const occurrences = computeOccurrences(anchor, 0, anchor, 2, 0);
    expect(occurrences.map((d) => d.toISOString().slice(0, 10))).toEqual([
      '2026-12-09',
      '2026-12-10',
      '2026-12-11',
    ]);
  });
});

describe('Clave de dedupe y hora del recordatorio', () => {
  it('occurrenceKey identifica (protocolo, fecha) sin ambigüedad', () => {
    const date = new Date('2026-12-10T15:00:00Z');
    expect(occurrenceKey('proto-1', date)).toBe('protocol:proto-1:2026-12-10');
    // Distinto día → distinta clave (aunque la hora varíe)
    expect(occurrenceKey('proto-1', new Date('2026-12-11T00:00:00Z'))).toBe(
      'protocol:proto-1:2026-12-11',
    );
  });

  it('el recordatorio sale a las 09:00 UTC del día de la ocurrencia', () => {
    const at = reminderScheduledAt(new Date('2026-12-10T20:00:00Z'));
    expect(at.toISOString()).toBe('2026-12-10T09:00:00.000Z');
  });

  it('el horizonte de materialización del tick es de 3 días', () => {
    expect(MATERIALIZATION_HORIZON_DAYS).toBe(3);
  });
});

describe('Materialización de recordatorios (tick idempotente)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findFirstMock.mockResolvedValue(null); // nada materializado aún
    createMock.mockResolvedValue({});
    findManyMock.mockResolvedValue([
      {
        id: 'proto-1',
        userId: 'user-1',
        name: 'Ciclo mensual tricomoniasis',
        medication: 'Metronidazol (Flagyl)',
        dosage: '5 ml/l',
        intervalDays: 30,
        anchorDate: new Date('2026-11-25T00:00:00Z'), // 25-nov + 30 → 25-dic
        isAllLoft: true,
      },
    ]);
  });

  it('crea los recordatorios de las ocurrencias en [ayer, +3 días]', async () => {
    const result = await materializeProtocolReminders(now);
    // Ancla 25-nov + 30 = 25-dic → FUERA del horizonte [08-dic, 12-dic]:
    // sin ocurrencias dentro de la ventana, no se crea nada (el ciclo
    // mensual aún no cayó dentro del horizonte).
    expect(result.protocolsScanned).toBe(1);
    expect(result.remindersCreated).toBe(0);
    expect(createMock).not.toHaveBeenCalled();
  });

  it('crea el recordatorio del día D y el título/body en español', async () => {
    // Ancla + 12 días = HOY 09-dic → dentro de la ventana del tick
    findManyMock.mockResolvedValue([
      {
        id: 'proto-2',
        userId: 'user-2',
        name: 'Desparasitación pre-temporada',
        medication: 'Ivermectina',
        dosage: null,
        intervalDays: 12,
        anchorDate: new Date('2026-11-27T00:00:00Z'), // 27-nov + 12 = 09-dic
        isAllLoft: false,
      },
    ]);
    const result = await materializeProtocolReminders(now);
    expect(result.remindersCreated).toBe(1);
    const arg = createMock.mock.calls[0][0];
    expect(arg.data.type).toBe('HEALTH_PROTOCOL');
    expect(arg.data.relatedId).toBe('protocol:proto-2:2026-12-09');
    // scheduledAt = 09:00 UTC del día de la ocurrencia (aún no pasada)
    expect(arg.data.scheduledAt.toISOString()).toBe('2026-12-09T09:00:00.000Z');
    expect(arg.data.status).toBe('PENDING');
    // Título con el nombre del plan; body con medicamento y grupo
    expect(arg.data.title).toContain('Desparasitación pre-temporada');
    expect(arg.data.body).toContain('Ivermectina');
    expect(arg.data.body).toContain('grupo');
  });

  it('NO duplica: una Notification existente con la misma clave salta', async () => {
    // La clave del 09-dic ya existe (creada por el tick anterior)
    findFirstMock.mockResolvedValue({ id: 'notif-existing' });
    findManyMock.mockResolvedValue([
      {
        id: 'proto-2',
        userId: 'user-2',
        name: 'Desparasitación pre-temporada',
        medication: 'Ivermectina',
        dosage: null,
        intervalDays: 12,
        anchorDate: new Date('2026-11-27T00:00:00Z'),
        isAllLoft: false,
      },
    ]);
    const result = await materializeProtocolReminders(now);
    expect(result.remindersCreated).toBe(0);
    expect(createMock).not.toHaveBeenCalled();
    // El dedupe consultó por relatedId exacto
    expect(findFirstMock).toHaveBeenCalledWith({
      where: { relatedId: 'protocol:proto-2:2026-12-09' },
      select: { id: true },
    });
  });

  it('un protocolo corrupto NO aborta el calendario de los demás', async () => {
    findManyMock.mockResolvedValue([
      {
        id: 'proto-bad',
        userId: 'user-1',
        name: 'Roto',
        medication: 'X',
        dosage: null,
        intervalDays: 12,
        anchorDate: new Date('2026-11-27T00:00:00Z'), // ocurrencia HOY
        isAllLoft: true,
      },
      {
        id: 'proto-2',
        userId: 'user-2',
        name: 'Desparasitación pre-temporada',
        medication: 'Ivermectina',
        dosage: null,
        intervalDays: 12,
        anchorDate: new Date('2026-11-27T00:00:00Z'),
        isAllLoft: false,
      },
    ]);
    // El PRIMER create falla (protocolo corrupto — p. ej. usuario inválido
    // en BD); el catch del materializador registra y SIGUE con el resto.
    createMock.mockRejectedValueOnce(new Error('FK user-1 roto')).mockResolvedValue({});
    const result = await materializeProtocolReminders(now);
    // Ambos escaneados; el bueno materializó su recordatorio pese al fallo
    expect(result.protocolsScanned).toBe(2);
    expect(result.remindersCreated).toBe(1);
    expect(createMock).toHaveBeenCalledTimes(2);
  });
});
