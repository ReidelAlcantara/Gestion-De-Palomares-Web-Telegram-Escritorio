// ============================================
// TESTS: SUBASTAS — MOTOR PURO (V5 Fase F, P6-2, plan V5 §6.6)
// ============================================
// Contrato del motor compartido cliente-servidor:
//   · incremento mínimo: 5% del inicial con piso 1;
//   · puja válida: abierta, no vencida, no propia, monto ≥ referencia
//     + incremento (400 explicativo con code);
//   · anti-sniping: puja en los últimos 2 min extiende SOLO hacia
//     arriba (jamás adelanta el cierre) — ventana exacta de 2 min;
//   · ganador: mayor monto; empate → la puja más antigua;
//   · creación: título/precio/duración dentro de 1 h–30 días;
//   · reputación: promedio por papel y constancia de impagos.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  SNIPE_WINDOW_MS,
  minIncrementFor,
  validateNewBid,
  snipeExtendsClosesAt,
  extendedClosesAt,
  validateAuctionCreation,
  winningBidOf,
  effectiveAuctionStatus,
  summarizeReputation,
} from '@/lib/auctions';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

const seller = 'seller-1';
const bidder = 'bidder-1';

function auction(overrides: Record<string, unknown> = {}) {
  return {
    sellerId: seller,
    startPrice: 100,
    closesAt: new Date(Date.now() + 2 * HOUR),
    status: 'OPEN',
    ...overrides,
  };
}

describe('Incremento mínimo de puja (5% del inicial, piso 1)', () => {
  it('subasta de 100 exige incremento de 5', () => {
    expect(minIncrementFor(100)).toBe(5);
  });

  it('subasta pequeña queda en el piso de 1 (5% < 1)', () => {
    expect(minIncrementFor(10)).toBe(1);
    expect(minIncrementFor(1)).toBe(1);
  });

  it('el 5% exacto se redondea hacia ARRIBA (ceil — nunca acepta un incremento corto)', () => {
    // 7 → 0.35 → techo de 1; 43 → 2.15 → techo de 3
    expect(minIncrementFor(7)).toBe(1);
    expect(minIncrementFor(43)).toBe(3);
  });
});

describe('Validación de pujas (contrato de /api/auctions/[id]/bids)', () => {
  it('primera puja válida: inicial + incremento', () => {
    const v = validateNewBid({
      auction: auction(),
      bidderId: bidder,
      amount: 105,
      highestBid: null,
      now: new Date(),
    });
    expect(v.ok).toBe(true);
    if (v.ok) expect(v.minAmount).toBe(105);
  });

  it('primera puja corta rechazada con code explícito (la UI puede explicar)', () => {
    const v = validateNewBid({
      auction: auction(),
      bidderId: bidder,
      amount: 104.99,
      highestBid: null,
      now: new Date(),
    });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.code).toBe('AMOUNT_TOO_LOW');
      expect(v.message).toContain('105.00');
    }
  });

  it('con pujas: la referencia es la puja más alta, no el inicial', () => {
    const v = validateNewBid({
      auction: auction(),
      bidderId: bidder,
      amount: 110,
      highestBid: { amount: 110, bidderId: 'other' },
      now: new Date(),
    });
    expect(v.ok).toBe(false); // 110 < 110+5 → mínimo 115
    const v2 = validateNewBid({
      auction: auction(),
      bidderId: bidder,
      amount: 115,
      highestBid: { amount: 110, bidderId: 'other' },
      now: new Date(),
    });
    expect(v2.ok).toBe(true);
  });

  it('el vendedor no puja en su propia subasta (SELF_BID)', () => {
    const v = validateNewBid({
      auction: auction(),
      bidderId: seller,
      amount: 200,
      highestBid: null,
      now: new Date(),
    });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.code).toBe('SELF_BID');
  });

  it('subasta cerrada o vencida no admite pujas', () => {
    const v1 = validateNewBid({
      auction: auction({ status: 'CLOSED' }),
      bidderId: bidder,
      amount: 200,
      highestBid: null,
      now: new Date(),
    });
    expect(v1.ok).toBe(false);

    // Vencida en el tiempo pero aún OPEN en BD (el tick aún no cerró):
    // el motor la rechaza igual — la ventana es el cierre, no el estado.
    const v2 = validateNewBid({
      auction: auction({ closesAt: new Date(Date.now() - 1) }),
      bidderId: bidder,
      amount: 200,
      highestBid: null,
      now: new Date(),
    });
    expect(v2.ok).toBe(false);
    if (!v2.ok) expect(v2.code).toBe('AUCTION_CLOSED');
  });

  it('monto fuera de rango rechazado (0, negativo, NaN, techo)', () => {
    for (const amount of [0, -5, NaN, 100_000]) {
      const v = validateNewBid({
        auction: auction(),
        bidderId: bidder,
        amount,
        highestBid: null,
        now: new Date(),
      });
      expect(v.ok).toBe(false);
    }
  });
});

describe('Anti-sniping (P6-2: 2 minutos)', () => {
  it('puja con > 2 min restantes NO extiende', () => {
    expect(
      snipeExtendsClosesAt({ closesAt: new Date(Date.now() + 10 * MIN) }, new Date())
    ).toBe(false);
  });

  it('puja con ≤ 2 min restantes extiende exactamente ahora + 2 min', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const closes = new Date('2026-12-12T12:01:30Z'); // quedan 90 s
    expect(snipeExtendsClosesAt({ closesAt: closes }, now)).toBe(true);
    const extended = extendedClosesAt({ closesAt: closes }, now);
    expect(extended.getTime()).toBe(now.getTime() + SNIPE_WINDOW_MS);
  });

  it('la extensión JAMÁS adelanta el cierre (no-decremento)', () => {
    // Quedan 90 s, el cierre vigente ya está a 12:01:30; la extensión
    // daría 12:02:00 — se toma la mayor.
    const now = new Date('2026-12-12T12:00:00Z');
    const closes = new Date('2026-12-12T12:05:00Z'); // quedan 5 min → no extiende
    const extended = extendedClosesAt({ closesAt: closes }, now);
    expect(extended.getTime()).toBe(closes.getTime());
  });
});

describe('Creación de subasta (título, precio, duración)', () => {
  const base = { title: 'Hembra Cría «La Joya»', startPrice: 100 };

  it('cierre entre 1 h y 30 días: válida', () => {
    expect(
      validateAuctionCreation({
        ...base,
        closesAt: new Date(Date.now() + HOUR),
        now: new Date(),
      }).ok
    ).toBe(true);
    expect(
      validateAuctionCreation({
        ...base,
        closesAt: new Date(Date.now() + 30 * 24 * HOUR),
        now: new Date(),
      }).ok
    ).toBe(true);
  });

  it('cierre antes de 1 h o después de 30 días: rechazado', () => {
    expect(
      validateAuctionCreation({
        ...base,
        closesAt: new Date(Date.now() + 59 * MIN),
        now: new Date(),
      }).ok
    ).toBe(false);
    expect(
      validateAuctionCreation({
        ...base,
        closesAt: new Date(Date.now() + 31 * 24 * HOUR),
        now: new Date(),
      }).ok
    ).toBe(false);
  });

  it('título fuera de 3-80 y precio fuera de 0.01-99999.99: rechazados', () => {
    const now = new Date();
    const closesAt = new Date(Date.now() + HOUR);
    expect(validateAuctionCreation({ title: 'ab', startPrice: 100, closesAt, now }).ok).toBe(false);
    expect(validateAuctionCreation({ title: 'x'.repeat(81), startPrice: 100, closesAt, now }).ok).toBe(false);
    expect(validateAuctionCreation({ title: 'ok', startPrice: 0.001, closesAt, now }).ok).toBe(false);
    expect(validateAuctionCreation({ title: 'ok', startPrice: 100_000, closesAt, now }).ok).toBe(false);
  });
});

describe('Ganador determinista del cierre', () => {
  const bid = (id: string, bidderId: string, amount: number, createdOffset: number) => ({
    id,
    bidderId,
    amount,
    createdAt: new Date(Date.now() + createdOffset),
  });

  it('sin pujas no hay ganador (cierre vacío, constancia)', () => {
    expect(winningBidOf([])).toBeNull();
  });

  it('gana el monto mayor', () => {
    const winner = winningBidOf([
      bid('a', 'u1', 105, 1),
      bid('b', 'u2', 150, 2),
      bid('c', 'u3', 120, 3),
    ]);
    expect(winner?.id).toBe('b');
  });

  it('empate de monto: gana la puja MÁS ANTIGUA (determinista y auditable)', () => {
    const winner = winningBidOf([
      bid('later', 'u1', 150, 2),
      bid('earlier', 'u2', 150, 1),
    ]);
    expect(winner?.id).toBe('earlier');
  });
});

describe('Estado efectivo (lectura sin tocar BD)', () => {
  it('OPEN vencida se ve CLOSED (el cron no es requisito para la verdad)', () => {
    expect(
      effectiveAuctionStatus(
        { status: 'OPEN', closesAt: new Date(Date.now() - 1) },
        new Date()
      )
    ).toBe('CLOSED');
    expect(
      effectiveAuctionStatus(
        { status: 'OPEN', closesAt: new Date(Date.now() + HOUR) },
        new Date()
      )
    ).toBe('OPEN');
    // Estados finales inalterables
    expect(
      effectiveAuctionStatus(
        { status: 'SETTLED', closesAt: new Date(Date.now() - 1) },
        new Date()
      )
    ).toBe('SETTLED');
  });
});

describe('Resumen de reputación (P6-3)', () => {
  it('promedio por papel (vendedor/comprador) redondeado a centavos', () => {
    const summary = summarizeReputation(
      [
        { role: 'SELLER', score: 5 },
        { role: 'SELLER', score: 4 },
        { role: 'BUYER', score: 3 },
      ],
      1
    );
    expect(summary.seller).toEqual({ avg: 4.5, count: 2 });
    expect(summary.buyer).toEqual({ avg: 3, count: 1 });
    expect(summary.unpaidAuctions).toBe(1);
  });

  it('sin valoraciones: avg 0 y count 0 (jamás NaN — «sin reseñas»)', () => {
    const summary = summarizeReputation([], 0);
    expect(summary.seller.avg).toBe(0);
    expect(summary.seller.count).toBe(0);
    expect(summary.buyer.count).toBe(0);
  });
});
