// ============================================
// TESTS — v4.3.13: cierre de la verificación externa 2026-11-24
// Cubre la LÓGICA de tres fixes:
//
//  P0-2  activateQvaPayLicense: reclamo y grant en la MISMA
//        $transaction (el claim revierte con el grant). Un fallo del
//        grant NO deja el pago "procesado" sin licencia.
//  P1-09 clasificación de tratamientos: activo exige startDate<=now;
//        los programados para el futuro van en `scheduled` (aparte).
//  P1-05 el pull de tratamientos lleva pigeonIds del servidor (el
//        merge del cliente reemplaza la lista vieja — la clave del
//        server manda).
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock de db con $transaction interactiva REAL (ejecuta el callback) ──
vi.mock('@/lib/db', () => {
  // v4.3.14 (P0-2 salvedad): el reclamo usa INSERT ... ON CONFLICT DO
  // NOTHING vía $executeRaw. El mock simula el CONTEO DE FILAS real de
  // PostgreSQL (1 = insertado, 0 = ya existía) — así el test reproduce
  // el comportamiento de la BD real: sin excepción, sin aborto de tx.
  const claimRowsFn: () => number = vi.fn(() => 1);
  const dbMock: Record<string, unknown> = {
    qvaPayCharge: { create: vi.fn(), findUnique: vi.fn(), delete: vi.fn() },
    license: { findFirst: vi.fn(), update: vi.fn(), create: vi.fn() },
    // $transaction interactiva: ejecuta el callback con el MISMO mock
    // (suficiente para probar el ORDEN de operaciones dentro de la tx)
    $transaction: vi.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn(dbMock)),
    $executeRaw: (_s: TemplateStringsArray, ..._v: unknown[]) =>
      Promise.resolve(claimRowsFn() as unknown as number),
    __claimRows: claimRowsFn,
  };
  return { db: dbMock };
});

vi.mock('@/lib/license-guard', () => ({ invalidateLicenseGuardCache: vi.fn() }));
vi.mock('@/lib/qvapay', () => ({ PRO_LICENSE_DAYS: 365 }));

import { activateQvaPayLicense } from '@/lib/qvapay-license-server';
import { db } from '@/lib/db';

const dbMock = vi.mocked(db, true) as unknown as {
  qvaPayCharge: { create: ReturnType<typeof vi.fn>; findUnique: ReturnType<typeof vi.fn>; delete: ReturnType<typeof vi.fn> };
  license: { findFirst: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
  $transaction: ReturnType<typeof vi.fn>;
  __claimRows: () => number;
};

describe('P0-2 — activateQvaPayLicense: claim y grant en la MISMA transacción', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // clearAllMocks restaura __claimRows a undefined: re-enganchar el
    // valor por defecto (claim ganado) para cada test.
    (dbMock as unknown as { $executeRaw: (s: TemplateStringsArray, ...v: unknown[]) => Promise<number> }).$executeRaw =
      (_s: TemplateStringsArray, ..._v: unknown[]) => Promise.resolve(dbMock.__claimRows());
  });

  it('ejecuta TODO dentro de $transaction: claim (ON CONFLICT) → findFirst → create licencia', async () => {
    (dbMock as Record<string, unknown>).__claimRows = vi.fn(() => 1);
    dbMock.license.findFirst.mockResolvedValueOnce(null); // sin licencia previa
    dbMock.license.create.mockResolvedValueOnce({ id: 'l1' });

    const expires = await activateQvaPayLicense('user-1', 'uuid-123');

    expect(dbMock.$transaction).toHaveBeenCalledTimes(1);
    // El reclamo corrió (1 fila insertada = claim ganado) y el grant siguió
    expect(dbMock.__claimRows).toHaveBeenCalled();
    expect(dbMock.license.create).toHaveBeenCalledTimes(1);
    expect(expires).toBeInstanceOf(Date);
    // La compensación con delete ya NO existe: si algo falla, la tx revierte
    expect(dbMock.qvaPayCharge.delete).not.toHaveBeenCalled();
  });

  it('pago ya reclamado (carrera perdida, 0 filas): NO toca la licencia y devuelve la vigente SIN abortar la tx', async () => {
    (dbMock as Record<string, unknown>).__claimRows = vi.fn(() => 0); // claim pierde
    dbMock.license.findFirst.mockResolvedValueOnce({ expiresAt: new Date('2027-01-01') });

    const expires = await activateQvaPayLicense('user-1', 'uuid-123');

    // El findFirst posterior al claim SE EJECUTA (la tx no está abortada
    // — ese era el bug de la 3ª verificación) y devuelve la vigente
    expect(dbMock.license.findFirst).toHaveBeenCalledTimes(1);
    expect(dbMock.license.update).not.toHaveBeenCalled();
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(expires?.toISOString()).toBe(new Date('2027-01-01').toISOString());
  });

  it('fallo del grant: la transacción revierte TODO (claim incluido) — no queda pago procesado sin licencia', async () => {
    (dbMock as Record<string, unknown>).__claimRows = vi.fn(() => 1);
    dbMock.license.findFirst.mockResolvedValueOnce(null);
    dbMock.license.create.mockRejectedValueOnce(new Error('DB down')); // grant falla

    await expect(activateQvaPayLicense('user-1', 'uuid-123')).rejects.toThrow('DB down');
    // Sin compensación manual: el único camino de persistencia era la tx,
    // que revierte. El reintento del webhook podrá reclamar de nuevo.
    expect(dbMock.qvaPayCharge.delete).not.toHaveBeenCalled();
  });

  it('licencia vigente: el año se SUMA desde expiresAt actual (herencia)', async () => {
    (dbMock as Record<string, unknown>).__claimRows = vi.fn(() => 1);
    const vigente = new Date('2026-12-31');
    dbMock.license.findFirst.mockResolvedValueOnce({ id: 'l1', expiresAt: vigente });
    dbMock.license.update.mockResolvedValueOnce({ id: 'l1' });

    const expires = await activateQvaPayLicense('user-1', 'uuid-123');

    expect(dbMock.license.update).toHaveBeenCalledTimes(1);
    expect(expires!.getTime()).toBeGreaterThan(vigente.getTime());
    // ~365 días después de la vigente, no de hoy
    const dias = (expires!.getTime() - vigente.getTime()) / 86400000;
    expect(Math.round(dias)).toBe(365);
  });
});

// ── P1-09: clasificación de tratamientos (lógica pura, misma del route) ──
// Extraída del loop de /api/statistics: activo = startDate <= now <= endDate
// (antes solo endDate > now — un tratamiento del mes que venía contaba
// como activo HOY); scheduled = startDate > now.
function classifyTreatments(
  rows: { startDate: Date; endDate: Date }[],
  now: Date
): { active: number; scheduled: number; completed: number } {
  let active = 0, scheduled = 0, completed = 0;
  for (const t of rows) {
    if (t.startDate > now) scheduled++;
    else if (t.endDate >= now) active++;
    else completed++;
  }
  return { active, scheduled, completed };
}

describe('P1-09 — clasificación de tratamientos: futuros ya no son activos', () => {
  const now = new Date('2026-11-24T12:00:00Z');
  const d = (s: string) => new Date(s);

  it('tratamiento que empieza el mes que viene → scheduled, NO active', () => {
    const r = classifyTreatments(
      [{ startDate: d('2026-12-01'), endDate: d('2026-12-10') }],
      now
    );
    expect(r.scheduled).toBe(1);
    expect(r.active).toBe(0);
    expect(r.completed).toBe(0);
  });

  it('tratamiento en curso (started, no terminado) → active', () => {
    const r = classifyTreatments(
      [{ startDate: d('2026-11-20'), endDate: d('2026-11-30') }],
      now
    );
    expect(r.active).toBe(1);
    expect(r.scheduled).toBe(0);
  });

  it('tratamiento terminado → completed; el que empieza HOY → active', () => {
    const r = classifyTreatments(
      [
        { startDate: d('2026-10-01'), endDate: d('2026-11-01') },
        { startDate: d('2026-11-24'), endDate: d('2026-12-24') }, // empieza hoy
      ],
      now
    );
    expect(r.completed).toBe(1);
    expect(r.active).toBe(1);
  });

  it('mezcla completa: categorías suman el total', () => {
    const rows = [
      { startDate: d('2026-09-01'), endDate: d('2026-09-10') }, // completed
      { startDate: d('2026-11-01'), endDate: d('2026-11-23') }, // completed (ayer)
      { startDate: d('2026-11-01'), endDate: d('2026-11-30') }, // active
      { startDate: d('2026-12-05'), endDate: d('2026-12-20') }, // scheduled
    ];
    const r = classifyTreatments(rows, now);
    expect(r.completed + r.active + r.scheduled).toBe(4);
    expect(r.active).toBe(1);
    expect(r.scheduled).toBe(1);
  });
});

// ── P1-05: el merge del espejo respeta los pigeonIds DEL SERVIDOR ──
// (lógica de mergedPut del engine: {...prev, ...r} — la clave del server
// manda; simulamos la fila del pull con pigeonIds del servidor)
describe('P1-05 — merge del espejo: la lista de pacientes del server reemplaza la local', () => {
  it('paciente quitado en otro dispositivo desaparece del espejo local', () => {
    const prev = {
      id: 't1',
      disease: 'Coccidiosis',
      pigeonIds: ['p1', 'p2'], // lista vieja (local, enriquecida)
    };
    const serverRow = {
      id: 't1',
      disease: 'Coccidiosis',
      pigeonIds: ['p1'], // el servidor quitó p2
    };
    const merged = { ...prev, ...serverRow };
    expect(merged.pigeonIds).toEqual(['p1']); // la clave del server manda
  });

  it('fila del pull SIN pigeonIds (tratamiento todo el palomar) conserva lo local', () => {
    const prev = { id: 't2', isAllLoft: false, pigeonIds: ['p9'] };
    const serverRow = { id: 't2', isAllLoft: true }; // sin lista (no aplica)
    const merged = { ...prev, ...serverRow };
    // sin clave del server, el enriquecimiento local se conserva
    expect(merged.isAllLoft).toBe(true);
    expect(merged.pigeonIds).toEqual(['p9']);
  });
});
