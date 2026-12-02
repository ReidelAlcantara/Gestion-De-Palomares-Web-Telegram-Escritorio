// ============================================
// TESTS DE /api/license/qvapay-payment/status (Fase 4)
// ============================================
// Criterios de aceptación del plan (§7-F4):
//  - 401 sin sesión; 400 uuid inválido;
//  - BD local: licencia ya activada por el webhook → 'activated';
//  - Respaldo: QvaPay 'paid' + importe 1.00 + remote_id=usuario →
//    ACTIVA la licencia (misma idempotencia que el webhook);
//  - Anti-fraude: factura pagada de otro importe o de otro titular
//    → 'rejected' SIN activar;
//  - pending/cancelled/unknown reflejados;
//  - throttle: no golpear la API de QvaPay más de 1 vez/10 s por uuid.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mocks (vi.hoisted) ──
// v4.3.13 (P0-2): $transaction interactiva — el claim + grant van en
// una sola transacción; el mock ejecuta el callback con el mismo mock.
// v4.3.14 (P0-2 salvedad): el reclamo usa INSERT ... ON CONFLICT DO
// NOTHING vía $executeRaw — claimRowsFn() simula el conteo de filas de
// PostgreSQL (1 = insertado, 0 = ya existía).
const dbMock = vi.hoisted(() => {
  const claimRowsFn: () => number = vi.fn(() => 1);
  const mock = {
    license: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    licenseRequest: { updateMany: vi.fn() },
    qvaPayCharge: { findUnique: vi.fn(), create: vi.fn() },
    $transaction: vi.fn((fn: (tx: unknown) => Promise<unknown>) =>
      fn(mock as unknown as Parameters<typeof fn>[0])),
    $executeRaw: (_strings: TemplateStringsArray, ..._vals: unknown[]) =>
      Promise.resolve(claimRowsFn() as unknown as number),
  };
  // claimRows tipado como Mock (para mockReturnValueOnce en tests)
  return Object.assign(mock, { claimRows: claimRowsFn as unknown as ReturnType<typeof vi.fn> });
});

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
}));

const qvapayMock = vi.hoisted(() => ({
  fetchQvaPayTransactionStatusThrottled: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: dbMock }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));
vi.mock('@/lib/qvapay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/qvapay')>();
  return {
    ...actual,
    fetchQvaPayTransactionStatusThrottled: qvapayMock.fetchQvaPayTransactionStatusThrottled,
  };
});

import { GET } from '@/app/api/license/qvapay-payment/status/route';

const USER_ID = 'user-cuid-f4';
const OTHER_USER_ID = 'user-cuid-ajeno';
const TX_UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const CHARGE_NOTES = `qvapay_charge:${TX_UUID}`;

// ── BD en memoria (despacho por where, como Prisma) ──
// licenseByNotes: resultado de findFirst({notes}) (webhook/cargo)
// licenseByUser:  resultado de findFirst({userId}) (licencia previa)
// raceWithWebhook: el cargo aparece en la 2ª consulta por notes
//   (el webhook activó ENTRE el paso 1 y la idempotencia de la ruta)
let licenseByNotes: unknown;
let licenseByUser: unknown;
let raceWithWebhook = false;
let notesCalls = 0;

function statusRequest(uuid?: string): NextRequest {
  const url = new URL('https://palomagest.test/api/license/qvapay-payment/status');
  if (uuid !== undefined) url.searchParams.set('uuid', uuid);
  return new NextRequest(url, {
    method: 'GET',
    headers: { Authorization: `Bearer token-de-${USER_ID}` },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue(USER_ID);
  dbMock.license.create.mockResolvedValue({});
  dbMock.license.update.mockResolvedValue({});
  dbMock.licenseRequest.updateMany.mockResolvedValue({ count: 0 });
  dbMock.qvaPayCharge.findUnique.mockResolvedValue(null);
  dbMock.qvaPayCharge.create.mockResolvedValue({});
  licenseByNotes = null;
  licenseByUser = null;
  raceWithWebhook = false;
  notesCalls = 0;

  dbMock.license.findFirst.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
    if (where.notes !== undefined) {
      notesCalls++;
      if (raceWithWebhook) return notesCalls >= 2 ? { id: 'lic-webhook', userId: USER_ID } : null;
      return licenseByNotes;
    }
    if (where.userId !== undefined) return licenseByUser;
    return null;
  });
});

// ============================================
// Autenticación y validación de entrada
// ============================================
describe('GET /api/license/qvapay-payment/status — entrada', () => {
  it('responde 401 sin sesión válida', async () => {
    authMock.extractUserId.mockResolvedValue(null);

    const res = await GET(statusRequest(TX_UUID));

    expect(res.status).toBe(401);
    expect(qvapayMock.fetchQvaPayTransactionStatusThrottled).not.toHaveBeenCalled();
  });

  it('responde 400 con uuid ausente o inválido', async () => {
    expect((await GET(statusRequest())).status).toBe(400);
    expect((await GET(statusRequest('no-soy-un-uuid'))).status).toBe(400);
    expect((await GET(statusRequest('../../api/otra-ruta'))).status).toBe(400);
  });
});

// ============================================
// Vía 1: el webhook ya activó la licencia (BD local)
// ============================================
describe('GET /api/license/qvapay-payment/status — ya activada por webhook', () => {
  it('devuelve activated con la fecha de vencimiento, sin consultar QvaPay', async () => {
    const expiresAt = new Date('2027-11-08T00:00:00.000Z');
    licenseByNotes = { userId: USER_ID, expiresAt };

    const res = await GET(statusRequest(TX_UUID));

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('activated');
    expect(data.isPremium).toBe(true);
    expect(data.expiresAt).toBe(expiresAt.toISOString());
    expect(qvapayMock.fetchQvaPayTransactionStatusThrottled).not.toHaveBeenCalled();
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('si la licencia del cargo pertenece a OTRO usuario → rejected', async () => {
    licenseByNotes = { userId: OTHER_USER_ID, expiresAt: new Date() };

    const res = await GET(statusRequest(TX_UUID));

    expect(res.status).toBe(200);
    expect((await res.json()).status).toBe('rejected');
  });
});

// ============================================
// Vía 2: consulta de respaldo a QvaPay
// ============================================
describe('GET /api/license/qvapay-payment/status — consulta a QvaPay', () => {
  it('pending → pending (factura sin pagar)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'pending', amount: 1, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('pending');
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('cancelled → cancelled', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'cancelled', amount: 1, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('cancelled');
  });

  it('error de consulta (null) → unknown (el cliente sigue pollando)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue(null);

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('unknown');
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('paid + 1.00 qUSD + remote_id=usuario → ACTIVA la licencia (365 días)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.status).toBe('activated');
    expect(data.isPremium).toBe(true);

    // create con los campos del patrón del webhook
    expect(dbMock.license.create).toHaveBeenCalledTimes(1);
    const createArg = dbMock.license.create.mock.calls[0][0].data;
    expect(createArg.userId).toBe(USER_ID);
    expect(createArg.type).toBe('QVAPAY');
    expect(createArg.isActive).toBe(true);
    expect(createArg.notes).toBe(CHARGE_NOTES);
    expect(createArg.licenseKey).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    const dias = (createArg.expiresAt.getTime() - Date.now()) / 86400000;
    expect(dias).toBeGreaterThan(364);
    expect(dias).toBeLessThan(366);
    // solicitudes manuales pendientes → aprobadas
    expect(dbMock.licenseRequest.updateMany).toHaveBeenCalledWith({
      where: { userId: USER_ID, status: 'PENDING' },
      data: { status: 'APPROVED' },
    });
  });

  it('paid + 1.00 + licencia previa NO vencida → hereda la extensión (+365 desde expiresAt)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: USER_ID,
    });
    const previa = new Date(Date.now() + 100 * 86400000); // vence en 100 días
    licenseByUser = { id: 'lic-1', userId: USER_ID, expiresAt: previa };

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('activated');
    expect(dbMock.license.update).toHaveBeenCalledTimes(1);
    const updateArg = dbMock.license.update.mock.calls[0][0];
    expect(updateArg.where.id).toBe('lic-1');
    expect(updateArg.data.notes).toBe(CHARGE_NOTES);
    const dias = (updateArg.data.expiresAt.getTime() - previa.getTime()) / 86400000;
    expect(dias).toBeGreaterThan(364);
    expect(dias).toBeLessThan(366);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('paid pero importe 9.99 → rejected SIN activar (anti-fraude)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 9.99, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('rejected');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });

  it('paid con importe LEGACY 4.00 (factura en vuelo de la era anterior) → activa igual dentro de la ventana de transición (v4.24.0)', async () => {
    // Directriz 02-12: precio nuevo 1 qUSD, pero las facturas creadas
    // antes del cambio salieron a 4 y caducan a las 24 h — un pago
    // tardío con el precio viejo debe activar igual (cobrar sin
    // entregar es lo inaceptable). La ventana cierra el 2027-01-02.
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 4.0, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).not.toBe('rejected');
    expect(dbMock.license.create).toHaveBeenCalled();
  });

  it('paid pero remote_id ajeno → rejected SIN activar (factura de otro)', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: OTHER_USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('rejected');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });

  it('paid válido pero cargo ya procesado (carrera con webhook) → activated sin re-activar', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: USER_ID,
    });
    raceWithWebhook = true; // el webhook activa entre el paso 1 y la idempotencia

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('activated');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });
});

// ============================================
// Deuda técnica de F4, cerrada en F5 (tabla qvapay_charges)
// ============================================
describe('GET /api/license/qvapay-payment/status — idempotencia por qvapay_charges (F5)', () => {
  it('DEUDA F4: cargo viejo con notes SOBREESCRITO por otra factura → la tabla lo ve → activated SIN re-extender', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: USER_ID,
    });
    // notes ya no referencia ESTE uuid (la 2ª factura lo sobrescribió)
    // PERO el cargo constaba en qvapay_charges desde su primer procesado
    dbMock.qvaPayCharge.findUnique.mockResolvedValue({ id: 'charge-viejo' });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('activated');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
    // El perdedor tampoco intenta reclamar de nuevo
    expect(dbMock.qvaPayCharge.create).not.toHaveBeenCalled();
  });

  it('carrera con el webhook por el claim del INSERT (unique) → NO extiende, responde activated con la expiración vigente', async () => {
    qvapayMock.fetchQvaPayTransactionStatusThrottled.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: USER_ID,
    });
    // v4.3.14: el webhook reclamó el cargo JUSTO entre el chequeo y
    // nuestro INSERT — ON CONFLICT DO NOTHING inserta 0 filas
    dbMock.claimRows.mockReturnValueOnce(0);
    const vigente = new Date(Date.now() + 50 * 24 * 60 * 60 * 1000);
    // (1) paso 1 por notes → null; (2) idempotencia por notes → null;
    // (3) licencia vigente del usuario tras perder el claim (para
    // devolver su expiración en la respuesta)
    dbMock.license.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'lic-1', expiresAt: vigente });

    const res = await GET(statusRequest(TX_UUID));

    const data = await res.json();
    expect(data.status).toBe('activated');
    // El perdedor de la carrera NO toca la licencia
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
    expect(new Date(data.expiresAt).getTime()).toBe(vigente.getTime());
  });
});

// ============================================
// (Los tests del throttle de la consulta viven en
// src/lib/__tests__/qvapay.test.ts — fetchQvaPayTransactionStatusThrottled
// con el módulo real.)
// ============================================
