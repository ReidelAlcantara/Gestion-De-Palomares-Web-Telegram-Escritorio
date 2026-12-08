// ============================================
// TESTS: /api/health/stock — Botiquín (V5 Fase C, P2-3)
// ============================================
// Contrato:
//   GET  → 401 sin sesión; 200 con lots + summary (estados de caducidad).
//   POST → 401 sin sesión → 402 Free (función Pro) → 400 validaciones →
//          201 con presentation saneada.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const stockFindMany = vi.hoisted(() => vi.fn());
const stockCreate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    medicationStock: {
      findMany: (...a: unknown[]) => stockFindMany(...a),
      create: (...a: unknown[]) => stockCreate(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { GET, POST } from '@/app/api/health/stock/route';

function req(body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/health/stock', {
    method: body === undefined ? 'GET' : 'POST',
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true);
  stockCreate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    id: 'lot-1',
    ...args.data,
    expiryDate: args.data.expiryDate ?? null,
    createdAt: new Date('2026-12-09T00:00:00Z'),
    updatedAt: new Date('2026-12-09T00:00:00Z'),
  })) as unknown as typeof stockCreate);
});

describe('GET /api/health/stock', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req());
    expect(res.status).toBe(401);
  });

  it('clasifica vencidos / por vencer / vigentes y resume alertas', async () => {
    const now = Date.now();
    stockFindMany.mockResolvedValue([
      {
        id: 'lot-expired',
        medication: 'Metronidazol (Flagyl)',
        presentation: 'FRASCO',
        quantity: 3,
        initialQuantity: 3,
        expiryDate: new Date(now - 5 * 86_400_000), // venció hace 5 días
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'lot-expiring',
        medication: 'Toltrazuril',
        presentation: 'SOBRE',
        quantity: 1,
        initialQuantity: 4, // 3 consumidos por tratamientos
        expiryDate: new Date(now + 10 * 86_400_000), // vence en 10 días
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 'lot-ok',
        medication: 'Electrolitos',
        presentation: 'SOBRE',
        quantity: 6,
        initialQuantity: 6,
        expiryDate: null,
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]);
    const res = await GET(req());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.lots).toHaveLength(3);
    expect(body.lots.find((l: { id: string }) => l.id === 'lot-expired').expiryStatus).toBe('expired');
    expect(body.lots.find((l: { id: string }) => l.id === 'lot-expiring').expiryStatus).toBe('expiring');
    expect(body.lots.find((l: { id: string }) => l.id === 'lot-ok').expiryStatus).toBe('ok');
    // Resumen: 1 vencido, 1 por vencer, 1 bajo (qty 1 <= 2), 0 agotado
    expect(body.summary).toMatchObject({ lots: 3, expired: 1, expiring: 1, lowStock: 1, outOfStock: 0 });
  });
});

describe('POST /api/health/stock', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req({ medication: 'Metronidazol (Flagyl)', quantity: 2 }));
    expect(res.status).toBe(401);
  });

  it('Free → 402 PRO_FEATURE_REQUIRED (botiquín es función Pro)', async () => {
    premiumMock.mockResolvedValue(false);
    const res = await POST(req({ medication: 'Metronidazol (Flagyl)', quantity: 2 }));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('PRO_FEATURE_REQUIRED');
    expect(body.feature).toBe('stock');
  });

  it('sin medicamento → 400 en español', async () => {
    const res = await POST(req({ medication: '', presentation: 'FRASCO' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('medicamento');
  });

  it('presentación fuera de la lista cerrada → 400', async () => {
    const res = await POST(req({ medication: 'Toltrazuril', presentation: 'BIDON' }));
    expect(res.status).toBe(400);
    expect((await res.json()).error).toContain('FRASCO');
  });

  it('cantidad negativa o absurda → 400', async () => {
    expect((await POST(req({ medication: 'Toltrazuril', quantity: -2 }))).status).toBe(400);
    expect((await POST(req({ medication: 'Toltrazuril', quantity: 999999 }))).status).toBe(400);
  });

  it('Pro: 201 con presentation y cantidades saneadas', async () => {
    const res = await POST(
      req({ medication: 'Toltrazuril', presentation: 'SOBRE', quantity: 4, expiryDate: '2027-06-01' }),
    );
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.presentation).toBe('SOBRE');
    expect(body.quantity).toBe(4);
    expect(body.initialQuantity).toBe(4);
    expect(body.expiryDate).not.toBeNull();
    // El create persistió con el usuario de la sesión
    const created = stockCreate.mock.calls[0][0];
    expect(created.data.userId).toBe('user-1');
  });
});
