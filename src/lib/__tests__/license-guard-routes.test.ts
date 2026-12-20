// ============================================
// BARRIDO FREEMIUM POR RUTA (P0-C3 → v4.7.0)
// ============================================
// Los tests de src/lib/__tests__/license-guard.test.ts cubren el lib
// y rutas de muestra. Este archivo bloquee la garantía COMPLETA del
// modelo freemium real en TODAS las rutas que antes cableaban el
// guard de trial:
//
//   GRUPO 1 — CREACIÓN con cuota (7 rutas): usuario Free al límite →
//     402 FREE_LIMIT_REACHED ANTES de tocar la capa de datos.
//   GRUPO 2 — Funciones exclusivas Pro (settings/import, export,
//     export/challenge, statistics): Free → 402 PRO_FEATURE_REQUIRED.
//   GRUPO 3 — Gestión (PUT/PATCH/DELETE/baja/recover/state/pacientes/
//     share/photos, catálogos, seed, reset, upload, award,
//     competiciones admin): SIN puerta de licencia — el plan Free
//     gestiona sus registros siempre (respuesta ≠ 402).
//   GRUPO 4 — sync/push: el batch NUNCA recibe 402 global; el create
//     sobre el límite recibe error POR OPERACIÓN (no envenena el
//     outbox del cliente).
//
// El mock de BD implementa user.findUnique (guard + isAdminUser),
// los counts de las entidades con cuota y syncOpLog. Cualquier otro
// acceso es undefined → TypeError → 500: así se detecta una ruta
// donde la cuota falte o quede después de la capa de datos.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mock de BD: guard + counts + syncOpLog ──
const findUniqueMock = vi.hoisted(() => vi.fn());
const countMock = vi.hoisted(() => vi.fn());
// v4.9.0 (PG-01): el sync/push corre en UNA $transaction interactiva
// con advisory lock + savepoints — el mock expone $transaction y los
// raw como no-ops (el cliente transaccional comparte los modelos).
vi.mock('@/lib/db', () => {
  const models = {
    user: { findUnique: (...a: unknown[]) => findUniqueMock(...a) },
    pigeon: { count: (...a: unknown[]) => countMock(...a) },
    breeding: { count: (...a: unknown[]) => countMock(...a) },
    treatment: { count: (...a: unknown[]) => countMock(...a) },
    capture: { count: (...a: unknown[]) => countMock(...a) },
    transaction: { count: (...a: unknown[]) => countMock(...a) },
    marketListing: { count: (...a: unknown[]) => countMock(...a) },
    // V5 Fase D (P3): cuota de Capturas pro en el push — el barrido de
    // 402 cuenta las entidades nuevas (mock en 0 = sin consumo)
    season: { count: async () => 0 },
    round: { count: async () => 0 },
    training: { count: async () => 0 },
    // V5 Fase H (P7-2): cuota de pistas GPS (Free 2) — el barrido
    // cuenta gpsTrack.count (mock en countMock = al límite)
    gpsTrack: { count: (...a: unknown[]) => countMock(...a) },
    syncOpLog: {
      findMany: vi.fn(async () => []),
      createMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async () => ({})),
    },
  };
  const raw = async () => 0;
  const tx = { ...models, $executeRaw: raw, $executeRawUnsafe: raw };
  return {
    db: { ...models, $executeRaw: raw, $executeRawUnsafe: raw, $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx) },
  };
});

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
  isAdminUser: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/auth', () => ({
  extractUserId: authMock.extractUserId,
  isAdminUser: authMock.isAdminUser,
}));

import { invalidateLicenseGuardCache } from '@/lib/license-guard';

// ==== Rutas ====
import { POST as pigeonsPOST } from '@/app/api/pigeons/route';
import { PUT as pigeonIdPUT, DELETE as pigeonIdDELETE } from '@/app/api/pigeons/[id]/route';
import { POST as bajaPOST } from '@/app/api/pigeons/[id]/baja/route';
import { POST as recoverPOST } from '@/app/api/pigeons/[id]/recover/route';
import { POST as breedingsPOST } from '@/app/api/breedings/route';
import { PUT as breedingIdPUT, DELETE as breedingIdDELETE } from '@/app/api/breedings/[id]/route';
import { POST as registerChickPOST } from '@/app/api/breedings/[id]/register-chick/route';
import { PATCH as breedingStatePATCH } from '@/app/api/breedings/[id]/state/route';
import { POST as capturesPOST } from '@/app/api/captures/route';
import { PUT as captureIdPUT, DELETE as captureIdDELETE } from '@/app/api/captures/[id]/route';
import { POST as treatmentsPOST } from '@/app/api/treatments/route';
import { PUT as treatmentIdPUT, PATCH as treatmentIdPATCH } from '@/app/api/treatments/[id]/route';
import { POST as treatPigeonsPOST, DELETE as treatPigeonsDELETE } from '@/app/api/treatments/[id]/pigeons/route';
import { POST as transactionsPOST } from '@/app/api/transactions/route';
import { PUT as transactionIdPUT, DELETE as transactionIdDELETE } from '@/app/api/transactions/[id]/route';
import { POST as marketPOST } from '@/app/api/market/route';
import { PUT as marketIdPUT, PATCH as marketIdPATCH, DELETE as marketIdDELETE } from '@/app/api/market/[id]/route';
import { POST as competitionsPOST } from '@/app/api/competitions/route';
import { PUT as competitionIdPUT, DELETE as competitionIdDELETE } from '@/app/api/competitions/[id]/route';
import { POST as competitionResultsPOST } from '@/app/api/competitions/[id]/results/route';
import { POST as catListPOST, DELETE as catListDELETE } from '@/app/api/configurable-lists/route';
import { POST as awardPOST } from '@/app/api/rankings/award/route';
import { POST as seedPOST } from '@/app/api/seed/route';
import { POST as importPOST } from '@/app/api/settings/import/route';
import { POST as resetPOST } from '@/app/api/settings/reset/route';
import { POST as uploadPOST, DELETE as uploadDELETE } from '@/app/api/upload/route';
import { POST as syncPushPOST } from '@/app/api/sync/push/route';
import { POST as exportPOST } from '@/app/api/settings/export/route';
import { POST as exportChallengePOST } from '@/app/api/settings/export/challenge/route';
import { GET as statisticsGET } from '@/app/api/statistics/route';
// V5 Fase H (P7): las tres rutas nuevas del pilar telemetría entran
// al barrido — pista con cuota Free, tokens y CSV como funciones Pro.
import { POST as tracksPOST } from '@/app/api/tracks/route';
import { POST as tokensPOST } from '@/app/api/tokens/route';
import { GET as exportCsvGET } from '@/app/api/export/csv/route';

// ==== Helpers ====
type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

function jsonReq(url: string, method: string, body?: unknown): NextRequest {
  return req(url, {
    method,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

const ID = '11111111-1111-1111-1111-111111111111';
const ID_PARAMS = { params: Promise.resolve({ id: ID }) };
const USER_ID = 'user-free-s28';
const DAY = 24 * 60 * 60 * 1000;

// Usuario autenticado, admin de entorno, plan Free (sin licencia) y
// con TODAS las entidades al límite (count = 99).
const FREE_USER_AT_LIMIT = {
  createdAt: new Date(Date.now() - 400 * DAY),
  licenses: [], // plan Free
  telegramId: 'tg-admin-s28',
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_TELEGRAM_ID = 'tg-admin-s28';
  authMock.extractUserId.mockResolvedValue(USER_ID);
  findUniqueMock.mockReset();
  findUniqueMock.mockResolvedValue(FREE_USER_AT_LIMIT);
  countMock.mockReset();
  countMock.mockResolvedValue(99); // al límite en todas las entidades
  invalidateLicenseGuardCache(USER_ID);
});

// ============================================
// GRUPO 1 — Creación con cuota: 402 FREE_LIMIT_REACHED antes de datos
// ============================================
const QUOTA_CASES: Array<[string, () => Promise<Response>]> = [
  ['POST /api/pigeons', () =>
    pigeonsPOST(jsonReq('/api/pigeons', 'POST', { name: 'Nueva', color: 'Gris', sex: 'FEMALE', role: 'Paloma' }))],
  ['POST /api/breedings', () =>
    breedingsPOST(jsonReq('/api/breedings', 'POST', {
      maleId: '11111111-1111-1111-1111-111111111111',
      femaleId: '22222222-2222-2222-2222-222222222222',
    }))],
  ['POST /api/breedings/[id]/register-chick', () =>
    registerChickPOST(jsonReq(`/api/breedings/${ID}/register-chick`, 'POST', { chicks: [] }), ID_PARAMS)],
  ['POST /api/captures', () =>
    capturesPOST(jsonReq('/api/captures', 'POST', {
      capturerPigeonId: ID, capturedName: 'Presumida', capturedColor: 'Tinto',
      capturedSex: 'FEMALE', captureDate: '2026-01-01',
    }))],
  ['POST /api/treatments', () =>
    treatmentsPOST(jsonReq('/api/treatments', 'POST', {
      disease: 'Coccidiosis', medication: 'Coxidial', dosage: '1 ml', frequency: 'diaria',
      startDate: '2026-01-01', endDate: '2026-01-05', pigeonIds: [ID],
    }))],
  ['POST /api/transactions', () =>
    transactionsPOST(jsonReq('/api/transactions', 'POST', { type: 'PURCHASE', itemType: 'ARTICLE', value: 10 }))],
  ['POST /api/market', () =>
    marketPOST(jsonReq('/api/market', 'POST', { type: 'ARTICLE', title: 'Comedero', price: 5 }))],
  // V5 Fase H (P7-2): pistas GPS con cuota Free (gpsTrack = 2)
  ['POST /api/tracks', () =>
    tracksPOST(jsonReq('/api/tracks', 'POST', {
      name: 'Suelta', format: 'gpx',
      content: '<?xml version="1.0"?><gpx><trkseg><trkpt lat="10" lon="10"/><trkpt lat="10.01" lon="10.01"/></trkseg></gpx>',
    }))],
];

describe('v4.7.0 (barrido): creates con cuota deniegan con 402 FREE_LIMIT_REACHED antes de datos', () => {
  for (const [name, call] of QUOTA_CASES) {
    it(name, async () => {
      const res = await call();

      expect(res.status).toBe(402);
      const body = await res.json();
      expect(body.code).toBe('FREE_LIMIT_REACHED');
      expect(body.error).toMatch(/plan Free/i);
      expect(typeof body.limit).toBe('number');
      expect(body.current).toBe(99);
    });
  }
});

// ============================================
// GRUPO 2 — Funciones exclusivas Pro
// ============================================
const PRO_CASES: Array<[string, () => Promise<Response>]> = [
  ['POST /api/settings/import', () =>
    importPOST(jsonReq('/api/settings/import', 'POST', { appName: 'PalomaGest', data: {} }))],
  ['POST /api/settings/export', () =>
    exportPOST(jsonReq('/api/settings/export', 'POST', { code: '000000' }))],
  ['POST /api/settings/export/challenge', () =>
    exportChallengePOST(jsonReq('/api/settings/export/challenge', 'POST', {}))],
  ['GET /api/statistics', () =>
    statisticsGET(req('/api/statistics', { method: 'GET' }))],
  // V5 Fase H (P7-3): exportación CSV — misma compuerta Pro del
  // respaldo completo ('export')
  ['GET /api/export/csv', () =>
    exportCsvGET(req('/api/export/csv?type=pigeons', { method: 'GET' }))],
];

describe('v4.7.0 (barrido): funciones Pro deniegan con 402 PRO_FEATURE_REQUIRED', () => {
  for (const [name, call] of PRO_CASES) {
    it(name, async () => {
      const res = await call();

      expect(res.status).toBe(402);
      const body = await res.json();
      expect(body.code).toBe('PRO_FEATURE_REQUIRED');
    });
  }
});

// ============================================
// V5 Fase H (P7-1): la API v1 es función Pro con code PRO_PLAN_REQUIRED
// (distinto del genérico para que el consumidor programático distinga
// «plan» de «token inválido» sin parsear español — docs/API-V1.md).
// ============================================
describe('v5.f (barrido Fase H): los tokens de la API deniegan con 402 PRO_PLAN_REQUIRED', () => {
  it('POST /api/tokens', async () => {
    const res = await tokensPOST(jsonReq('/api/tokens', 'POST', { name: 'Script del club' }));

    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('PRO_PLAN_REQUIRED');
    expect(body.feature).toBe('api');
  });
});

// ============================================
// GRUPO 3 — Gestión: SIN puerta de licencia para el plan Free
// ============================================
const FREE_CASES: Array<[string, () => Promise<Response>]> = [
  // Pigeons
  ['PUT /api/pigeons/[id]', () => pigeonIdPUT(jsonReq(`/api/pigeons/${ID}`, 'PUT', { name: 'Hack' }), ID_PARAMS)],
  ['DELETE /api/pigeons/[id]', () => pigeonIdDELETE(req(`/api/pigeons/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['POST /api/pigeons/[id]/baja', () => bajaPOST(jsonReq(`/api/pigeons/${ID}/baja`, 'POST', {}), ID_PARAMS)],
  ['POST /api/pigeons/[id]/recover', () => recoverPOST(jsonReq(`/api/pigeons/${ID}/recover`, 'POST', {}), ID_PARAMS)],
  // Breedings
  ['PUT /api/breedings/[id]', () => breedingIdPUT(jsonReq(`/api/breedings/${ID}`, 'PUT', { notes: 'x' }), ID_PARAMS)],
  ['DELETE /api/breedings/[id]', () => breedingIdDELETE(req(`/api/breedings/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['PATCH /api/breedings/[id]/state', () =>
    breedingStatePATCH(jsonReq(`/api/breedings/${ID}/state`, 'PATCH', { state: 'INCUBATING' }), ID_PARAMS)],
  // Captures
  ['PUT /api/captures/[id]', () => captureIdPUT(jsonReq(`/api/captures/${ID}`, 'PUT', { capturedName: 'x' }), ID_PARAMS)],
  ['DELETE /api/captures/[id]', () => captureIdDELETE(req(`/api/captures/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Treatments
  ['PUT /api/treatments/[id]', () => treatmentIdPUT(jsonReq(`/api/treatments/${ID}`, 'PUT', { name: 'x' }), ID_PARAMS)],
  ['PATCH /api/treatments/[id]', () => treatmentIdPATCH(jsonReq(`/api/treatments/${ID}`, 'PATCH', { action: 'complete' }), ID_PARAMS)],
  ['POST /api/treatments/[id]/pigeons', () =>
    treatPigeonsPOST(jsonReq(`/api/treatments/${ID}/pigeons`, 'POST', { pigeonId: ID }), ID_PARAMS)],
  ['DELETE /api/treatments/[id]/pigeons', () =>
    treatPigeonsDELETE(jsonReq(`/api/treatments/${ID}/pigeons`, 'DELETE', { pigeonId: ID }), ID_PARAMS)],
  // Transactions
  ['PUT /api/transactions/[id]', () => transactionIdPUT(jsonReq(`/api/transactions/${ID}`, 'PUT', { value: 5 }), ID_PARAMS)],
  ['DELETE /api/transactions/[id]', () => transactionIdDELETE(req(`/api/transactions/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Market
  ['PUT /api/market/[id]', () => marketIdPUT(jsonReq(`/api/market/${ID}`, 'PUT', { title: 'x' }), ID_PARAMS)],
  ['PATCH /api/market/[id]', () => marketIdPATCH(jsonReq(`/api/market/${ID}`, 'PATCH', { status: 'SOLD' }), ID_PARAMS)],
  ['DELETE /api/market/[id]', () => marketIdDELETE(req(`/api/market/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Competiciones (admin)
  ['POST /api/competitions', () =>
    competitionsPOST(jsonReq('/api/competitions', 'POST', { name: 'Vuelta', type: 'GENERAL', date: '2026-01-01' }))],
  ['PUT /api/competitions/[id]', () => competitionIdPUT(jsonReq(`/api/competitions/${ID}`, 'PUT', { name: 'x' }), ID_PARAMS)],
  ['DELETE /api/competitions/[id]', () => competitionIdDELETE(req(`/api/competitions/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['POST /api/competitions/[id]/results', () =>
    competitionResultsPOST(jsonReq(`/api/competitions/${ID}/results`, 'POST', {}), ID_PARAMS)],
  // Catálogos / seed / reset / upload / award
  ['POST /api/configurable-lists', () =>
    catListPOST(jsonReq('/api/configurable-lists', 'POST', { listType: 'colors', value: 'Gris perla' }))],
  ['DELETE /api/configurable-lists?type&value', () =>
    catListDELETE(req(`/api/configurable-lists?type=colors&value=${encodeURIComponent('Gris perla')}`, { method: 'DELETE' }))],
  ['POST /api/rankings/award', () =>
    awardPOST(jsonReq('/api/rankings/award', 'POST', { period: '2026-10' }))],
  ['POST /api/seed', () => seedPOST(jsonReq('/api/seed', 'POST', {}))],
  ['POST /api/settings/reset', () => resetPOST(jsonReq('/api/settings/reset', 'POST', {}))],
  ['POST /api/upload', () =>
    uploadPOST(jsonReq('/api/upload', 'POST', { image: 'data:image/png;base64,x', filename: 'f.png' }))],
  ['DELETE /api/upload?url', () =>
    uploadDELETE(req(`https://palomagest.test/api/upload?url=${encodeURIComponent('https://res.cloudinary.com/x.png')}`, { method: 'DELETE' }))],
];

describe('v4.7.0 (barrido): la gestión de registros es LIBRE en el plan Free (sin 402)', () => {
  for (const [name, call] of FREE_CASES) {
    it(name, async () => {
      const res = await call();

      // El plan Free edita y borra SIEMPRE: ninguna de estas rutas
      // responde 402 (el 500/400 que sigue es del mock de BD sin
      // modelos de datos — prueba de que el guard ya no corta).
      expect(res.status).not.toBe(402);
    });
  }
});

// ============================================
// GRUPO 4 — sync/push: cuota por operación, nunca 402 global
// ============================================
describe('v4.7.0 (barrido): sync/push sin 402 global — cuota por op', () => {
  it('create sobre el límite → batch 200 con error individual', async () => {
    const res = await syncPushPOST(
      jsonReq('/api/sync/push', 'POST', {
        ops: [{ clientOpId: 'op-pigeon-create-0001', entity: 'pigeons', action: 'create', data: { name: 'N' } }],
      })
    );

    expect(res.status).toBe(200);
    const data = await res.json();
    const op = data.results.find((r: { clientOpId: string }) => r.clientOpId === 'op-pigeon-create-0001');
    expect(op.status).toBe('error');
    expect(op.error).toMatch(/plan Free/i);
  });

  it('update/delete sobre el límite → libres (pasan la cuota)', async () => {
    const res = await syncPushPOST(
      jsonReq('/api/sync/push', 'POST', {
        ops: [
          { clientOpId: 'op-pigeon-update-0001', entity: 'pigeons', action: 'update', id: ID, data: { name: 'N' } },
          { clientOpId: 'op-pigeon-delete-0001', entity: 'pigeons', action: 'delete', id: ID },
        ],
      })
    );

    // Sin 402 global; las ops pasan la cuota (el error posterior, si
    // lo hay, es del mock de BD — no de licencia)
    expect(res.status).toBe(200);
    const data = await res.json();
    for (const r of data.results) {
      expect(r.error || '').not.toMatch(/plan Free|licencia/i);
    }
  });
});

// ============================================
// Positivos: con licencia Pro nada deniega
// ============================================
describe('positivos: usuario Pro no recibe 402', () => {
  beforeEach(() => {
    findUniqueMock.mockResolvedValue({
      createdAt: new Date(Date.now() - 400 * DAY),
      licenses: [{ id: 'lic-activa' }], // Pro vigente
      telegramId: 'tg-admin-s28',
    });
    invalidateLicenseGuardCache(USER_ID);
  });

  it('POST /api/pigeons pasa la cuota (Pro ilimitado)', async () => {
    const res = await pigeonsPOST(
      jsonReq('/api/pigeons', 'POST', { name: 'Nueva', color: 'Gris', sex: 'FEMALE', role: 'Paloma' })
    );

    // La cuota pasó; el handler sigue su curso (rol inválido → 400,
    // o 500 del mock de BD — nunca el 402 de cuota). Pro no consulta
    // counts: corta antes.
    expect(res.status).not.toBe(402);
    expect(countMock).not.toHaveBeenCalled();
  });

  it('GET /api/statistics pasa el guard de función Pro', async () => {
    const res = await statisticsGET(req('/api/statistics', { method: 'GET' }));
    expect(res.status).not.toBe(402);
  });

  it('POST /api/sync/push sin ops → 400 de validación, sin 402', async () => {
    const res = await syncPushPOST(jsonReq('/api/sync/push', 'POST', { ops: [] }));
    expect(res.status).not.toBe(402);
  });
});
