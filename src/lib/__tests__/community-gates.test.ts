// ============================================
// TESTS: COMPUERTAS PRO/CUOTA DE LA COMUNIDAD (V5 Fase F, plan §6.6)
// ============================================
// Contrato de las puertas de las rutas nuevas (wiring, no lógica —
// los motores puros tienen su suite propia):
//   · POST /api/auctions: 401 sin sesión → 402 Free (publicar: Pro,
//     el plan) → 400 validación del motor → 201 con la subasta abierta.
//   · POST /api/lost-alerts: 401 → 402 Free (2 activas) → 400 zona
//     corta → 201 activa.
//   · POST /api/ratings: 401 → 409 subasta no SETTLED (venta no
//     verificada) → 403 tercero no participante.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const auctionCreate = vi.hoisted(() => vi.fn());
const lostAlertCount = vi.hoisted(() => vi.fn());
const lostAlertCreate = vi.hoisted(() => vi.fn());
const auctionFindUnique = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    auction: {
      create: (...a: unknown[]) => auctionCreate(...a),
      findUnique: (...a: unknown[]) => auctionFindUnique(...a),
    },
    lostAlert: {
      count: (...a: unknown[]) => lostAlertCount(...a),
      create: (...a: unknown[]) => lostAlertCreate(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { POST as createAuction } from '@/app/api/auctions/route';
import { POST as createLostAlert } from '@/app/api/lost-alerts/route';
import { POST as createRating } from '@/app/api/ratings/route';

function req(url: string, body?: unknown): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, {
    method: 'POST',
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const HOUR = 60 * 60 * 1000;

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  // Pro por defecto (las compuertas de cuota se prueban bajándolo).
  premiumMock.mockResolvedValue(true);
  auctionCreate.mockImplementation(
    (async (args: { data: Record<string, unknown> }) => ({
      id: 'auc-1',
      title: args.data.title,
      startPrice: args.data.startPrice,
      currency: args.data.currency ?? 'USD',
      closesAt: args.data.closesAt,
      status: 'OPEN',
      createdAt: new Date('2026-12-12T00:00:00Z'),
    })) as unknown as typeof auctionCreate
  );
  lostAlertCreate.mockImplementation(
    (async (args: { data: Record<string, unknown> }) => ({
      id: 'alert-1',
      status: 'ACTIVE',
      createdAt: new Date('2026-12-12T00:00:00Z'),
    })) as unknown as typeof lostAlertCreate
  );
});

describe('POST /api/auctions — publicar subasta (plan: «publicar: Pro»)', () => {
  const valid = {
    title: 'Hembra Cría «La Joya»',
    startPrice: 100,
    closesAt: new Date(Date.now() + 2 * HOUR).toISOString(),
  };

  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await createAuction(req('/api/auctions', valid));
    expect(res.status).toBe(401);
  });

  it('usuario Free → 402 PRO_FEATURE_REQUIRED (pujar es de todos; publicar no)', async () => {
    premiumMock.mockResolvedValue(false);
    const res = await createAuction(req('/api/auctions', valid));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('PRO_FEATURE_REQUIRED');
    expect(body.feature).toBe('auction');
  });

  it('cierre a menos de 1 hora → 400 (el motor valida la duración)', async () => {
    const res = await createAuction(
      req('/api/auctions', { ...valid, closesAt: new Date(Date.now() + 30 * 60000).toISOString() })
    );
    expect(res.status).toBe(400);
  });

  it('Pro con datos válidos → 201 y estado OPEN', async () => {
    const res = await createAuction(req('/api/auctions', valid));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe('OPEN');
    expect(body.startPrice).toBe(100);
  });
});

describe('POST /api/lost-alerts — «se busca» (Free: 2 activas)', () => {
  const valid = { zone: 'Reparto Kohly, La Habana', color: 'Griz azul', ringNumber: 'CU-25-1234' };

  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await createLostAlert(req('/api/lost-alerts', valid));
    expect(res.status).toBe(401);
  });

  it('Free con 2 alertas activas → 402 FREE_LIMIT_REACHED (cupo 2)', async () => {
    premiumMock.mockResolvedValue(false);
    lostAlertCount.mockResolvedValue(2);
    const res = await createLostAlert(req('/api/lost-alerts', valid));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('lostAlert');
    expect(body.limit).toBe(2);
  });

  it('Free con cupo y zona de 1 carácter → 400 (zona 2-80)', async () => {
    premiumMock.mockResolvedValue(false);
    lostAlertCount.mockResolvedValue(0);
    const res = await createLostAlert(req('/api/lost-alerts', { ...valid, zone: 'x' }));
    expect(res.status).toBe(400);
  });

  it('sin anillo NI color → 400 (identificable o no sirve a la comunidad)', async () => {
    const res = await createLostAlert(
      req('/api/lost-alerts', { zone: 'Alguacete', ringNumber: '', color: '' })
    );
    expect(res.status).toBe(400);
  });

  it('datos válidos → 201 ACTIVA', async () => {
    const res = await createLostAlert(req('/api/lost-alerts', valid));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.status).toBe('ACTIVE');
  });
});

describe('POST /api/ratings — valoración tras venta verificada (P6-3)', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await createRating(req('/api/ratings', { auctionId: 'a1', score: 5 }));
    expect(res.status).toBe(401);
  });

  it('subasta aún CLOSED (pago NO confirmado) → 409', async () => {
    auctionFindUnique.mockResolvedValue({
      id: 'a1',
      sellerId: 'seller',
      winnerId: 'winner',
      status: 'CLOSED',
      title: 'T',
    });
    const res = await createRating(req('/api/ratings', { auctionId: 'a1', score: 5 }));
    expect(res.status).toBe(409);
  });

  it('tercero que no participó de la subasta → 403 (el papel se deriva)', async () => {
    auctionFindUnique.mockResolvedValue({
      id: 'a1',
      sellerId: 'seller',
      winnerId: 'winner',
      status: 'SETTLED',
      title: 'T',
    });
    // user-1 (quien llama) no es seller ni winner.
    const res = await createRating(req('/api/ratings', { auctionId: 'a1', score: 5 }));
    expect(res.status).toBe(403);
  });
});
