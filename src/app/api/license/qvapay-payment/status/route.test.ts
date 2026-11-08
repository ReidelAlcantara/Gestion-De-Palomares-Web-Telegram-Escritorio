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
const dbMock = vi.hoisted(() => ({
  license: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  licenseRequest: { updateMany: vi.fn() },
}));

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
}));

const qvapayMock = vi.hoisted(() => ({
  fetchQvaPayTransactionStatus: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: dbMock }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));
vi.mock('@/lib/qvapay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/qvapay')>();
  return { ...actual, fetchQvaPayTransactionStatus: qvapayMock.fetchQvaPayTransactionStatus };
});

import { GET, __resetQvaPayStatusCacheForTests } from '@/app/api/license/qvapay-payment/status/route';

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
  __resetQvaPayStatusCacheForTests();
  authMock.extractUserId.mockResolvedValue(USER_ID);
  dbMock.license.create.mockResolvedValue({});
  dbMock.license.update.mockResolvedValue({});
  dbMock.licenseRequest.updateMany.mockResolvedValue({ count: 0 });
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
    expect(qvapayMock.fetchQvaPayTransactionStatus).not.toHaveBeenCalled();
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
    expect(qvapayMock.fetchQvaPayTransactionStatus).not.toHaveBeenCalled();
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
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'pending', amount: 1, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('pending');
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('cancelled → cancelled', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'cancelled', amount: 1, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('cancelled');
  });

  it('error de consulta (null) → unknown (el cliente sigue pollando)', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue(null);

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('unknown');
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('paid + 1.00 qUSD + remote_id=usuario → ACTIVA la licencia (365 días)', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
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
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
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
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'paid', amount: 9.99, remoteId: USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('rejected');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });

  it('paid pero remote_id ajeno → rejected SIN activar (factura de otro)', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'paid', amount: 1, remoteId: OTHER_USER_ID,
    });

    const res = await GET(statusRequest(TX_UUID));

    expect((await res.json()).status).toBe('rejected');
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });

  it('paid válido pero cargo ya procesado (carrera con webhook) → activated sin re-activar', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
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
// Throttle de la consulta a QvaPay
// ============================================
describe('GET /api/license/qvapay-payment/status — throttle', () => {
  it('dos consultas inmediatas del mismo uuid → UNA sola llamada a QvaPay', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'pending', amount: 1, remoteId: USER_ID,
    });

    await GET(statusRequest(TX_UUID));
    await GET(statusRequest(TX_UUID));

    expect(qvapayMock.fetchQvaPayTransactionStatus).toHaveBeenCalledTimes(1);
  });

  it('uuid distinto no comparte la caché del throttle', async () => {
    qvapayMock.fetchQvaPayTransactionStatus.mockResolvedValue({
      status: 'pending', amount: 1, remoteId: USER_ID,
    });

    await GET(statusRequest(TX_UUID));
    await GET(statusRequest('00000000-1111-2222-3333-444444444444'));

    expect(qvapayMock.fetchQvaPayTransactionStatus).toHaveBeenCalledTimes(2);
  });
});
