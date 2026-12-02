// ============================================
// TESTS DEL NÚCLEO QVAPAY (Fase 1 del plan QvaPay)
// ============================================
// Verifica la implementación EXACTA del algoritmo oficial de firmas:
//  - init_data: data_check_string ordenado alfabéticamente, unido por
//    "\n", secret_key = HMAC_SHA256("QvaPayMiniApp", app-secret),
//    hash = hex(HMAC_SHA256(secret_key, data_check_string)).
//    Los vectores de prueba se construyen con la MISMA rutina de la
//    doc oficial (round-trip), más los casos de rechazo: firma
//    manipulada, app_uuid ajeno, auth_date caducado, nonce repetido.
//  - webhook: HMAC-SHA256 del cuerpo crudo + ventana de timestamp.
//  - códigos de vinculación: longitud y alfabeto sin ambiguos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { createHmac } from 'crypto';

import {
  verifyQvaPayInitData,
  isValidQvaPayWebhook,
  generateQvaPayLinkCode,
  __resetSeenNoncesForTests,
  PRO_LICENSE_PRICE_QUSD,
  LINK_CODE_LENGTH,
  isValidQvaPayUuid,
  qvapayInvoicePaymentUrl,
  fetchQvaPayTransactionStatus,
  fetchQvaPayTransactionStatusThrottled,
  __resetTxQueryCacheForTests,
} from '@/lib/qvapay';

// ============================================
// Helpers: construcción de vectores de prueba firmados
// ============================================

const APP_SECRET = 'test-app-secret-uuid-secreto';
const APP_UUID = '11111111-2222-3333-4444-555555555555';

function buildSignedInitData(
  fields: Record<string, string>,
  secret: string = APP_SECRET
): { initData: string; hash: string } {
  // Rutina canónica de la doc oficial (misma que verifyQvaPayInitData):
  // firma todos los campos excepto hash, ordenados alfabéticamente.
  const params = new URLSearchParams(fields);
  const dataCheckString = [...params.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');
  const secretKey = createHmac('sha256', 'QvaPayMiniApp').update(secret).digest();
  const hash = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');
  params.set('hash', hash);
  return { initData: params.toString(), hash };
}

function validFields(overrides: Record<string, string> = {}): Record<string, string> {
  return {
    auth_date: String(Math.floor(Date.now() / 1000) - 30), // hace 30 s
    nonce: `nonce-${Math.random().toString(36).slice(2)}`,
    app_uuid: APP_UUID,
    mini_app: 'palomagest',
    scopes: '["profile"]',
    user: JSON.stringify({
      uuid: 'usr-uuid-estable-0001',
      username: 'reidel',
      name: 'Reidel',
      lastname: 'Alcantara',
      avatar: 'https://cdn.qvapay.com/a/usr1.png',
    }),
    ...overrides,
  };
}

function buildWebhookHeaders(rawBody: string, secret: string = APP_SECRET) {
  const signature = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return {
    'x-qvapay-signature': `sha256=${signature}`,
    'x-qvapay-timestamp': String(Math.floor(Date.now() / 1000)),
  };
}

// ============================================
// Setup: secretos de prueba en cada test (el lib los lee por llamada)
// ============================================

beforeEach(() => {
  process.env.QVAPAY_APP_SECRET = APP_SECRET;
  process.env.QVAPAY_APP_ID = APP_UUID;
  delete process.env.QVAPAY_APP_UUID; // prioridad APP_UUID > APP_ID
  __resetSeenNoncesForTests();
});

// ============================================
// verifyQvaPayInitData
// ============================================
describe('verifyQvaPayInitData', () => {
  it('acepta un init_data firmado correctamente y devuelve la identidad', () => {
    const { initData } = buildSignedInitData(validFields());
    const identity = verifyQvaPayInitData(initData);

    expect(identity).not.toBeNull();
    expect(identity!.user.uuid).toBe('usr-uuid-estable-0001');
    expect(identity!.user.username).toBe('reidel');
    expect(identity!.scopes).toEqual(['profile']);
  });

  it('respeta QVAPAY_APP_UUID con prioridad sobre QVAPAY_APP_ID', () => {
    process.env.QVAPAY_APP_UUID = 'otra-app-uuid';
    const { initData } = buildSignedInitData(validFields());
    // app_uuid del init_data (APP_UUID) ≠ QVAPAY_APP_UUID → rechazo
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza un hash manipulado (integridad)', () => {
    const { initData } = buildSignedInitData(validFields());
    // Cambia el último carácter hex del hash por otro distinto
    const tampered = initData.replace(/hash=([0-9a-f]+)$/, (_m, hex: string) => {
      const last = hex[hex.length - 1];
      return `hash=${hex.slice(0, -1)}${last === '0' ? '1' : '0'}`;
    });
    expect(tampered).not.toBe(initData);
    expect(verifyQvaPayInitData(tampered)).toBeNull();
  });

  it('rechaza un init_data de OTRA app (app_uuid ajeno)', () => {
    const { initData } = buildSignedInitData(
      validFields({ app_uuid: 'app-de-otro-desarrollador' })
    );
    // La firma es válida (se firmó con el mismo secret de prueba), pero
    // el app_uuid no es el nuestro → anti-spoofing
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza un init_data firmado con OTRO app-secret', () => {
    const { initData } = buildSignedInitData(validFields(), 'secret-de-otra-app');
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza un auth_date caducado (anti-venta de init_data viejo)', () => {
    const hace25h = Math.floor(Date.now() / 1000) - 25 * 60 * 60;
    const { initData } = buildSignedInitData(validFields({ auth_date: String(hace25h) }));
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza el REPLAY del mismo init_data (nonce ya visto)', () => {
    const fields = validFields(); // mismo nonce en ambas llamadas
    const { initData } = buildSignedInitData(fields);

    expect(verifyQvaPayInitData(initData)).not.toBeNull();
    // Segundo uso del MISMO init_data firmado → rechazado
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza un user sin uuid', () => {
    const { initData } = buildSignedInitData(
      validFields({ user: JSON.stringify({ username: 'sin-uuid' }) })
    );
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('rechaza un user con JSON corrupto', () => {
    const { initData } = buildSignedInitData(validFields({ user: '{no-json' }));
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('es fail-closed sin QVAPAY_APP_SECRET configurado', () => {
    delete process.env.QVAPAY_APP_SECRET;
    const { initData } = buildSignedInitData(validFields());
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('es fail-closed con un hash malformado (no hex64)', () => {
    const params = new URLSearchParams(validFields());
    params.set('hash', 'zzzz-no-es-hex');
    expect(verifyQvaPayInitData(params.toString())).toBeNull();
  });

  // ---------- F3: modo sondeo (registerNonce:false) ----------

  it('registerNonce:false NO quema el nonce: el mismo init_data verifica repetidamente', () => {
    const { initData } = buildSignedInitData(validFields());
    // El sondeo puede llamarse varias veces (reintentos de red, etc.)
    expect(verifyQvaPayInitData(initData, { registerNonce: false })).not.toBeNull();
    expect(verifyQvaPayInitData(initData, { registerNonce: false })).not.toBeNull();
    // ...y la llamada definitiva (registro activado) con el MISMO
    // init_data sigue siendo válida (F3: sondeo → confirmación)
    expect(verifyQvaPayInitData(initData)).not.toBeNull();
    // A partir de ahí, replay rechazado como siempre
    expect(verifyQvaPayInitData(initData)).toBeNull();
  });

  it('registerNonce:false sigue rechazando un nonce YA quemado', () => {
    const fields = validFields(); // mismo nonce
    const { initData } = buildSignedInitData(fields);
    // Llamada definitiva: quema el nonce
    expect(verifyQvaPayInitData(initData)).not.toBeNull();
    // El sondeo tampoco puede usar un nonce quemado
    expect(verifyQvaPayInitData(initData, { registerNonce: false })).toBeNull();
  });
});

// ============================================
// isValidQvaPayWebhook
// ============================================
describe('isValidQvaPayWebhook', () => {
  const body = JSON.stringify({
    transaction_uuid: '7c9e6679-7425-40de-944b-e07fc1f90ae7',
    remote_id: 'user-cuid-1',
    status: 'paid',
    amount: '1.00',
    signed: 0,
  });

  it('acepta firma y timestamp válidos', () => {
    const h = buildWebhookHeaders(body);
    expect(isValidQvaPayWebhook(body, h['x-qvapay-signature'], h['x-qvapay-timestamp'])).toBe(
      true
    );
  });

  it('rechaza firma inválida (cuerpo alterado tras la firma)', () => {
    const h = buildWebhookHeaders(body);
    const altered = body.replace('"1.00"', '"9.99"');
    expect(isValidQvaPayWebhook(altered, h['x-qvapay-signature'], h['x-qvapay-timestamp'])).toBe(
      false
    );
  });

  it('rechaza firma firmada con otro secret', () => {
    const h = buildWebhookHeaders(body, 'otro-secret');
    expect(isValidQvaPayWebhook(body, h['x-qvapay-signature'], h['x-qvapay-timestamp'])).toBe(
      false
    );
  });

  it('rechaza timestamp fuera de ventana (replay de webhook capturado)', () => {
    const signature = createHmac('sha256', APP_SECRET).update(body, 'utf8').digest('hex');
    const staleTs = String(Math.floor(Date.now() / 1000) - 3600); // hace 1 h
    expect(isValidQvaPayWebhook(body, `sha256=${signature}`, staleTs)).toBe(false);
  });

  it('rechaza sin timestamp (fail-closed anti-replay)', () => {
    const signature = createHmac('sha256', APP_SECRET).update(body, 'utf8').digest('hex');
    expect(isValidQvaPayWebhook(body, `sha256=${signature}`, null)).toBe(false);
  });

  it('rechaza firma malformada (sin prefijo sha256=)', () => {
    const signature = createHmac('sha256', APP_SECRET).update(body, 'utf8').digest('hex');
    const ts = String(Math.floor(Date.now() / 1000));
    expect(isValidQvaPayWebhook(body, signature, ts)).toBe(false); // sin "sha256="
  });

  it('rechaza sin cabecera de firma', () => {
    const ts = String(Math.floor(Date.now() / 1000));
    expect(isValidQvaPayWebhook(body, null, ts)).toBe(false);
  });

  it('es fail-closed sin QVAPAY_APP_SECRET configurado', () => {
    delete process.env.QVAPAY_APP_SECRET;
    const h = buildWebhookHeaders(body);
    expect(isValidQvaPayWebhook(body, h['x-qvapay-signature'], h['x-qvapay-timestamp'])).toBe(
      false
    );
  });
});

// ============================================
// generateQvaPayLinkCode
// ============================================
describe('generateQvaPayLinkCode', () => {
  it('genera códigos de 6 caracteres del alfabeto sin ambiguos', () => {
    const ambiguous = /[OIL01]/;
    for (let i = 0; i < 200; i++) {
      const code = generateQvaPayLinkCode();
      expect(code).toHaveLength(LINK_CODE_LENGTH);
      expect(code).toMatch(/^[A-Z2-9]+$/);
      expect(ambiguous.test(code)).toBe(false);
    }
  });

  it('genera códigos con entropía (no siempre iguales)', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i++) seen.add(generateQvaPayLinkCode());
    // 31^6 ≈ 887M de combinaciones: 50 muestras deben ser todas distintas
    expect(seen.size).toBe(50);
  });
});

// ============================================
// Constantes de monetización
// ============================================
describe('constantes de monetización', () => {
  it('el precio Pro es 1 qUSD (ancla v4.24.0: 1 USD/año, fuente única pricing.ts)', () => {
    expect(PRO_LICENSE_PRICE_QUSD).toBe(1.0);
  });
});

// ============================================
// F4: URL de pago y validación de uuid
// ============================================
describe('qvapayInvoicePaymentUrl', () => {
  it('construye la URL oficial de pago (formato del botón embebido)', () => {
    const uuid = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
    expect(qvapayInvoicePaymentUrl(uuid)).toBe(
      `https://www.qvapay.com/pay/${uuid}`
    );
  });
});

describe('isValidQvaPayUuid', () => {
  it('acepta el uuid canónico 8-4-4-4-12 hex', () => {
    expect(isValidQvaPayUuid('7c9e6679-7425-40de-944b-e07fc1f90ae7')).toBe(true);
  });

  it('acepta mayúsculas', () => {
    expect(isValidQvaPayUuid('7C9E6679-7425-40DE-944B-E07FC1F90AE7')).toBe(true);
  });

  it('rechaza uuid corto, con caracteres no hex y vacío', () => {
    expect(isValidQvaPayUuid('7c9e6679-7425')).toBe(false);
    expect(isValidQvaPayUuid('zzzzzzzz-7425-40de-944b-e07fc1f90ae7')).toBe(false);
    expect(isValidQvaPayUuid('')).toBe(false);
    expect(isValidQvaPayUuid('../../api/webhooks/qvapay')).toBe(false);
  });
});

// ============================================
// F4: consulta de factura (POST /v2/transactions/:uuid)
// ============================================
describe('fetchQvaPayTransactionStatus', () => {
  const UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

  beforeEach(() => {
    process.env.QVAPAY_APP_ID = '11111111-2222-3333-4444-555555555555';
    process.env.QVAPAY_APP_SECRET = 'test-app-secret-tx';
  });

  function txResponse(transaction: Record<string, unknown>, status = 200) {
    return new Response(JSON.stringify({ message: 'APP Transaction', transaction }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  it('normaliza una factura pagada (amount como string)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      txResponse({ uuid: UUID, amount: '1', status: 'paid', remote_id: 'user-1' })
    );
    vi.stubGlobal('fetch', fetchMock);

    const tx = await fetchQvaPayTransactionStatus(UUID);

    expect(tx).toEqual({ status: 'paid', amount: 1, remoteId: 'user-1' });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`https://api.qvapay.com/v2/transactions/${UUID}`);
    expect(init.method).toBe('POST');
    expect(init.headers['app-id']).toBe('11111111-2222-3333-4444-555555555555');
    expect(init.headers['app-secret']).toBe('test-app-secret-tx');
  });

  it('normaliza pending y cancelled, y el amount numérico', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      txResponse({ uuid: UUID, amount: 1.0, status: 'pending', remote_id: 'user-1' })
    ));
    expect(await fetchQvaPayTransactionStatus(UUID)).toEqual({
      status: 'pending', amount: 1, remoteId: 'user-1',
    });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      txResponse({ uuid: UUID, amount: 25.0, status: 'cancelled', remote_id: null })
    ));
    expect(await fetchQvaPayTransactionStatus(UUID)).toEqual({
      status: 'cancelled', amount: 25, remoteId: null,
    });
  });

  it('devuelve null con HTTP de error (404 factura ajena)', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(txResponse({}, 404)));
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();
  });

  it('devuelve null si el cuerpo no es JSON válido', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(
      new Response('<html>error</html>', { status: 200 })
    ));
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();
  });

  it('devuelve null si falta status o amount en la transacción', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(txResponse({ uuid: UUID, amount: '1' })));
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(txResponse({ uuid: UUID, status: 'paid' })));
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();
  });

  it('devuelve null si fetch lanza (red caída) — fail-closed', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('network down')));
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();
  });

  it('sin credenciales configuradas no llama a la API', async () => {
    delete process.env.QVAPAY_APP_ID;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchQvaPayTransactionStatus(UUID)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('con uuid inválido no llama a la API', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchQvaPayTransactionStatus('no-un-uuid')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// ============================================
// F4: throttle de la consulta (polling de /status)
// ============================================
describe('fetchQvaPayTransactionStatusThrottled', () => {
  const UUID = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
  const OTRO_UUID = '00000000-1111-2222-3333-444444444444';

  beforeEach(() => {
    process.env.QVAPAY_APP_ID = '11111111-2222-3333-4444-555555555555';
    process.env.QVAPAY_APP_SECRET = 'test-app-secret-tx';
    __resetTxQueryCacheForTests();
  });

  function pendingTx() {
    return new Response(
      JSON.stringify({
        message: 'APP Transaction',
        transaction: { uuid: UUID, amount: '1', status: 'pending', remote_id: 'u' },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }

  it('dos consultas inmediatas del mismo uuid → UNA sola llamada a la API', async () => {
    const fetchMock = vi.fn().mockResolvedValue(pendingTx());
    vi.stubGlobal('fetch', fetchMock);

    const a = await fetchQvaPayTransactionStatusThrottled(UUID);
    const b = await fetchQvaPayTransactionStatusThrottled(UUID);

    expect(a).toEqual({ status: 'pending', amount: 1, remoteId: 'u' });
    expect(b).toEqual(a);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uuid distinto no comparte la caché del throttle', async () => {
    const fetchMock = vi.fn().mockResolvedValue(pendingTx());
    vi.stubGlobal('fetch', fetchMock);

    await fetchQvaPayTransactionStatusThrottled(UUID);
    await fetchQvaPayTransactionStatusThrottled(OTRO_UUID);

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('un resultado null también se cachea (no martilla la API en errores)', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response('<html>error</html>', { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(await fetchQvaPayTransactionStatusThrottled(UUID)).toBeNull();
    expect(await fetchQvaPayTransactionStatusThrottled(UUID)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
