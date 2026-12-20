// ============================================
// TESTS DEL GUARD DE LICENCIA + FREEMIUM (P0-C3 → v4.7.0)
// ============================================
// Verifica el modelo freemium REAL en el servidor:
//  1. userHasActivePremium: SOLO la licencia vigente da Pro
//     (v4.7.0: sin trial — el plan Free es para siempre)
//  2. Caché: resultado negativo caduca a los 60 s y la
//     invalidación tras activar una licencia es inmediata
//  3. requireFreeTierQuota: Free bajo el límite → null · Free al
//     límite → 402 FREE_LIMIT_REACHED · Pro → null siempre
//  4. REGRESIÓN de rutas: Free al límite → 402 FREE_LIMIT_REACHED
//     ANTES de tocar la capa de datos
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ---- Mock funcional de la BD (configurable por test) ----
// v4.9.0 (PG-01): el sync/push corre en UNA $transaction interactiva
// con advisory lock + savepoints — el mock expone $transaction (invoca
// el callback con un cliente transaccional) y los raw como no-ops.
const { findUniqueMock, countMock, rawNoop, syncOpLogMocks } = vi.hoisted(() => ({
  findUniqueMock: vi.fn(),
  countMock: vi.fn(),
  rawNoop: vi.fn(async () => 0),
  syncOpLogMocks: {
    findMany: vi.fn(async () => []),
    createMany: vi.fn(async () => ({ count: 0 })),
    create: vi.fn(async () => ({})),
  },
}));
vi.mock('@/lib/db', () => {
  const dbTarget = {
    user: { findUnique: (...a: unknown[]) => findUniqueMock(...a) },
    pigeon: { count: (...a: unknown[]) => countMock(...a) },
    breeding: { count: (...a: unknown[]) => countMock(...a) },
    treatment: { count: (...a: unknown[]) => countMock(...a) },
    capture: { count: (...a: unknown[]) => countMock(...a) },
    transaction: { count: (...a: unknown[]) => countMock(...a) },
    marketListing: { count: (...a: unknown[]) => countMock(...a) },
    // V5 Fase D (P3): el sync push cuenta las entidades de Capturas pro
    // bajo el candado de cuota — el mock las provee (0 = sin consumo)
    season: { count: async () => 0 },
    round: { count: async () => 0 },
    training: { count: async () => 0 },
    // sync/push: pre-chequeo de idempotencia (I-4) antes del loop
    syncOpLog: syncOpLogMocks,
    $executeRaw: rawNoop,
    $executeRawUnsafe: rawNoop,
  };
  return {
    db: new Proxy(
      {
        ...dbTarget,
        $transaction: (fn: (tx: typeof dbTarget) => Promise<unknown>) => fn(dbTarget),
      },
      {
        get(target, prop) {
          if (typeof prop === 'string' && prop in target) {
            return (target as Record<string, unknown>)[prop];
          }
          throw new Error(
            `ACCESO INESPERADO A LA BD (db.${String(prop)}): con cuota denegada el guard debe cortar ANTES de la capa de datos`
          );
        },
      }
    ),
  };
});

import {
  userHasActivePremium,
  invalidateLicenseGuardCache,
} from '@/lib/license-guard';
import {
  requireFreeTierQuota,
  requireProFeature,
  FREE_TIER_LIMITS,
} from '@/lib/freemium';

// ============================================
// Helpers
// ============================================
const DAY = 24 * 60 * 60 * 1000;
const userId = () => `u-${Math.random().toString(36).slice(2, 10)}`;

function userWith({
  createdAt,
  licenses,
}: {
  createdAt: Date;
  licenses?: { id: string }[];
}) {
  return { createdAt, licenses: licenses ?? [] };
}

// ============================================
// 1) userHasActivePremium — SOLO licencia vigente (sin trial)
// ============================================
describe('userHasActivePremium (v4.7.0: sin trial)', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('licencia Pro vigente → true', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [{ id: 'l1' }] })
    );
    expect(await userHasActivePremium(id)).toBe(true);
  });

  it('cuenta nueva sin licencia → false (plan Free: YA NO hay trial de 30 días)', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date(Date.now() - 5 * DAY) }));
    expect(await userHasActivePremium(id)).toBe(false);
  });

  it('cuenta antigua sin licencia (antes: trial vencido) → false', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date(Date.now() - 400 * DAY) }));
    expect(await userHasActivePremium(id)).toBe(false);
  });

  it('licencia presente pero inactiva/vencida no cuenta (where de la query)', async () => {
    // La query pide licenses activas NO vencidas al modelo; si el
    // mock devuelve vacío (Prisma ya filtró), el guard debe denegar.
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [] })
    );
    expect(await userHasActivePremium(id)).toBe(false);
  });

  it('usuario inexistente → sin acceso', async () => {
    findUniqueMock.mockResolvedValue(null);
    expect(await userHasActivePremium('no-existe')).toBe(false);
  });
});

// ============================================
// 2) Caché: caducidad del negativo + invalidación
// ============================================
describe('caché del guard', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('resultado negativo se cachea (1 sola query) y la invalidación lo limpia', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY) })
    );

    expect(await userHasActivePremium(id)).toBe(false);
    expect(await userHasActivePremium(id)).toBe(false);
    expect(findUniqueMock).toHaveBeenCalledTimes(1); // cacheado

    // El usuario paga → la vía de activación invalida la caché
    invalidateLicenseGuardCache(id);
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [{ id: 'l1' }] })
    );
    expect(await userHasActivePremium(id)).toBe(true); // consulta de nuevo
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });

  it('usuarios distintos no comparten caché', async () => {
    const a = userId();
    const b = userId();
    findUniqueMock.mockResolvedValueOnce(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [{ id: 'l1' }] })
    );
    findUniqueMock.mockResolvedValueOnce(userWith({ createdAt: new Date() }));
    expect(await userHasActivePremium(a)).toBe(true);
    expect(await userHasActivePremium(b)).toBe(false);
  });
});

// ============================================
// 3) requireFreeTierQuota — cuota del plan Free
// ============================================
describe('requireFreeTierQuota', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
    countMock.mockReset();
  });

  it('Free bajo el límite → null (puede crear)', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date() }));
    countMock.mockResolvedValue(FREE_TIER_LIMITS.pigeon - 1);
    expect(await requireFreeTierQuota(id, 'pigeon')).toBeNull();
  });

  it('Free al límite → 402 FREE_LIMIT_REACHED con entity/limit/current', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date() }));
    countMock.mockResolvedValue(FREE_TIER_LIMITS.pigeon);
    const deny = await requireFreeTierQuota(id, 'pigeon');
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
    const body = await deny!.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('pigeon');
    expect(body.limit).toBe(FREE_TIER_LIMITS.pigeon);
    expect(body.current).toBe(FREE_TIER_LIMITS.pigeon);
    expect(body.error).toMatch(/plan Free/i);
  });

  it('Pro (licencia vigente) → null SIEMPRE, incluso al límite (sin contar)', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(), licenses: [{ id: 'l1' }] })
    );
    countMock.mockResolvedValue(999);
    expect(await requireFreeTierQuota(id, 'pigeon')).toBeNull();
    // El conteo no se ejecuta para Pro (corta antes)
    expect(countMock).not.toHaveBeenCalled();
  });

  it('los límites del plan Free son los acordados (8/2/2/2/2/2 + 1 plan sanitario + 2/4/2 Capturas pro + 1 club + 2 se busca + 2 pistas GPS)', () => {
    // V5 Fase C (P2-1): healthProtocol 1 — calendario sanitario «Free
    // básico / Pro completo» (un plan preventivo ACTIVO para Free).
    // V5 Fase D (P3): temporadas 2, jornadas ABIERTAS 4 (cerrar libera
    // el cupo) y entrenamientos 2 — capturas pro «Free básico / Pro
    // completo» con el ciclo completo usable en Free.
    // V5 Fase E (P4-1): club 1 — liga digital «Free básico / Club
    // completo» (fundar su club para organizar la comunidad local).
    // V5 Fase F (P6-5): lostAlert 2 — «se busca» comunitaria «Free
    // básico / Pro completo» (2 alertas ACTIVAS: encontrar o retirar
    // libera el cupo).
    expect(FREE_TIER_LIMITS).toEqual({
      pigeon: 8,
      breeding: 2,
      treatment: 2,
      capture: 2,
      transaction: 2,
      marketListing: 2,
      healthProtocol: 1,
      season: 2,
      round: 4,
      training: 2,
      club: 1,
      lostAlert: 2,
      // V5 Fase H (P7-2): telemetría — Free importa 2 pistas GPS.
      gpsTrack: 2,
    });
  });
});

// ============================================
// 3b) requireProFeature — funciones exclusivas Pro
// ============================================
describe('requireProFeature', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('Free → 402 PRO_FEATURE_REQUIRED', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date() }));
    const deny = await requireProFeature(id, 'estadisticas');
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
    const body = await deny!.json();
    expect(body.code).toBe('PRO_FEATURE_REQUIRED');
    expect(body.error).toMatch(/Estadísticas avanzadas/);
  });

  it('Pro → null', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(), licenses: [{ id: 'l1' }] })
    );
    expect(await requireProFeature(id, 'export')).toBeNull();
    expect(await requireProFeature(id, 'import')).toBeNull();
  });
});

// ============================================
// 4) REGRESIÓN de rutas: Free al límite → 402 antes de la capa de datos
// ============================================
// El Proxy del mock solo permite lo que usan los guards (user +
// counts). Si una ruta con cuota denegada intenta crear datos
// (db.pigeon.create...), el test explota con "ACCESO INESPERADO".
// ============================================
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue('user-free-al-limite'),
}));

import { POST as pigeonsPOST } from '@/app/api/pigeons/route';
import { POST as breedingsPOST } from '@/app/api/breedings/route';
import { POST as syncPushPOST } from '@/app/api/sync/push/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

describe('freemium: Free al límite → 402 FREE_LIMIT_REACHED sin tocar la capa de datos', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
    countMock.mockReset();
    // Usuario Free (sin licencia) con 8 palomas y 2 reproducciones
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY) })
    );
    countMock.mockImplementation(({ where }: { where: { userId?: string; sellerId?: string } }) =>
      Promise.resolve(
        where?.userId === 'user-free-al-limite' || where?.sellerId === 'user-free-al-limite'
          ? 99 // al límite (o más) en todas las entidades
          : 0
      )
    );
    invalidateLicenseGuardCache('user-free-al-limite');
  });

  it('POST /api/pigeons (8/8 palomas) → 402 FREE_LIMIT_REACHED', async () => {
    const res = await pigeonsPOST(
      req('/api/pigeons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Pichón', color: 'Azul', sex: 'MALE', role: 'VUELO' }),
      })
    );
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('FREE_LIMIT_REACHED');
  });

  it('POST /api/breedings (2/2 reproducciones) → 402', async () => {
    const res = await breedingsPOST(
      req('/api/breedings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maleId: 'm-1', femaleId: 'f-1' }),
      })
    );
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('FREE_LIMIT_REACHED');
  });

  it('POST /api/sync/push: create sobre el límite → error POR OP (batch 200, sin 402 global)', async () => {
    const res = await syncPushPOST(
      req('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ops: [
            {
              clientOpId: 'op-quota-1',
              entity: 'pigeons',
              action: 'create',
              data: { name: 'Offline', color: 'Gris', sex: 'MALE', role: 'VUELO' },
            },
          ],
        }),
      })
    );
    // v4.7.0: el batch NO se bloquea entero (no envenena el outbox) —
    // la op de create recibe error de cuota individual
    expect(res.status).toBe(200);
    const data = await res.json();
    const op = data.results.find((r: { clientOpId: string }) => r.clientOpId === 'op-quota-1');
    expect(op.status).toBe('error');
    expect(op.error).toMatch(/plan Free/i);
  });
});
