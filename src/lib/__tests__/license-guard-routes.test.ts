// ============================================
// BARRIDO DEL GUARD DE LICENCIA POR RUTA (P0-C3, sesión 16)
// ============================================
// Los tests de src/lib/__tests__/license-guard.test.ts cubren el lib
// y 4 rutas de muestra. Este archivo bloquee la garantía COMPLETA:
// cada uno de los 38 métodos de escritura cableados al guard
// responde 402 LICENSE_REQUIRED ANTES de tocar la capa de datos.
//
// El mock de BD solo implementa db.user.findUnique (lo único que
// consultan el guard y, en rankings/award, el chequeo de admin).
// Cualquier acceso a otro modelo (db.pigeon, db.breeding…) es
// undefined → TypeError → 500 ≠ 402 y el test lo caza: así se
// detecta una ruta donde el guard falte o quede después de la BD.
//
// Orden verificado por handler: auth (401) → licencia (402) → datos.
// Excepción documentada: rankings/award valida admin ANTES (la
// administración no depende de la licencia del dueño) — el test le
// inyecta el admin de entorno para llegar hasta el guard.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mock de BD: SOLO user.findUnique (guard + isAdminUser) ──
const findUniqueMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    user: { findUnique: (...a: unknown[]) => findUniqueMock(...a) },
    // Ningún otro modelo: un handler que pase el guard y toque datos
    // revienta (db.pigeon === undefined → TypeError → 500 ≠ 402).
  },
}));

const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
  // rankings/award valida admin ANTES del guard: dejarlo pasar para
  // que el test llegue hasta la licencia (el chequeo de admin en sí
  // no es objeto de este barrido)
  isAdminUser: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/auth', () => ({
  extractUserId: authMock.extractUserId,
  isAdminUser: authMock.isAdminUser,
}));

import { invalidateLicenseGuardCache } from '@/lib/license-guard';

// ==== Rutas cableadas al guard (38 métodos) ====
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
const USER_ID = 'user-vencido-s16';
const DAY = 24 * 60 * 60 * 1000;

// Usuario autenticado, admin de entorno (para rankings/award), con el
// trial vencido hace 400 días y sin licencias → el guard debe cortar.
const EXPIRED_USER = {
  createdAt: new Date(Date.now() - 400 * DAY),
  licenses: [], // sin licencia activa
  telegramId: 'tg-admin-s16', // coincide con ADMIN_TELEGRAM_ID del test
};

beforeEach(() => {
  vi.clearAllMocks();
  process.env.ADMIN_TELEGRAM_ID = 'tg-admin-s16';
  authMock.extractUserId.mockResolvedValue(USER_ID);
  findUniqueMock.mockReset();
  findUniqueMock.mockResolvedValue(EXPIRED_USER);
  invalidateLicenseGuardCache(USER_ID);
});

// ==== Tabla: [nombre, llamada] — 38 escrituras ====
const CASES: Array<[string, () => Promise<Response>]> = [
  // Pigeons (5)
  ['POST /api/pigeons', () =>
    pigeonsPOST(jsonReq('/api/pigeons', 'POST', { name: 'Nueva', color: 'Gris', sex: 'FEMALE', role: 'Paloma' }))],
  ['PUT /api/pigeons/[id]', () => pigeonIdPUT(jsonReq(`/api/pigeons/${ID}`, 'PUT', { name: 'Hack' }), ID_PARAMS)],
  ['DELETE /api/pigeons/[id]', () => pigeonIdDELETE(req(`/api/pigeons/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['POST /api/pigeons/[id]/baja', () => bajaPOST(jsonReq(`/api/pigeons/${ID}/baja`, 'POST', {}), ID_PARAMS)],
  ['POST /api/pigeons/[id]/recover', () => recoverPOST(jsonReq(`/api/pigeons/${ID}/recover`, 'POST', {}), ID_PARAMS)],
  // Breedings (5)
  ['POST /api/breedings', () =>
    breedingsPOST(jsonReq('/api/breedings', 'POST', {
      maleId: '11111111-1111-1111-1111-111111111111',
      femaleId: '22222222-2222-2222-2222-222222222222',
    }))],
  ['PUT /api/breedings/[id]', () => breedingIdPUT(jsonReq(`/api/breedings/${ID}`, 'PUT', { notes: 'x' }), ID_PARAMS)],
  ['DELETE /api/breedings/[id]', () => breedingIdDELETE(req(`/api/breedings/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['POST /api/breedings/[id]/register-chick', () =>
    registerChickPOST(jsonReq(`/api/breedings/${ID}/register-chick`, 'POST', { chicks: [] }), ID_PARAMS)],
  ['PATCH /api/breedings/[id]/state', () =>
    breedingStatePATCH(jsonReq(`/api/breedings/${ID}/state`, 'PATCH', { state: 'INCUBATING' }), ID_PARAMS)],
  // Captures (3)
  ['POST /api/captures', () =>
    capturesPOST(jsonReq('/api/captures', 'POST', {
      capturerPigeonId: ID, capturedName: 'Presumida', capturedColor: 'Tinto',
      capturedSex: 'FEMALE', captureDate: '2026-01-01',
    }))],
  ['PUT /api/captures/[id]', () => captureIdPUT(jsonReq(`/api/captures/${ID}`, 'PUT', { capturedName: 'x' }), ID_PARAMS)],
  ['DELETE /api/captures/[id]', () => captureIdDELETE(req(`/api/captures/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Treatments (5)
  ['POST /api/treatments', () =>
    treatmentsPOST(jsonReq('/api/treatments', 'POST', {
      disease: 'Coccidiosis', medication: 'Coxidial', dosage: '1 ml', frequency: 'diaria',
      startDate: '2026-01-01', endDate: '2026-01-05', pigeonIds: [ID],
    }))],
  ['PUT /api/treatments/[id]', () => treatmentIdPUT(jsonReq(`/api/treatments/${ID}`, 'PUT', { name: 'x' }), ID_PARAMS)],
  ['PATCH /api/treatments/[id]', () => treatmentIdPATCH(jsonReq(`/api/treatments/${ID}`, 'PATCH', { action: 'complete' }), ID_PARAMS)],
  ['POST /api/treatments/[id]/pigeons', () =>
    treatPigeonsPOST(jsonReq(`/api/treatments/${ID}/pigeons`, 'POST', { pigeonId: ID }), ID_PARAMS)],
  ['DELETE /api/treatments/[id]/pigeons', () =>
    treatPigeonsDELETE(jsonReq(`/api/treatments/${ID}/pigeons`, 'DELETE', { pigeonId: ID }), ID_PARAMS)],
  // Transactions (3)
  ['POST /api/transactions', () =>
    transactionsPOST(jsonReq('/api/transactions', 'POST', { type: 'PURCHASE', itemType: 'ARTICLE', value: 10 }))],
  ['PUT /api/transactions/[id]', () => transactionIdPUT(jsonReq(`/api/transactions/${ID}`, 'PUT', { value: 5 }), ID_PARAMS)],
  ['DELETE /api/transactions/[id]', () => transactionIdDELETE(req(`/api/transactions/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Market (4)
  ['POST /api/market', () =>
    marketPOST(jsonReq('/api/market', 'POST', { type: 'ARTICLE', title: 'Comedero', price: 5 }))],
  ['PUT /api/market/[id]', () => marketIdPUT(jsonReq(`/api/market/${ID}`, 'PUT', { title: 'x' }), ID_PARAMS)],
  ['PATCH /api/market/[id]', () => marketIdPATCH(jsonReq(`/api/market/${ID}`, 'PATCH', { status: 'SOLD' }), ID_PARAMS)],
  ['DELETE /api/market/[id]', () => marketIdDELETE(req(`/api/market/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  // Competitions (4) — guard ANTES del chequeo de admin
  ['POST /api/competitions', () =>
    competitionsPOST(jsonReq('/api/competitions', 'POST', { name: 'Vuelta', type: 'GENERAL', date: '2026-01-01' }))],
  ['PUT /api/competitions/[id]', () => competitionIdPUT(jsonReq(`/api/competitions/${ID}`, 'PUT', { name: 'x' }), ID_PARAMS)],
  ['DELETE /api/competitions/[id]', () => competitionIdDELETE(req(`/api/competitions/${ID}`, { method: 'DELETE' }), ID_PARAMS)],
  ['POST /api/competitions/[id]/results', () =>
    competitionResultsPOST(jsonReq(`/api/competitions/${ID}/results`, 'POST', {}), ID_PARAMS)],
  // Catálogos (2)
  ['POST /api/configurable-lists', () =>
    catListPOST(jsonReq('/api/configurable-lists', 'POST', { listType: 'colors', value: 'Gris perla' }))],
  ['DELETE /api/configurable-lists?type&value', () =>
    catListDELETE(req(`/api/configurable-lists?type=colors&value=${encodeURIComponent('Gris perla')}`, { method: 'DELETE' }))],
  // Rankings (1) — admin ANTES del guard: el test inyecta el admin
  ['POST /api/rankings/award', () =>
    awardPOST(jsonReq('/api/rankings/award', 'POST', { period: '2026-10' }))],
  // Seed / settings / upload / sync (6)
  ['POST /api/seed', () => seedPOST(jsonReq('/api/seed', 'POST', {}))],
  ['POST /api/settings/import', () =>
    importPOST(jsonReq('/api/settings/import', 'POST', { appName: 'PalomaGest', data: {} }))],
  ['POST /api/settings/reset', () => resetPOST(jsonReq('/api/settings/reset', 'POST', {}))],
  ['POST /api/upload', () =>
    uploadPOST(jsonReq('/api/upload', 'POST', { image: 'data:image/png;base64,x', filename: 'f.png' }))],
  ['DELETE /api/upload?url', () =>
    uploadDELETE(req(`https://palomagest.test/api/upload?url=${encodeURIComponent('https://res.cloudinary.com/x.png')}`, { method: 'DELETE' }))],
  ['POST /api/sync/push', () =>
    syncPushPOST(jsonReq('/api/sync/push', 'POST', {
      ops: [{ clientOpId: 'op-pigeon-create-0001', entity: 'pigeons', action: 'create', data: { name: 'N' } }],
    }))],
];

describe('P0-C3 (barrido): las 38 escrituras deniegan con 402 antes de tocar datos', () => {
  for (const [name, call] of CASES) {
    it(name, async () => {
      const res = await call();

      expect(res.status).toBe(402);
      const body = await res.json();
      expect(body.code).toBe('LICENSE_REQUIRED');
      expect(body.error).toMatch(/licencia Pro/i);
    });
  }

  it('positivo: con licencia activa el guard deja pasar (muestra POST /api/pigeons)', async () => {
    findUniqueMock.mockResolvedValue({
      createdAt: new Date(Date.now() - 400 * DAY),
      licenses: [{ id: 'lic-activa' }], // Pro vigente
      telegramId: 'tg-admin-s16',
    });
    invalidateLicenseGuardCache(USER_ID);

    const res = await pigeonsPOST(
      jsonReq('/api/pigeons', 'POST', { name: 'Nueva', color: 'Gris', sex: 'FEMALE', role: 'Paloma' })
    );

    // El guard pasó; el handler sigue su curso. v4.3.13 (P1-01): el
    // POST ahora valida el enum del rol ANTES de tocar la BD — un rol
    // inválido responde 400 (antes llegaba al mock sin db.pigeon y
    // respondía 500). Ambos prueban que el 402 del guard NO salió.
    expect(res.status).not.toBe(402);
    expect([201, 400, 500]).toContain(res.status);
  });

  it('positivo: sync/push con licencia activa no recibe 402 del guard', async () => {
    findUniqueMock.mockResolvedValue({
      createdAt: new Date(Date.now() - 400 * DAY),
      licenses: [{ id: 'lic-activa' }],
      telegramId: 'tg-admin-s16',
    });
    invalidateLicenseGuardCache(USER_ID);

    const res = await syncPushPOST(jsonReq('/api/sync/push', 'POST', { ops: [] }));

    // Sin ops → 400 de validación del body, pero NUNCA el 402 del guard
    expect(res.status).not.toBe(402);
  });
});
