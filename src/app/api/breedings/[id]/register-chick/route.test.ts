// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0, N-02 — P1)
// register-chick: la reserva del TOTAL de palomas del usuario corre
// DENTRO de la transacción, bajo el candado por usuario. Matriz:
//   - Free 7/8 que registra 3 pichones → 402 y CERO pichones creados
//     (antes: pasaba el pre-check de 1 cupo y acababa con 10/8).
//   - Free 7/8 con 1 pichón → 201 (7+1 ≤ 8).
//   - Pro → sin límites.
//   - Reproducción cerrada → 400 con rollback de la reserva.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
const req = (url: string, init?: NextInit) =>
  new NextRequest(`https://palomagest.test${url}`, init);

// ============================================================
// Mock de db: $transaction ejecuta el callback con el MISMO objeto
// (tx === db) — suficiente para los asserts de este flujo.
// ============================================================
const dbAll = vi.hoisted(() => {
  interface MockDb {
    breeding: { findUnique: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> };
    user: { findUnique: ReturnType<typeof vi.fn> };
    pigeon: { count: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
    pigeonProfileHistory: { create: ReturnType<typeof vi.fn> };
    $queryRaw: ReturnType<typeof vi.fn>;
    $executeRaw: ReturnType<typeof vi.fn>;
    $transaction: ReturnType<typeof vi.fn>;
    __totalPigeons?: number;
  }
  const db: MockDb = {} as MockDb;
  db.breeding = {
    findUnique: vi.fn(async () => ({
      id: 'breeding-1',
      userId: 'user-1',
      state: 'CROSS_REGISTERED',
      maleId: 'm1',
      femaleId: 'f1',
      male: { id: 'm1', name: 'Macho' },
      female: { id: 'f1', name: 'Hembra' },
    })),
    update: vi.fn(async () => ({})),
  };
  db.user = { findUnique: vi.fn(async () => ({ id: 'user-1' })) };
  db.breeding.update = vi.fn(async () => ({}));
  db.pigeon = {
    count: vi.fn(async (args: Record<string, unknown>) => {
      // Primer count: pichones existentes de la reproducción (birthBreedingId)
      // Segundo count (reserva de cuota): TOTAL de palomas del usuario
      if ((args.where as Record<string, unknown>)?.birthBreedingId) return 0;
      return (dbAll as { __totalPigeons?: number }).__totalPigeons ?? 7;
    }),
    create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => ({
      id: `pigeon-${String(data.name)}`,
      ...data,
      birthDate: data.birthDate ?? null,
    })),
  };
  db.pigeonProfileHistory = { create: vi.fn(async () => ({})) };
  db.$queryRaw = vi.fn(async () => [{ state: 'CROSS_REGISTERED' }]);
  // v4.25.0 (N-02): el candado de cuota (pg_advisory_xact_lock) — no-op
  // en el mock (la serialización real la prueba el PostgreSQL de prod).
  db.$executeRaw = vi.fn(async () => 0);
  db.$transaction = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(db));
  return db as unknown as MockDb & { __totalPigeons?: number };
});

vi.mock('@/lib/db', () => ({ db: dbAll }));
vi.mock('@/lib/auth', () => ({ extractUserId: vi.fn(async () => 'user-1') }));
vi.mock('@/lib/license-guard', () => ({
  // Free por defecto (cada test puede fijar premium)
  userHasActivePremium: vi.fn(async () => false),
}));

// Módulo bajo test
import { POST } from '@/app/api/breedings/[id]/register-chick/route';
import { userHasActivePremium } from '@/lib/license-guard';

function chicksBody(n: number) {
  return {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chicks: Array.from({ length: n }, (_, i) => ({ name: `P${i + 1}` })) }),
  };
}

/** POST a la ruta con el body de pichones (params = Promise, contrato Next 15+). */
function postChicks(n: number) {
  return POST(req('/api/breedings/breeding-1/register-chick', chicksBody(n)), {
    params: Promise.resolve({ id: 'breeding-1' }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  (userHasActivePremium as ReturnType<typeof vi.fn>).mockResolvedValue(false);
  (dbAll as { __totalPigeons?: number }).__totalPigeons = 7;
});

describe('N-02: register-chick revalida el TOTAL bajo candado', () => {
  it('Free 7/8 registrando 3 pichones → 402 FREE_LIMIT_REACHED y NINGÚN create', async () => {
    const res = await postChicks(3);
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.limit).toBe(8);
    expect(body.current).toBe(7);
    // La transacción se revirtió: cero palomas creadas
    expect(dbAll.pigeon.create).not.toHaveBeenCalled();
  });

  it('Free 7/8 registrando 1 pichón → 201 (7+1 ≤ 8: dentro del límite)', async () => {
    const res = await postChicks(1);
    expect(res.status).toBe(201);
    expect(dbAll.pigeon.create).toHaveBeenCalledTimes(1);
  });

  it('Free 8/8 → el pre-check rechaza antes de parsear (fast-fail)', async () => {
    (dbAll as { __totalPigeons?: number }).__totalPigeons = 8;
    const res = await postChicks(1);
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
  });

  it('Pro → sin límites: 3 pichones con 7/8 → 201', async () => {
    (userHasActivePremium as ReturnType<typeof vi.fn>).mockResolvedValue(true);
    const res = await postChicks(3);
    expect(res.status).toBe(201);
    expect(dbAll.pigeon.create).toHaveBeenCalledTimes(3);
  });

  it('reproducción CERRADA → 400 y cero creates (abort ANTES de la reserva)', async () => {
    (dbAll.$queryRaw as ReturnType<typeof vi.fn>).mockResolvedValueOnce([{ state: 'COMPLETED' }]);
    const res = await postChicks(1);
    expect(res.status).toBe(400);
    expect(dbAll.pigeon.create).not.toHaveBeenCalled();
  });
});
