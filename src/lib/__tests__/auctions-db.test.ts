// ============================================
// TESTS: TICK DE CIERRE DE SUBASTAS (V5 Fase F, P6-2)
// ============================================
// Contrato de closeDueAuctions (la pieza que el cron de 15 min pisa):
//   · solo cierra OPEN vencidas, con candado updateMany (status OPEN) —
//     dos ticks solapados no duplican el cierre;
//   · fija ganador + puja ganadora (motor puro) o deja CLOSED vacía;
//   · la Notification AUCTION_WON se crea UNA vez (dedupe por
//     relatedId `auction:{id}:won`) y estampa notifiedAt;
//   · un fallo por subasta NO aborta el resto (robustez del pipeline).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { closeDueAuctions } from '@/lib/auctions-db';

// Mock del db (vitest hoisted antes de importar el módulo bajo test).
const findManyMock = vi.hoisted(() => vi.fn());
const bidFindManyMock = vi.hoisted(() => vi.fn());
const updateManyMock = vi.hoisted(() => vi.fn());
const auctionFindUniqueMock = vi.hoisted(() => vi.fn());
const notificationFindFirstMock = vi.hoisted(() => vi.fn());
const notificationCreateMock = vi.hoisted(() => vi.fn());
const auctionUpdateMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  db: {
    auction: {
      findMany: (...a: unknown[]) => findManyMock(...a),
      updateMany: (...a: unknown[]) => updateManyMock(...a),
      findUnique: (...a: unknown[]) => auctionFindUniqueMock(...a),
      update: (...a: unknown[]) => auctionUpdateMock(...a),
    },
    bid: {
      findMany: (...a: unknown[]) => bidFindManyMock(...a),
    },
    notification: {
      findFirst: (...a: unknown[]) => notificationFindFirstMock(...a),
      create: (...a: unknown[]) => notificationCreateMock(...a),
    },
  },
}));

// Motor puro SIN mock (misma implementación de producción).
vi.mock('@/lib/auctions', async (importOriginal) => {
  const original = await importOriginal<typeof import('@/lib/auctions')>();
  return original;
});

const now = new Date('2026-12-12T12:00:00Z');

describe('closeDueAuctions — tick de cierre (idempotente)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cierra una vencida CON pujas: ganador fijado + aviso UNA vez (dedupe relatedId)', async () => {
    findManyMock.mockResolvedValue([{ id: 'auc-1' }]);
    bidFindManyMock.mockResolvedValue([
      { id: 'b1', bidderId: 'u1', amount: 105, createdAt: new Date('2026-12-12T10:00:00Z') },
      { id: 'b2', bidderId: 'u2', amount: 150, createdAt: new Date('2026-12-12T11:00:00Z') },
    ]);
    updateManyMock.mockResolvedValue({ count: 1 });
    notificationFindFirstMock.mockResolvedValue(null); // no existía
    auctionFindUniqueMock.mockResolvedValue({ title: 'La Joya', winningBid: { amount: 150 } });
    auctionUpdateMock.mockResolvedValue({});
    notificationCreateMock.mockResolvedValue({});

    const result = await closeDueAuctions(now);

    // Cierre con ganador: la puja mayor (b2, u2) — motor puro.
    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'auc-1', status: 'OPEN' },
        data: expect.objectContaining({
          status: 'CLOSED',
          winnerId: 'u2',
          winningBidId: 'b2',
        }),
      })
    );
    // Aviso AUCTION_WON al ganador con relatedId dedupe `auction:auc-1:won`.
    expect(notificationCreateMock).toHaveBeenCalledTimes(1);
    const payload = notificationCreateMock.mock.calls[0][0].data;
    expect(payload.userId).toBe('u2');
    expect(payload.type).toBe('AUCTION_WON');
    expect(payload.relatedId).toBe('auction:auc-1:won');
    // Sello notifiedAt (segundo guard de idempotencia).
    expect(auctionUpdateMock).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'auc-1' } })
    );
    expect(result).toMatchObject({ scanned: 1, closed: 1, winnersNotified: 1, errors: 0 });
  });

  it('replay del tick (notificación ya existente): NO duplica el aviso', async () => {
    findManyMock.mockResolvedValue([{ id: 'auc-1' }]);
    bidFindManyMock.mockResolvedValue([
      { id: 'b1', bidderId: 'u1', amount: 105, createdAt: new Date() },
    ]);
    updateManyMock.mockResolvedValue({ count: 1 });
    notificationFindFirstMock.mockResolvedValue({ id: 'nueva-existente' }); // YA notificado

    const result = await closeDueAuctions(now);
    expect(notificationCreateMock).not.toHaveBeenCalled();
    expect(auctionUpdateMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ closed: 1, winnersNotified: 0 });
  });

  it('subasta cerrada ANTES por otro tick (updateMany 0): no toca nada', async () => {
    findManyMock.mockResolvedValue([{ id: 'auc-1' }]);
    bidFindManyMock.mockResolvedValue([]);
    updateManyMock.mockResolvedValue({ count: 0 }); // otro tick ganó la carrera

    const result = await closeDueAuctions(now);
    expect(notificationCreateMock).not.toHaveBeenCalled();
    expect(result.closed).toBe(0);
  });

  it('cierre SIN pujas: CLOSED sin ganador (constancia de cierre vacío)', async () => {
    findManyMock.mockResolvedValue([{ id: 'auc-vacia' }]);
    bidFindManyMock.mockResolvedValue([]);
    updateManyMock.mockResolvedValue({ count: 1 });

    const result = await closeDueAuctions(now);
    expect(updateManyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: 'CLOSED', winnerId: null, winningBidId: null }),
      })
    );
    expect(notificationCreateMock).not.toHaveBeenCalled();
    expect(result).toMatchObject({ closed: 1, winnersNotified: 0 });
  });

  it('una subasta rota NO aborta el cierre de las demás (robustez)', async () => {
    findManyMock.mockResolvedValue([{ id: 'auc-rota' }, { id: 'auc-sana' }]);
    bidFindManyMock.mockImplementation((args: { where: { auctionId: string } }) => {
      if (args.where.auctionId === 'auc-rota') {
        return Promise.reject(new Error('datos corruptos'));
      }
      return Promise.resolve([
        { id: 'b1', bidderId: 'u1', amount: 50, createdAt: new Date() },
      ]);
    });
    updateManyMock.mockResolvedValue({ count: 1 });
    notificationFindFirstMock.mockResolvedValue(null);
    auctionFindUniqueMock.mockResolvedValue({ title: 'Sana', winningBid: { amount: 50 } });
    auctionUpdateMock.mockResolvedValue({});
    notificationCreateMock.mockResolvedValue({});

    const result = await closeDueAuctions(now);
    expect(result.errors).toBe(1); // la rota quedó registrada…
    expect(result.closed).toBe(1); // …pero la sana se cerró igual.
  });

  it('sin subastas vencidas: cero trabajo (el tick de 15 min es barato)', async () => {
    findManyMock.mockResolvedValue([]);
    const result = await closeDueAuctions(now);
    expect(result).toEqual({ scanned: 0, closed: 0, winnersNotified: 0, errors: 0 });
  });
});
