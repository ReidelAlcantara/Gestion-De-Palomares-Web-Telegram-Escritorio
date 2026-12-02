// ============================================
// TESTS DE /api/license/qvapay-payment (Fase 4)
// ============================================
// Criterios de aceptación del plan (§7-F4):
//  - 401 sin sesión; rate limit (5/15 min) ANTES de facturar;
//  - 503 modo dormante sin credenciales QVAPAY_*;
//  - 404 usuario inexistente;
//  - happy path: factura 1.00 qUSD (v4.24.0), remote_id=userId, 24 h, con
//    paymentUrl oficial (qvapay.com/pay/<uuid>);
//  - 502 si QvaPay rechaza la creación.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mocks (vi.hoisted: se izan antes de los imports del módulo) ──
const dbMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
}));

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
}));

const qvapayMock = vi.hoisted(() => ({
  createQvaPayInvoice: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db: dbMock }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));
// Mock parcial: el resto (constantes, qvapayInvoicePaymentUrl) es real
vi.mock('@/lib/qvapay', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/qvapay')>();
  return { ...actual, createQvaPayInvoice: qvapayMock.createQvaPayInvoice };
});

import { POST } from '@/app/api/license/qvapay-payment/route';

const TX_UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

// Usuario distinto por test: el rate limit (Map en memoria del módulo
// rate-limit.ts) persiste entre tests del mismo archivo — sin esto,
// el test de 429 contamina a los demás (lección de qvapay-auth.test.ts).
let userSeq = 0;
let CURRENT_USER: string;

function paymentRequest(): NextRequest {
  return new NextRequest('https://palomagest.test/api/license/qvapay-payment', {
    method: 'POST',
    headers: { Authorization: `Bearer token-de-${CURRENT_USER}` },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  process.env.QVAPAY_APP_ID = '11111111-2222-3333-4444-555555555555';
  process.env.QVAPAY_APP_SECRET = 'test-app-secret-f4';
  CURRENT_USER = `user-cuid-f4-${++userSeq}`;
  authMock.extractUserId.mockImplementation(async () => CURRENT_USER);
  dbMock.user.findUnique.mockResolvedValue({ id: CURRENT_USER });
  qvapayMock.createQvaPayInvoice.mockResolvedValue({ transactionUuid: TX_UUID });
});

// ============================================
// Autenticación y validaciones
// ============================================
describe('POST /api/license/qvapay-payment — autenticación', () => {
  it('responde 401 sin sesión válida y NO crea facturas', async () => {
    authMock.extractUserId.mockResolvedValue(null);

    const res = await POST(paymentRequest());

    expect(res.status).toBe(401);
    expect(qvapayMock.createQvaPayInvoice).not.toHaveBeenCalled();
  });

  it('responde 503 (modo dormante) sin credenciales QVAPAY_*', async () => {
    delete process.env.QVAPAY_APP_ID;
    delete process.env.QVAPAY_APP_SECRET;

    const res = await POST(paymentRequest());

    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.configured).toBe(false);
    expect(qvapayMock.createQvaPayInvoice).not.toHaveBeenCalled();
    expect(dbMock.user.findUnique).not.toHaveBeenCalled();
  });

  it('responde 404 si el usuario no existe en BD', async () => {
    dbMock.user.findUnique.mockResolvedValue(null);

    const res = await POST(paymentRequest());

    expect(res.status).toBe(404);
    expect(qvapayMock.createQvaPayInvoice).not.toHaveBeenCalled();
  });
});

// ============================================
// Rate limit
// ============================================
describe('POST /api/license/qvapay-payment — rate limit', () => {
  it('la 6ª factura en 15 min → 429 sin llamar a QvaPay', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await POST(paymentRequest());
      expect(res.status).toBe(200);
    }
    expect(qvapayMock.createQvaPayInvoice).toHaveBeenCalledTimes(5);

    const sixth = await POST(paymentRequest());
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get('Retry-After')).toBeTruthy();
    // La 6ª llamada NO llega a facturar (rate limit antes de QvaPay)
    expect(qvapayMock.createQvaPayInvoice).toHaveBeenCalledTimes(5);
  });
});

// ============================================
// Creación de factura
// ============================================
describe('POST /api/license/qvapay-payment — happy path', () => {
  it('crea la factura de 1 qUSD con remote_id=userId y devuelve la URL de pago', async () => {
    const res = await POST(paymentRequest());

    expect(res.status).toBe(200);
    const data = await res.json();

    expect(data.success).toBe(true);
    expect(data.transactionUuid).toBe(TX_UUID);
    expect(data.paymentUrl).toBe(`https://www.qvapay.com/pay/${TX_UUID}`);
    expect(data.amount).toBe(1.0); // v4.24.0: precio nuevo
    expect(data.currency).toBe('qUSD');
    expect(data.licenseDays).toBe(365);
    expect(data.expiresInH).toBe(24);

    // La factura se crea EXACTAMENTE con los parámetros del plan
    expect(qvapayMock.createQvaPayInvoice).toHaveBeenCalledWith({
      amount: 1.0,
      description: 'PalomaGest Pro — 1 año',
      remoteId: CURRENT_USER,
      expiresInH: 24,
    });
  });

  it('responde 502 si QvaPay rechaza la creación de la factura', async () => {
    qvapayMock.createQvaPayInvoice.mockRejectedValue(
      new Error('QvaPay create_invoice falló (500)')
    );

    const res = await POST(paymentRequest());

    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data.error).toContain('factura');
  });
});
