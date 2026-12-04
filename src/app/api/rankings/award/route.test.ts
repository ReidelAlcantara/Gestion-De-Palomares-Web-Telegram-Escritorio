// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0)
// N-07: premiación idempotente — el período se RECLAMA con periodKey
// único DENTRO de la transacción que acredita; un reclamo concurrente
// (P2002) revierte todo y responde 409.
// N-08: empates — dos criadores empatados en 1º cobran 200 cada uno.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { Prisma } from '@/generated/prisma/client';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
const req = (init?: NextInit) =>
  new NextRequest('https://palomagest.test/api/rankings/award', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ period: 'month' }),
    ...init,
  });

const dbAll = vi.hoisted(() => {
  const state: {
    claims: Map<string, unknown>;
    failClaimWith?: unknown;
    pointTransactions: Array<{ userId: string; amount: number; reason: string }>;
  } = { claims: new Map(), pointTransactions: [] };

  interface MockDb {
    pointTransaction: { findFirst: ReturnType<typeof vi.fn>; create: ReturnType<typeof vi.fn> };
    rankingAwardClaim: { create: ReturnType<typeof vi.fn>; updateMany: ReturnType<typeof vi.fn> };
    userPoints: { upsert: ReturnType<typeof vi.fn> };
    capture: { groupBy: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
    __state: typeof state;
  }
  const db: MockDb = {} as MockDb;
  db.pointTransaction = {
    findFirst: vi.fn(async () => null), // sin marca legacy
    create: vi.fn(async ({ data }: { data: { userId: string; amount: number; reason: string } }) => {
      state.pointTransactions.push(data);
      return data;
    }),
  };
  db.rankingAwardClaim = {
    create: vi.fn(async ({ data }: { data: { periodKey: string } }) => {
      // Restricción UNIQUE simulada: el segundo create del MISMO
      // periodKey lanza P2002, igual que PostgreSQL en producción.
      if (state.claims.has(data.periodKey) || state.failClaimWith) {
        throw (
          state.failClaimWith ??
          new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
            code: 'P2002',
            clientVersion: 'test',
          })
        );
      }
      state.claims.set(data.periodKey, data);
      return data;
    }),
    updateMany: vi.fn(async () => ({ count: 1 })),
  };
  db.userPoints = {
    upsert: vi.fn(async ({ data }: { data: { totalPoints: number } }) => data),
  };
  db.capture = {
    // Dos criadores empatados en 10 capturas y un tercero con 8 (N-08)
    groupBy: vi.fn(async () => [
      { userId: 'u-a', _count: { id: 10 }, _min: { captureDate: new Date('2026-11-02') } },
      { userId: 'u-b', _count: { id: 10 }, _min: { captureDate: new Date('2026-11-05') } },
      { userId: 'u-c', _count: { id: 8 }, _min: { captureDate: new Date('2026-11-01') } },
    ]),
  };
  // $transaction con ROLLBACK simulado: si el callback lanza (la ruta
  // usa throw para abortar, p. ej. período sin capturas), lo escrito
  // durante la transacción se deshace — igual que Prisma en producción.
  db.$transaction = vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => {
    const claimsBefore = new Set(state.claims.keys());
    const txCount = state.pointTransactions.length;
    try {
      return await cb(db);
    } catch (err) {
      for (const k of [...state.claims.keys()]) {
        if (!claimsBefore.has(k)) state.claims.delete(k);
      }
      state.pointTransactions = state.pointTransactions.slice(0, txCount);
      throw err;
    }
  });
  return Object.assign(db, { __state: state }) as MockDb;
});

vi.mock('@/lib/db', () => ({ db: dbAll }));
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn(async () => 'admin-1'),
  isAdminUser: vi.fn(async () => true),
}));

import { POST } from '@/app/api/rankings/award/route';

beforeEach(() => {
  vi.clearAllMocks();
  dbAll.__state.claims.clear();
  dbAll.__state.pointTransactions = [];
  dbAll.__state.failClaimWith = undefined;
});

describe('N-07 + N-08: premiación idempotente con empates', () => {
  it('empate en 1º: AMBOS cobran 200 y el siguiente (3º) cobra 80 (N-08)', async () => {
    const res = await POST(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.awarded).toHaveLength(3);

    const byUser = Object.fromEntries(body.awarded.map((a: { userId: string }) => [a.userId, a]));
    expect(byUser['u-a'].rank).toBe(1);
    expect(byUser['u-b'].rank).toBe(1); // empate compartido
    expect(byUser['u-c'].rank).toBe(3); // salta el 2º (competition ranking)
    expect(byUser['u-a'].points).toBe(200);
    expect(byUser['u-b'].points).toBe(200);
    expect(byUser['u-c'].points).toBe(80);

    // Tres pointTransactions con las reasons de puesto compartido
    const reasons = dbAll.__state.pointTransactions.map((t) => t.reason);
    expect(reasons.filter((r) => r.endsWith('1st'))).toHaveLength(2);
    expect(reasons.filter((r) => r.endsWith('3rd'))).toHaveLength(1);
  });

  it('N-07 (LA corrección): P2002 del reclamo → 409 y CERO acreditaciones', async () => {
    // Simula el POST concurrente que ganó el reclamo: el UNIQUE ya existe
    dbAll.__state.claims.set('ranking_month_' + periodKeyOfPreviousMonth(), {});
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(dbAll.__state.pointTransactions).toHaveLength(0);
    expect(dbAll.userPoints.upsert).not.toHaveBeenCalled();
  });

  it('N-07: marca LEGACY (pointTransaction por reason) también bloquea', async () => {
    (dbAll.pointTransaction.findFirst as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ id: 'pt-1' });
    const res = await POST(req());
    expect(res.status).toBe(409);
    expect(dbAll.__state.pointTransactions).toHaveLength(0);
  });

  it('sin capturas en el período → mensaje claro y el reclamo NO queda consumido', async () => {
    (dbAll.capture.groupBy as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    const res = await POST(req());
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.message).toContain('No hay capturas');
    expect(dbAll.__state.claims.size).toBe(0); // revertido
    expect(dbAll.__state.pointTransactions).toHaveLength(0);
  });
});

/** periodKey exacto que construye la ruta para el mes anterior. */
function periodKeyOfPreviousMonth(): string {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  return `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`;
}
