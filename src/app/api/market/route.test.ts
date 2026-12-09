// ============================================
// TESTS: GET /api/market — paginación con defaultLimit
// (auditoría 2026-11-14, sprint 2)
// ============================================
// El mercado común es el único feed global entre usuarios: sin techo
// de filas, el GET fija un defaultLimit de 60 y la UI encadena páginas
// con "Cargar más". Response = array plano (length === limit ⇒ más).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
const ratingFindManyMock = vi.hoisted(() => vi.fn());
const auctionGroupByMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    marketListing: { findMany: (...a: unknown[]) => findManyMock(...a) },
    // V5 Fase F (P6-3): el GET incluye la reputación del vendedor en
    // LOTE (getReputationBatch) — se mockean sus dos consultas para el
    // contrato de paginación (la reputación tiene suite propia).
    rating: { findMany: (...a: unknown[]) => ratingFindManyMock(...a) },
    auction: { groupBy: (...a: unknown[]) => auctionGroupByMock(...a) },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET } from '@/app/api/market/route';

const listing = (id: string) => ({
  id,
  sellerId: 'user-1',
  type: 'PIGEON',
  title: `Publicación ${id}`,
  description: null,
  price: 10.5,
  currency: 'USD',
  status: 'ACTIVE',
  pigeonId: null,
  imageUrl: null,
  contactInfo: null,
  views: 3,
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  seller: { id: 'user-1', username: 'u', loftName: 'L', loftPhoto: null, location: null, telegramId: '1' },
  pigeon: null,
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([listing('a')]);
  // V5 Fase F (P6-3): reputación vacía por defecto (contrato de paginación).
  ratingFindManyMock.mockResolvedValue([]);
  auctionGroupByMock.mockResolvedValue([]);
});

describe('GET /api/market — paginación (sprint 2)', () => {
  it('sin parámetros aplica el límite por defecto de 60', async () => {
    const res = await GET(req('/api/market'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(60);
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0].price).toBe(10.5);
    expect(body[0].isOwner).toBe(true);
  });

  it('limit y offset explícitos pasan a findMany', async () => {
    await GET(req('/api/market?limit=120&offset=60'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(120);
    expect(call.skip).toBe(60);
  });

  it('limit se recorta al máximo permitido (200)', async () => {
    await GET(req('/api/market?limit=5000'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(200);
  });

  it('parámetros inválidos → 400 sin tocar la BD', async () => {
    for (const bad of ['limit=abc', 'limit=0', 'offset=-2', 'offset=zzz']) {
      const res = await GET(req(`/api/market?${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/market?limit=60'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});
