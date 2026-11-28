// ============================================
// TESTS — v4.3.19 (parte A): N-01 import de respaldos + P1-19a snapshot
// Informe: VERIFICACION-AUDITORIA-PALOMAGEST-2026-11-25-v4.3.16.md
// (parte B, con P1-19b bajaDate y P1-07 challenge, en
//  audit-fixes-v4319-b.test.ts)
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
const dbAll = vi.hoisted(() => ({
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  $transaction: vi.fn(),
  pigeon: { findUnique: vi.fn(), update: vi.fn(), create: vi.fn(), count: vi.fn() },
  pigeonProfileHistory: { create: vi.fn() },
  capture: { count: vi.fn() },
  breeding: { count: vi.fn() },
  treatment: { count: vi.fn() },
  transaction: { groupBy: vi.fn() },
  monthlyStatistics: { create: vi.fn() },
  syncOpLog: { findMany: vi.fn(), createMany: vi.fn() },
}));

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

import { POST as importPOST } from '@/app/api/settings/import/route';
import { GET as snapshotGET } from '@/app/api/statistics/monthly-snapshot/route';

// tx simulado para el $transaction del import
function makeTx() {
  return {
    pigeon: {
      create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
        id: `new-${String(data.name).toLowerCase()}`,
        ...data,
      })),
    },
    breeding: { create: vi.fn(async () => ({ id: 'b1' })) },
    treatment: { create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: data.id ? `new-t-${String(data.disease).toLowerCase()}` : 't1',
      ...data,
    })) },
    capture: { create: vi.fn(async () => ({ id: 'c1' })) },
    transaction: { create: vi.fn(async () => ({ id: 'tx1' })) },
    configurableList: { upsert: vi.fn(async () => ({ id: 'cl1' })) },
    // v4.9.0 (PG-17): secciones restaurables nuevas
    treatmentPigeon: { create: vi.fn(async () => ({ id: 'tp1' })) },
    monthlyStatistics: { upsert: vi.fn(async () => ({ id: 'ms1' })) },
    pigeonProfileHistory: { create: vi.fn(async () => ({ id: 'ph1' })) },
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  dbAll.user.findUnique.mockResolvedValue({ id: 'user-1', username: 'reidel' });
  dbAll.user.findMany.mockResolvedValue([{ id: 'user-1' }]);
});
// ============================================================
// Bloque 1 — N-01: import de respaldos conserva ringNumber
// ============================================================
describe('POST /api/settings/import — N-01: la anilla sobrevive al restore', () => {
  let tx: ReturnType<typeof makeTx>;

  beforeEach(() => {
    tx = makeTx();
    dbAll.$transaction.mockImplementation(async (cb: (t: unknown) => Promise<void>) => cb(tx));
  });

  it('respaldo v3 con anilla → el create recibe ringNumber (ida y vuelta)', async () => {
    const backup = {
      appName: 'PalomaGest',
      schemaVersion: 3,
      exportDate: '2026-11-26T00:00:00.000Z',
      pigeons: [
        {
          id: 'old-1',
          name: 'Aurora',
          color: 'Azul',
          sex: 'FEMALE',
          role: 'REPRODUCTOR',
          ringNumber: 'CU-2026-0345',
          status: 'ACTIVE',
        },
      ],
    };
    const res = await importPOST(
      req('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backup),
      })
    );
    expect(res.status).toBe(200);
    const createArgs = tx.pigeon.create.mock.calls[0][0];
    expect(createArgs.data.ringNumber).toBe('CU-2026-0345');
    // y el resto del contrato no cambia
    expect(createArgs.data.name).toBe('Aurora');
    expect(createArgs.data.userId).toBe('user-1');
  });

  it('respaldo v2 (pre-anilla) sigue importando (retrocompatible)', async () => {
    const backup = {
      appName: 'PalomaGest',
      schemaVersion: 2,
      pigeons: [{ name: 'Vieja', color: 'Negro', sex: 'MALE', role: 'CHICK' }],
    };
    const res = await importPOST(
      req('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(backup),
      })
    );
    expect(res.status).toBe(200);
    expect(tx.pigeon.create).toHaveBeenCalled();
  });

  it('respaldo con esquema v5 (futuro) → 422 con mensaje claro', async () => {
    const res = await importPOST(
      req('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appName: 'PalomaGest', schemaVersion: 5, pigeons: [] }),
      })
    );
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toContain('esquema v5');
  });

  it('v4.9.0 (PG-17): respaldo v4 con treatmentPigeons/monthlyStatistics/profileHistory → se restauran', async () => {
    // Esquema v4 (con manifest): el import restaura las secciones que
    // antes se descartaban en silencio (PG-17).
    const res = await importPOST(
      req('/api/settings/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          appName: 'PalomaGest',
          schemaVersion: 4,
          pigeons: [
            { id: 'pigeon-backup-01', name: 'Aurora', color: 'Azul', sex: 'FEMALE', role: 'VUELO' },
          ],
          treatments: [
            { id: 'treatment-backup-01', disease: 'Tricomoniasis', medication: 'Metronidazol', dosage: '1', frequency: 'Diaria', startDate: '2026-01-01', endDate: '2026-01-05' },
          ],
          treatmentPigeons: [
            { treatmentId: 'treatment-backup-01', pigeonId: 'pigeon-backup-01' },
          ],
          monthlyStatistics: [
            { year: 2026, month: 1, totalPigeons: 5, totalIncome: '100.50' },
          ],
          profileHistory: [
            { pigeonId: 'pigeon-backup-01', module: 'GENERAL', action: 'CREATED', summary: 'Registrada', createdAt: '2026-01-01T10:00:00.000Z' },
          ],
        }),
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    // 5 filas: paloma + tratamiento + treatmentPigeon + monthlyStatistics
    // + profileHistory (todas restauradas — incluidas las 3 secciones
    // que el import descartaba antes de v4.9.0)
    expect(body.imported).toBe(5);
    expect(body.skipped).toBe(0);
    expect(body.notRestored).toBeDefined();
  });
});

// ============================================================
// Bloque 2 — P1-19a: snapshot mensual filtra deletedAt
// ============================================================
describe('GET /api/statistics/monthly-snapshot — P1-19a: ignora tumbas', () => {
  it('los cinco conteos/groupBy llevan deletedAt: null en el where', async () => {
    // import estático: CRON_SECRET ya está fijado por vi.hoisted
    //
    // ¡OJO con el cursor! La ruta pagina usuarios por lotes
    // (cursor + skip: 1) y corta cuando un lote llega vacío. Si el
    // mock de findMany devuelve SIEMPRE la misma fila, el cursor no
    // avanza y la ruta entra en un bucle infinito (OOM del worker).
    // Primera llamada (sin cursor) → 1 usuario; siguiente → [].
    dbAll.user.findMany.mockImplementation(async (args?: { cursor?: unknown }) =>
      args?.cursor ? [] : [{ id: 'user-1' }]
    );
    dbAll.pigeon.count.mockResolvedValue(0);
    dbAll.capture.count.mockResolvedValue(0);
    dbAll.breeding.count.mockResolvedValue(0);
    dbAll.treatment.count.mockResolvedValue(0);
    dbAll.transaction.groupBy.mockResolvedValue([]);
    dbAll.monthlyStatistics.create.mockResolvedValue({});

    const res = await snapshotGET(
      req('/api/statistics/monthly-snapshot', {
        headers: { Authorization: 'Bearer test-cron-secret' },
      })
    );
    expect(res.status).toBe(200);

    const captureWhere = dbAll.capture.count.mock.calls[0][0].where;
    expect(captureWhere.deletedAt).toBeNull();

    // breeding: total + completadas (2 llamadas)
    expect(dbAll.breeding.count).toHaveBeenCalledTimes(2);
    for (const call of dbAll.breeding.count.mock.calls) {
      expect(call[0].where.deletedAt).toBeNull();
    }

    const treatmentWhere = dbAll.treatment.count.mock.calls[0][0].where;
    expect(treatmentWhere.deletedAt).toBeNull();

    const txWhere = dbAll.transaction.groupBy.mock.calls[0][0].where;
    expect(txWhere.deletedAt).toBeNull();
  });
});


