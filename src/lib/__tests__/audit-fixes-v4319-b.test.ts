// ============================================
// TESTS — v4.3.19 (parte B): P1-19b bajaDate en DELETE y sync/push
// + P1-07 rate limit del challenge
// Informe: VERIFICACION-AUDITORIA-PALOMAGEST-2026-11-25-v4.3.16.md
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
const req = (url: string, init?: NextInit) =>
  new NextRequest(`https://palomagest.test${url}`, init);

// ============================================================
// UN solo mock de db compartido por todas las rutas del archivo
// (vi.mock se iza: si se declara dos veces, la última pisa la
// primera y los beforeEach dejan de apuntar al mock vivo)
// ============================================================
const dbAll = vi.hoisted(() => {
  const raw = async () => 0;
  const models = {
    user: { findUnique: vi.fn(), findMany: vi.fn() },
    pigeon: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn() },
    pigeonProfileHistory: { create: vi.fn() },
    capture: { count: vi.fn() },
    breeding: { count: vi.fn() },
    treatment: { count: vi.fn() },
    transaction: { groupBy: vi.fn() },
    monthlyStatistics: { create: vi.fn() },
    syncOpLog: { findMany: vi.fn(), createMany: vi.fn() },
  };
  // v4.9.0 (PG-01): el sync/push corre en UNA $transaction con advisory
  // lock + savepoints — el cliente transaccional comparte los mismos
  // mocks (las llamadas quedan registradas en los mismos vi.fn()).
  const tx = { ...models, $executeRaw: raw, $executeRawUnsafe: raw };
  return {
    ...models,
    $executeRaw: raw,
    $executeRawUnsafe: raw,
    $transaction: vi.fn(async (fn: (t: typeof tx) => Promise<unknown>) => fn(tx)),
  };
});

vi.mock('@/lib/db', () => ({ db: dbAll }));
vi.mock('@/lib/auth', () => ({ extractUserId: vi.fn(async () => 'user-1') }));
vi.mock('@/lib/license-guard', () => ({
  // v4.7.0 (freemium): Pro → sin cuotas (requireFreeTierQuota/requireProFeature cortan antes)
  userHasActivePremium: vi.fn(async () => true),
}));
vi.mock('@/lib/catalog-lists', () => ({ catalogListTypeToShort: vi.fn(() => 'cl') }));
vi.mock('@/lib/notifications', () => ({ cancelTreatmentPlans: vi.fn(async () => {}) }));
vi.mock('@/generated/prisma/client', () => ({
  PrismaClient: class MockPrismaClient {},
  BreedingState: {
    CROSS_REGISTERED: 'CROSS_REGISTERED',
    EGGS_LAIN: 'EGGS_LAIN',
    INCUBATING: 'INCUBATING',
    CHICKS_BORN: 'CHICKS_BORN',
    COMPLETED: 'COMPLETED',
    FAILED: 'FAILED',
  },
  ConfigurableListType: {
    PIGEON_COLORS: 'PIGEON_COLORS',
    PIGEON_BREEDS: 'PIGEON_BREEDS',
    CUSTOM_ROLES: 'CUSTOM_ROLES',
    WEATHER_CONDITIONS: 'WEATHER_CONDITIONS',
    ARTICLE_CATEGORIES: 'ARTICLE_CATEGORIES',
    DISEASES: 'DISEASES',
    MEDICATIONS: 'MEDICATIONS',
    TREATMENT_FREQUENCIES: 'TREATMENT_FREQUENCIES',
  },
}));

// CRON_SECRET se lee al importar el módulo del snapshot: se fija
// ANTES de cualquier import estático (vi.hoisted corre primero)
vi.hoisted(() => {
  process.env.CRON_SECRET = 'test-cron-secret';
});

import { POST as pushPOST } from '@/app/api/sync/push/route';
import { POST as challengePOST } from '@/app/api/settings/export/challenge/route';
import { DELETE as pigeonDELETE } from '@/app/api/pigeons/[id]/route';

beforeEach(() => {
  vi.clearAllMocks();
  dbAll.user.findUnique.mockResolvedValue({ id: 'user-1', username: 'reidel' });
  dbAll.user.findMany.mockResolvedValue([{ id: 'user-1' }]);
});
// ============================================================
// Bloque 3 — P1-19b: los dos caminos de baja escriben bajaDate
// ============================================================
describe('DELETE /api/pigeons/[id] — P1-19b: escribe bajaDate', () => {
  const params = () => ({ params: Promise.resolve({ id: 'pigeon-12345678' }) });

  it('la baja directa registra status INACTIVE + bajaDate (hoy)', async () => {
    dbAll.pigeon.findUnique.mockResolvedValue({
      id: 'pigeon-12345678',
      userId: 'user-1',
      name: 'Aurora',
      status: 'ACTIVE',
      bajaDate: null,
      deletedAt: null,
    });
    dbAll.pigeon.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'pigeon-12345678',
        name: 'Aurora',
        ...data,
      })
    );
    dbAll.pigeonProfileHistory.create.mockResolvedValue({});

    const res = await pigeonDELETE(req('/api/pigeons/pigeon-12345678', { method: 'DELETE' }), params());
    expect(res.status).toBe(200);
    const updateArgs = dbAll.pigeon.update.mock.calls[0][0];
    expect(updateArgs.data.status).toBe('INACTIVE');
    expect(updateArgs.data.bajaDate).toBeInstanceOf(Date);
  });

  it('idempotente: si ya tenía bajaDate, se CONSERVA la original', async () => {
    const original = new Date('2026-01-15T00:00:00Z');
    dbAll.pigeon.findUnique.mockResolvedValue({
      id: 'pigeon-12345678',
      userId: 'user-1',
      name: 'Aurora',
      status: 'INACTIVE',
      bajaDate: original,
      deletedAt: null,
    });
    dbAll.pigeon.update.mockResolvedValue({});
    dbAll.pigeonProfileHistory.create.mockResolvedValue({});

    await pigeonDELETE(req('/api/pigeons/pigeon-12345678', { method: 'DELETE' }), params());
    const updateArgs = dbAll.pigeon.update.mock.calls[0][0];
    expect(updateArgs.data.bajaDate).toBe(original);
  });
});

describe('POST /api/sync/push — P1-19b: delete offline escribe bajaDate', () => {
  it('op delete → update con status INACTIVE y bajaDate (hoy)', async () => {
    dbAll.syncOpLog.findMany.mockResolvedValue([]);
    dbAll.syncOpLog.createMany.mockResolvedValue({ count: 0 });
    dbAll.pigeon.findUnique.mockResolvedValue({
      id: 'pigeon-12345678',
      userId: 'user-1',
      name: 'Aurora',
      status: 'ACTIVE',
      bajaDate: null,
      deletedAt: null,
    });
    dbAll.pigeon.update.mockImplementation(
      async ({ data }: { data: Record<string, unknown> }) => ({
        id: 'pigeon-12345678',
        name: 'Aurora',
        ...data,
      })
    );
    dbAll.pigeonProfileHistory.create.mockResolvedValue({});

    const res = await pushPOST(
      req('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ops: [
            {
              clientOpId: 'client-op-0001',
              entity: 'pigeons',
              action: 'delete',
              id: 'pigeon-12345678',
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);
    const updateArgs = dbAll.pigeon.update.mock.calls[0][0];
    expect(updateArgs.data.status).toBe('INACTIVE');
    expect(updateArgs.data.bajaDate).toBeInstanceOf(Date);
  });
});

// ============================================================
// Bloque 4 — P1-07: rate limit del challenge del export
// ============================================================
vi.mock('@/lib/export-stepup', () => ({
  createExportChallenge: vi.fn(() => ({ code: '654321', expiresInSeconds: 600 })),
}));

describe('POST /api/settings/export/challenge — P1-07: rate limit', () => {
  it('5 challenges por ventana: el 6º → 429 (no permite invalidar en bucle)', async () => {
    for (let i = 0; i < 5; i++) {
      const res = await challengePOST(req('/api/settings/export/challenge', { method: 'POST' }));
      expect(res.status).toBe(200);
    }
    const sixth = await challengePOST(req('/api/settings/export/challenge', { method: 'POST' }));
    expect(sixth.status).toBe(429);
    const body = await sixth.json();
    expect(body.error).toContain('Demasiados códigos');
  });
});
