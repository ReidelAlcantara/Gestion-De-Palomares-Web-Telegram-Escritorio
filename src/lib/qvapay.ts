// ============================================
// QVAPAY MINI-APP CORE (server-only) - PalomaGest v5.0
// ============================================
// Núcleo de la integración con QvaPay mini-apps (Fase 1 del plan
// docs/plan-qvapay-miniapps.md). TODO el acceso a la plataforma queda
// aislado en este módulo (riesgo R9 del plan: si QvaPay cambia su
// API/SDK, solo se toca este archivo).
//
// Tres responsabilidades (directrices oficiales qvapay.com/docs/miniapps):
//  1. verifyQvaPayInitData  — identidad: valida la firma HMAC del
//     init_data que devuelve QvaPay.auth.requestLogin({scopes}).
//     Implementación EXACTA de la doc oficial (§Identity):
//       data_check_string = campos ordenados alfabéticamente
//                           "clave=valor" unidos por "\n" (sin hash)
//       secret_key        = HMAC_SHA256("QvaPayMiniApp", app-secret)
//       hash              = hex(HMAC_SHA256(secret_key, data_check_string))
//     + chequeo de app_uuid (anti-spoofing), frescura de auth_date y
//       registro de nonce (anti-replay). Comparación timing-safe.
//  2. createQvaPayInvoice   — cobros: factura vía
//     POST https://api.qvapay.com/v2/create_invoice (headers app-id /
//     app-secret). El producto SOLO se entrega con el webhook firmado,
//     nunca por el frontend.
//  3. isValidQvaPayWebhook  — webhook de pago: HMAC-SHA256 del cuerpo
//     CRUDO con app-secret (header x-qvapay-signature: sha256=<hex>)
//     + ventana del x-qvapay-timestamp (anti-replay). Idempotencia por
//     transaction_uuid: tarea de la ruta /api/webhooks/qvapay.
//
// SECRETOS: QVAPAY_APP_SECRET se lee EN CADA LLAMADA (nunca se hornea
// en el cliente ni se exporta fuera del servidor). Fail-closed: sin
// secretos configurados, todo devuelve null/error.
// ============================================
import { createHmac, timingSafeEqual, randomInt } from 'crypto';
import { PRO_PRICE_QUSD } from './pricing';

// ============================================
// Constantes de plataforma
// ============================================

const QVAPAY_API_BASE = 'https://api.qvapay.com';

// P0-I3 (auditoría 2026-11-10): tope de 10 s para las llamadas
// servidor→QvaPay (create_invoice / transactions). Un hang de la API
// externa no debe retener funciones serverless ni congelar pantallas.
const QVAPAY_FETCH_TIMEOUT_MS = 10_000;

// Precio de la licencia Pro anual en qUSD (qUSD es 1:1 con USD por
// diseño de la plataforma — plan §8.2). Debe coincidir con la UI y
// con la validación del webhook.
// v4.24.0: fuente única en src/lib/pricing.ts (1 qUSD/año; el webhook
// acepta además el legacy 4 qUSD durante la ventana de transición).
export const PRO_LICENSE_PRICE_QUSD = PRO_PRICE_QUSD;

// Duración de la licencia Pro activada por un pago QvaPay
export const PRO_LICENSE_DAYS = 365;

// Ventana máxima de frescura del auth_date del init_data (igual que
// el validate() de Telegram: 24 h). El login ocurre al abrir la
// mini-app, así que auth_date siempre es reciente; 24 h cubre sesiones
// que validen al reanudar la app.
export const INIT_DATA_MAX_AGE_SECONDS = 24 * 60 * 60;

// Ventana del timestamp del webhook (anti-replay): QvaPay reintenta a
// los 5 y 30 s; 5 minutos de tolerancia cubre relojes desviados sin
// abrir ventana de replay.
export const WEBHOOK_MAX_AGE_SECONDS = 5 * 60;

// Alfabeto de los códigos de vinculación web (flujo C §5.2):
// sin caracteres ambiguos (0/O, 1/I/L) para lectura/dictado manual.
const LINK_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const LINK_CODE_LENGTH = 6;
export const LINK_CODE_TTL_MINUTES = 10;

// ============================================
// Lectura de secretos (en cada llamada: testeable y sin estado)
// ============================================

function getAppSecret(): string {
  return process.env.QVAPAY_APP_SECRET || '';
}

function getAppId(): string {
  return process.env.QVAPAY_APP_ID || '';
}

// app_uuid esperado dentro del init_data (anti-spoofing). Suele
// coincidir con QVAPAY_APP_ID; QVAPAY_APP_UUID tiene prioridad si está.
function getExpectedAppUuid(): string {
  return process.env.QVAPAY_APP_UUID || process.env.QVAPAY_APP_ID || '';
}

// ============================================
// Utilidades criptográficas compartidas
// ============================================

// Comparación timing-safe de dos hex strings (misma longitud).
// Longitudes distintas → false SIN lanzar (timingSafeEqual lanza si
// los buffers difieren en tamaño).
function safeEqualHex(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ============================================
// 1) IDENTIDAD: verificación del init_data (doc oficial §Identity)
// ============================================

export interface QvaPayInitUser {
  uuid: string;
  username?: string;
  name?: string;
  lastname?: string;
  avatar?: string;
  kyc?: boolean;
  gold?: boolean;
}

export interface VerifiedQvaPayIdentity {
  user: QvaPayInitUser;
  authDate: number;
  scopes: string[];
  nonce: string;
}

// Registro de nonces vistos (anti-replay del init_data).
// Map en memoria por instancia (Vercel serverless): un atacante con
// el mismo init_data firmado NO puede reusarlo ni en la misma
// instancia; entre instancias el auth_date (24 h) acota la ventana.
const seenNonces = new Map<string, number>();
const NONCE_TTL_MS = INIT_DATA_MAX_AGE_SECONDS * 1000;

function pruneNonces(): void {
  const now = Date.now();
  if (seenNonces.size < 1000) return; // poda perezosa: solo si crece
  for (const [nonce, seenAt] of seenNonces) {
    if (now - seenAt > NONCE_TTL_MS) seenNonces.delete(nonce);
  }
}

/**
 * Verifica la firma del init_data de QvaPay y devuelve la identidad
 * del usuario. Devuelve null si CUALQUIER chequeo falla (fail-closed):
 * firma inválida, app_uuid ajeno, auth_date caducado, nonce repetido,
 * user sin uuid o secretos sin configurar.
 *
 * Campos del init_data (query string firmada):
 *   auth_date, nonce, app_uuid, mini_app, scopes, user (JSON), hash
 *
 * opts.registerNonce (F3): por defecto true (registro anti-replay).
 * La ruta /api/auth/qvapay usa false en el SONDEO inicial (¿existe ya
 * la cuenta?) para que el MISMO init_data pueda reenviarse en la
 * llamada definitiva (create:true) que sí quema el nonce. Sin esta
 * opción, el sondeo invalidaría el init_data y el usuario tendría que
 * repetir el requestLogin nativo.
 */
export function verifyQvaPayInitData(
  initData: string,
  opts: { maxAgeSeconds?: number; registerNonce?: boolean } = {}
): VerifiedQvaPayIdentity | null {
  const appSecret = getAppSecret();
  const expectedAppUuid = getExpectedAppUuid();
  // Fail-closed: sin secretos no hay nada que verificar
  if (!appSecret || !expectedAppUuid || !initData) return null;

  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
    params.delete('hash');

    // data_check_string: campos ordenados alfabéticamente "clave=valor"
    // unidos por "\n" (algoritmo canónico de la doc oficial — igual
    // que Telegram Login Widget)
    const dataCheckString = [...params.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    // secret_key = HMAC_SHA256("QvaPayMiniApp", app-secret) — bytes crudos
    const secretKey = createHmac('sha256', 'QvaPayMiniApp').update(appSecret).digest();
    const expected = createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (!safeEqualHex(expected.toLowerCase(), hash.toLowerCase())) return null;

    // ── Chequeos post-firma (la firma es válida; ahora la semántica) ──

    // app_uuid: el init_data debe ser de ESTA mini-app (anti-spoofing:
    // un init_data firmado válido de OTRA app no vale aquí)
    const appUuid = params.get('app_uuid');
    if (appUuid !== expectedAppUuid) return null;

    // Frescura del auth_date (unix segundos)
    const authDate = Number(params.get('auth_date'));
    const maxAge = opts.maxAgeSeconds ?? INIT_DATA_MAX_AGE_SECONDS;
    if (!Number.isFinite(authDate) || authDate <= 0) return null;
    if (Math.floor(Date.now() / 1000) - authDate > maxAge) return null;

    // Nonce anti-replay: un init_data ya usado no vuelve a valer.
    // (F3) En modo sondeo —registerNonce:false— el chequeo se mantiene
    // (un nonce ya quemado tampoco vale para sondear) pero no se
    // registra: la llamada definitiva reutiliza este mismo init_data.
    const nonce = params.get('nonce') || '';
    if (!nonce) return null;
    pruneNonces();
    if (seenNonces.has(nonce)) return null;

    // user: JSON con uuid (identidad estable de QvaPay)
    const userRaw = params.get('user');
    if (!userRaw) return null;
    let user: QvaPayInitUser;
    try {
      user = JSON.parse(userRaw);
    } catch {
      return null;
    }
    if (!user || typeof user.uuid !== 'string' || !user.uuid) return null;

    // scopes: tolerante al formato (JSON array o CSV)
    const scopesRaw = params.get('scopes') || '';
    let scopes: string[] = [];
    try {
      const parsed = JSON.parse(scopesRaw);
      if (Array.isArray(parsed)) scopes = parsed.map(String);
    } catch {
      scopes = scopesRaw.split(',').map((s) => s.trim()).filter(Boolean);
    }

    // Registrar el nonce SOLO tras pasar todos los chequeos (y solo
    // cuando la llamada es definitiva — registro burns the nonce)
    if (opts.registerNonce !== false) {
      seenNonces.set(nonce, Date.now());
    }

    return { user, authDate, scopes, nonce };
  } catch {
    return null;
  }
}

// Test/limpieza: reset del registro de nonces (solo para tests)
export function __resetSeenNoncesForTests(): void {
  seenNonces.clear();
}

// ============================================
// 2) COBROS: creación de facturas (doc oficial §Payments)
// ============================================

export interface QvaPayInvoice {
  transactionUuid: string;
}

export interface CreateInvoiceOptions {
  /** Importe en qUSD (ej. 1.00). El webhook valida que el pago recibido coincida. */
  amount: number;
  /** Descripción visible para el usuario en QvaPay. */
  description: string;
  /** Identificador de nuestro lado (userId) — llega de vuelta en el webhook como remote_id. */
  remoteId: string;
  /** Horas de vida de la factura (default 24). */
  expiresInH?: number;
}

/**
 * Crea una factura QvaPay para la mini-app. Requiere autenticación de
 * App (headers app-id / app-secret). Devuelve el transaction_uuid que
 * el frontend pasa a QvaPay.payments.payInvoice(uuid).
 *
 * Lanza Error con mensaje descriptivo si la API rechaza o los
 * secretos no están configurados.
 */
export async function createQvaPayInvoice(opts: CreateInvoiceOptions): Promise<QvaPayInvoice> {
  const appId = getAppId();
  const appSecret = getAppSecret();
  if (!appId || !appSecret) {
    throw new Error('QVAPAY_APP_ID / QVAPAY_APP_SECRET no configurados en el servidor');
  }

  const expiresInH = opts.expiresInH ?? 24;
  const expireAt = new Date(Date.now() + expiresInH * 60 * 60 * 1000).toISOString();

  const res = await fetch(`${QVAPAY_API_BASE}/v2/create_invoice`, {
    method: 'POST',
    // P0-I3: sin timeout, una API de QvaPay colgada dejaba la
    // pantalla de pago esperando para siempre (y ocupando la
    // función serverless). 10 s es más que suficiente para el P99
    // de create_invoice.
    signal: AbortSignal.timeout(QVAPAY_FETCH_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      'app-id': appId,
      'app-secret': appSecret,
    },
    body: JSON.stringify({
      amount: opts.amount,
      description: opts.description,
      remote_id: opts.remoteId,
      webhook: `${process.env.NEXT_PUBLIC_APP_URL || ''}/api/webhooks/qvapay`,
      expire_at: expireAt,
    }),
  });

  const data = await res.json().catch(() => null);
  if (!res.ok || !data) {
    throw new Error(
      `QvaPay create_invoice falló (${res.status}): ${JSON.stringify(data).slice(0, 300)}`
    );
  }

  // La doc oficial documenta solo transaction_uuid en la respuesta;
  // se aceptan alias defensivos por si la API los añade (R9).
  const transactionUuid: string | undefined =
    data.transaction_uuid || data.uuid || data.id;
  if (!transactionUuid || typeof transactionUuid !== 'string') {
    throw new Error(`QvaPay create_invoice sin transaction_uuid: ${JSON.stringify(data).slice(0, 300)}`);
  }

  return { transactionUuid };
}

// ============================================
// 3) WEBHOOK: verificación de firma (doc oficial §Payments)
// ============================================

/**
 * Valida la firma del webhook de pago de QvaPay.
 *  - x-qvapay-signature: "sha256=<hex>" = HMAC-SHA256 del CUERPO CRUDO
 *    (el string recibido, sin re-serializar) con el app-secret.
 *  - x-qvapay-timestamp: unix segundos; se exige frescura ≤ 5 min
 *    (anti-replay de webhooks capturados y reenviados).
 *
 * Fail-closed: sin app-secret configurado, firma malformada, hex de
 * longitud incorrecta o timestamp fuera de ventana → false.
 */
export function isValidQvaPayWebhook(
  rawBody: string,
  signatureHeader: string | null,
  timestampHeader: string | null,
  opts: { maxAgeSeconds?: number } = {}
): boolean {
  const appSecret = getAppSecret();
  if (!appSecret || !rawBody || !signatureHeader) return false;

  // Formato "sha256=<hex64>"
  const match = /^sha256=([0-9a-f]{64})$/i.exec(signatureHeader.trim());
  if (!match) return false;

  // Ventana de timestamp (unix segundos). QvaPay siempre lo envía;
  // si llegara ausente se rechaza (fail-closed anti-replay).
  if (!timestampHeader) return false;
  const ts = Number(timestampHeader);
  if (!Number.isFinite(ts) || ts <= 0) return false;
  const maxAge = opts.maxAgeSeconds ?? WEBHOOK_MAX_AGE_SECONDS;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > maxAge) return false;

  const expected = createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex');
  return safeEqualHex(expected.toLowerCase(), match[1].toLowerCase());
}

// ============================================
// 4) COBROS F4: URL de pago y consulta de facturas
// ============================================

// URL pública donde se paga una factura de la App. Formato oficial
// descubierto en el código del botón embebido de QvaPay
// (www.qvapay.com/embed/v1/button.js → pathFor(invoice) = '/pay/<uuid>'):
// el usuario la abre en el navegador, inicia sesión en QvaPay si hace
// falta y paga la factura allí (flujo web/APK del plan §7-F4 — la doc
// de create_invoice no documenta la URL, pero el botón oficial la usa).
const QVAPAY_PAY_URL_BASE = 'https://www.qvapay.com/pay/';

/** UUID de transacción QvaPay (formato canónico 8-4-4-4-12 hex). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidQvaPayUuid(value: string): boolean {
  return UUID_RE.test(value);
}

/** URL pública de pago de una factura (pestaña nueva en web/APK). */
export function qvapayInvoicePaymentUrl(transactionUuid: string): string {
  return `${QVAPAY_PAY_URL_BASE}${transactionUuid}`;
}

export interface QvaPayTransactionStatus {
  /** Estado en QvaPay: 'paid' | 'pending' | 'cancelled' (u otro futuro). */
  status: string;
  /** Importe de la factura (qUSD). */
  amount: number;
  /** remote_id con el que se creó (nuestro userId) — null si no viene. */
  remoteId: string | null;
}

/**
 * Consulta el estado de una factura de ESTA App en QvaPay:
 * POST /v2/transactions/:uuid con credenciales de App (doc
 * /docs/merchants/transaction-detail; verificado en vivo el 2026-11-08
 * contra una factura sandbox de F0: responde
 * { message, transaction: { uuid, amount, status, remote_id, … } }).
 *
 * La doc de mini-apps (§Cobros) permite entregar el producto cuando
 * "tu servidor consulte la factura con /v2/transactions/:uuid": esta
 * función es esa vía. La usa /api/license/qvapay-payment/status como
 * respaldo del webhook (que sigue siendo la vía principal).
 *
 * Fail-closed: null si faltan credenciales, el uuid no es válido,
 * la API responde error o el cuerpo no tiene el formato esperado.
 */
export async function fetchQvaPayTransactionStatus(
  transactionUuid: string
): Promise<QvaPayTransactionStatus | null> {
  const appId = getAppId();
  const appSecret = getAppSecret();
  if (!appId || !appSecret || !isValidQvaPayUuid(transactionUuid)) return null;

  try {
    const res = await fetch(`${QVAPAY_API_BASE}/v2/transactions/${transactionUuid}`, {
      method: 'POST',
      // P0-I3: ídem — la consulta de estado alimenta el polling de
      // /status; un hang aquí castigaba a todo el que esperara pago
      signal: AbortSignal.timeout(QVAPAY_FETCH_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'app-id': appId,
        'app-secret': appSecret,
      },
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || !data) return null;

    // Respuesta: { message, transaction: {...} }. Tolerante a variantes
    // defensivas (data plano — patrón de otros endpoints de QvaPay).
    const tx = data.transaction || data.data || data;
    const status = typeof tx.status === 'string' ? tx.status.toLowerCase() : '';
    if (!status) return null;
    const amount = Number(tx.amount);
    if (!Number.isFinite(amount)) return null;
    return {
      status,
      amount,
      remoteId: typeof tx.remote_id === 'string' ? tx.remote_id : null,
    };
  } catch {
    return null;
  }
}

// ── Throttle/caché de la consulta (para el polling de /status) ──
// El endpoint de estado la usa para no golpear la API de QvaPay más
// de 1 vez cada 10 s por factura: el rate limit de QvaPay para
// endpoints de cobro es de 5 requests / 20 s por App (doc §Introducción)
// y el polling del cliente (~4 s) solo debe castigar nuestra BD.
// Map en memoria por instancia (Vercel serverless), igual que el
// registro de nonces.
const TX_QUERY_TTL_MS = 10_000;
const txQueryCache = new Map<string, { at: number; result: QvaPayTransactionStatus | null }>();

/** Solo para tests: reset del throttle de consultas. */
export function __resetTxQueryCacheForTests(): void {
  txQueryCache.clear();
}

/**
 * fetchQvaPayTransactionStatus con throttle por uuid: dentro de la
 * ventana de 10 s devuelve el resultado en caché sin llamar a la API.
 */
export async function fetchQvaPayTransactionStatusThrottled(
  transactionUuid: string
): Promise<QvaPayTransactionStatus | null> {
  // poda perezosa
  if (txQueryCache.size >= 500) {
    const now = Date.now();
    for (const [uuid, entry] of txQueryCache) {
      if (now - entry.at > TX_QUERY_TTL_MS) txQueryCache.delete(uuid);
    }
  }
  const cached = txQueryCache.get(transactionUuid);
  if (cached && Date.now() - cached.at <= TX_QUERY_TTL_MS) return cached.result;
  const result = await fetchQvaPayTransactionStatus(transactionUuid);
  txQueryCache.set(transactionUuid, { at: Date.now(), result });
  return result;
}

// ============================================
// 5) CÓDIGOS DE VINCULACIÓN WEB (flujo C §5.2 — Fase 5)
// ============================================

/**
 * Genera un código de vinculación de 6 caracteres (A-Z2-9 sin
 * ambiguos) con PRNG criptográfico. El almacenamiento (QvaPayLinkCode),
 * el canje atómico y el polling viven en las rutas de Fase 5.
 */
export function generateQvaPayLinkCode(): string {
  let code = '';
  for (let i = 0; i < LINK_CODE_LENGTH; i++) {
    code += LINK_CODE_ALPHABET[randomInt(0, LINK_CODE_ALPHABET.length)];
  }
  return code;
}
