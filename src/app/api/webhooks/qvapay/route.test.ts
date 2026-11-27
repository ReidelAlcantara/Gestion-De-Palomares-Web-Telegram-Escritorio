// ============================================
// TESTS DEL WEBHOOK DE PAGOS QVAPAY (Fase 1)
// ============================================
// Criterios de aceptación del plan (§7-F1):
//  (1) webhook simulado con firma correcta activa la licencia;
//      firma incorrecta → 401;
//      repetido → 200 sin doble activación (idempotencia).
// Además: estados no-paid ignorados, importe incorrecto no activa,
// usuario inexistente no rompe (2xx), y la BD jamás se toca sin
// firma válida (el mock es un Proxy que lanza — patrón auth-guard).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHmac } from 'crypto';

// ── Mock de la BD: funciones espía controladas por test ──
// (vi.hoisted: vi.mock se iza al inicio del archivo, por lo que la
//  fábrica no puede referenciar variables declaradas después)
// v4.3.13 (P0-2): $transaction interactiva — ejecuta el callback con
// el MISMO mock (claim + grant ahora viven en una sola transacción).
// v4.3.14 (P0-2 salvedad): el reclamo usa INSERT ... ON CONFLICT DO
// NOTHING vía $executeRaw — simular el conteo de filas de PostgreSQL
// (1 = insertado, 0 = ya existía). claimRowsFn() controla cada test.
const dbMock = vi.hoisted(() => {
  const claimRowsFn: () => number = vi.fn(() => 1);
  const mock = {
    user: { findUnique: vi.fn() },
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

vi.mock('@/lib/db', () => ({ db: dbMock }));

import { POST } from '@/app/api/webhooks/qvapay/route';

// ============================================
// Helpers
// ============================================

const APP_SECRET = 'test-app-secret-webhook';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

function webhookRequest(body: string, headers: Record<string, string>): NextRequest {
  return new NextRequest('https://palomagest.test/api/webhooks/qvapay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body,
  });
}

function signedHeaders(body: string, secret = APP_SECRET): Record<string, string> {
  const signature = createHmac('sha256', secret).update(body, 'utf8').digest('hex');
  return {
    'x-qvapay-signature': `sha256=${signature}`,
    'x-qvapay-timestamp': String(Math.floor(Date.now() / 1000)),
  };
}

function paidEvent(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    transaction_uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    remote_id: 'user-cuid-1',
    status: 'paid',
    amount: '4.00',
    signed: 0,
    created_at: '2026-11-08T12:00:00.000Z',
    updated_at: '2026-11-08T12:00:30.000Z',
    ...overrides,
  });
}

const USER_ROW = { id: 'user-cuid-1', username: 'Reidel', telegramId: '123', qvaPayUuid: null };

beforeEach(() => {
  vi.clearAllMocks();
  process.env.QVAPAY_APP_SECRET = APP_SECRET;
  process.env.QVAPAY_APP_ID = '11111111-2222-3333-4444-555555555555';
  delete process.env.QVAPAY_APP_UUID;
  // Defaults de qvapay_charges (F5): cargo desconocido y claim exitoso.
  // clearAllMocks NO borra implementaciones persistentes — sin esto,
  // el test de la deuda filtraría su findUnique a los siguientes.
  dbMock.qvaPayCharge.findUnique.mockResolvedValue(null);
  dbMock.qvaPayCharge.create.mockResolvedValue({});
});

// ============================================
// Firma inválida → 401 sin tocar la BD
// ============================================
describe('POST /api/webhooks/qvapay — autenticidad', () => {
  it('responde 401 con firma inválida y NO toca la BD', async () => {
    const body = paidEvent();
    const req = webhookRequest(body, {
      'x-qvapay-signature': 'sha256=' + 'a'.repeat(64),
      'x-qvapay-timestamp': String(Math.floor(Date.now() / 1000)),
    });

    const res = await POST(req);

    expect(res.status).toBe(401);
    expect(dbMock.user.findUnique).not.toHaveBeenCalled();
    expect(dbMock.license.findFirst).not.toHaveBeenCalled();
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('responde 401 sin cabeceras de firma (fail-closed)', async () => {
    const res = await POST(webhookRequest(paidEvent(), {}));

    expect(res.status).toBe(401);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('responde 401 sin QVAPAY_APP_SECRET configurado (fail-closed)', async () => {
    delete process.env.QVAPAY_APP_SECRET;
    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(401);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });
});

// ============================================
// Pago válido → activa la licencia QVAPAY
// ============================================
describe('POST /api/webhooks/qvapay — activación', () => {
  it('pago firmado (4.00 qUSD) crea la licencia Pro de 1 año', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);
    dbMock.license.findFirst.mockResolvedValue(null); // sin licencia previa
    dbMock.license.create.mockResolvedValue({});
    dbMock.licenseRequest.updateMany.mockResolvedValue({ count: 0 });

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);

    // Idempotencia global por transaction_uuid
    expect(dbMock.license.findFirst).toHaveBeenCalledWith({
      where: { notes: 'qvapay_charge:7c9e6679-7425-40de-944b-e07fc1f90ae7' },
      select: { id: true },
    });

    // Creación con type QVAPAY, activa, y expiración ~365 días
    expect(dbMock.license.create).toHaveBeenCalledTimes(1);
    const createArgs = dbMock.license.create.mock.calls[0][0];
    expect(createArgs.data.userId).toBe('user-cuid-1');
    expect(createArgs.data.type).toBe('QVAPAY');
    expect(createArgs.data.isActive).toBe(true);
    expect(createArgs.data.notes).toBe('qvapay_charge:7c9e6679-7425-40de-944b-e07fc1f90ae7');
    const days =
      (createArgs.data.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    expect(days).toBeGreaterThan(364);
    expect(days).toBeLessThan(366);

    // Solicitudes manuales pendientes → APPROVED
    expect(dbMock.licenseRequest.updateMany).toHaveBeenCalledWith({
      where: { userId: 'user-cuid-1', status: 'PENDING' },
      data: { status: 'APPROVED' },
    });
  });

  it('extiende DESDE la expiración vigente si la licencia aún no vence', async () => {
    const futura = new Date(Date.now() + 100 * 24 * 60 * 60 * 1000); // +100 días
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);
    // findFirst se llama DOS veces: (1) idempotencia por charge → null;
    // (2) licencia vigente del usuario → expira en 100 días
    dbMock.license.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'lic-1', expiresAt: futura });
    dbMock.license.update.mockResolvedValue({});

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.update).toHaveBeenCalledTimes(1);
    const updateArgs = dbMock.license.update.mock.calls[0][0];
    // 100 días restantes + 365 = ~465 días desde hoy
    const days =
      (updateArgs.data.expiresAt.getTime() - Date.now()) / (1000 * 60 * 60 * 24);
    expect(days).toBeGreaterThan(464);
    expect(days).toBeLessThan(466);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });
});

// ============================================
// Idempotencia (reintento del mismo pago)
// ============================================
describe('POST /api/webhooks/qvapay — idempotencia', () => {
  it('un webhook REPETIDO no re-activa (200 sin segunda activación)', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);
    // El reintento encuentra la licencia con el charge registrado
    dbMock.license.findFirst.mockResolvedValue({ id: 'lic-ya-procesada' });

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
    expect(dbMock.licenseRequest.updateMany).not.toHaveBeenCalled();
  });

  it('DEUDA F4 (cerrada en F5): reintento tardío con notes SOBREESCRITO por otra factura → el cargo ya está reclamado en qvapay_charges → 2xx SIN re-extender', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);
    // notes ya no referencia ESTE uuid: la SEGUNDA factura pagada lo
    // sobrescribió (el caso límite documentado en F4)
    dbMock.license.findFirst.mockResolvedValue(null);
    // Pero el cargo constaba en qvapay_charges desde su primer procesado
    dbMock.qvaPayCharge.findUnique.mockResolvedValue({ id: 'charge-viejo' });

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
    expect(dbMock.qvaPayCharge.create).not.toHaveBeenCalled();
  });

  it('carrera webhook↔status: el claim del INSERT falla (unique) → NO extiende y responde 2xx', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);
    const vigente = new Date(Date.now() + 50 * 24 * 60 * 60 * 1000);
    // (1) idempotencia por notes → null (aún no visible);
    // (2) licencia vigente del usuario (para devolver su expiración)
    dbMock.license.findFirst
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: 'lic-1', expiresAt: vigente });
    // v4.3.14: la otra vía reclamó el cargo justo entre el chequeo y el
    // INSERT — ON CONFLICT DO NOTHING inserta 0 filas (claimRows → 0)
    dbMock.claimRows.mockReturnValueOnce(0);

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    // El perdedor de la carrera NO toca la licencia
    expect(dbMock.license.create).not.toHaveBeenCalled();
    expect(dbMock.license.update).not.toHaveBeenCalled();
  });
});

// ============================================
// Estados e importes que NO activan
// ============================================
describe('POST /api/webhooks/qvapay — validaciones de negocio', () => {
  it('status FAILED se asume sin activar', async () => {
    const body = paidEvent({ status: 'FAILED' });
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.user.findUnique).not.toHaveBeenCalled();
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('importe incorrecto (9.99) NO activa la licencia', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);

    const body = paidEvent({ amount: '9.99' });
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.findFirst).not.toHaveBeenCalled();
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('usuario del remote_id inexistente se asume sin romper', async () => {
    dbMock.user.findUnique.mockResolvedValue(null);

    const body = paidEvent();
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });

  it('evento paid sin transaction_uuid no activa', async () => {
    dbMock.user.findUnique.mockResolvedValue(USER_ROW);

    const body = paidEvent({ transaction_uuid: '' });
    const res = await POST(webhookRequest(body, signedHeaders(body)));

    expect(res.status).toBe(200);
    expect(dbMock.license.create).not.toHaveBeenCalled();
  });
});
