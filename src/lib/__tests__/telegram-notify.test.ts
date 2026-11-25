// ============================================
// TESTS: telegram-notify (escape Markdown) + reclamo Stars (P1-9/T-1)
// ============================================
// T-1(a): un username con _ * ` [ ya no rompe el parse_mode Markdown
//         (400 silencioso de la API de Telegram).
// T-1(b): la idempotencia de un pago Stars es un reclamo ATÓMICO en
//         qvapay_charges (patrón F5) — no licenses.notes, que un pago
//         posterior sobrescribe (reintento tardío re-extendía +1 año).
// ============================================

import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock del módulo db antes de importar la lib ──
vi.mock('@/lib/db', () => {
  const dbMock = {
    qvaPayCharge: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    license: {
      findFirst: vi.fn(),
    },
    // v4.3.14 (P0-2 salvedad): el reclamo usa INSERT ... ON CONFLICT DO
    // NOTHING vía $executeRaw — mock con conteo de filas de PostgreSQL.
    $executeRaw: vi.fn(),
  };
  return { db: dbMock };
});

// Mock de la invalidación de caché (no relevante aquí)
vi.mock('@/lib/license-guard', () => ({
  invalidateLicenseGuardCache: vi.fn(),
}));

// Mock de qvapay.ts (PRO_LICENSE_DAYS)
vi.mock('@/lib/qvapay', () => ({
  PRO_LICENSE_DAYS: 365,
}));

import { escapeTelegramMarkdown } from '@/lib/telegram-notify';
import {
  claimStarsCharge,
  isStarsChargeProcessed,
  starsChargeClaimKey,
  claimQvaPayCharge,
} from '@/lib/qvapay-license-server';
import { db } from '@/lib/db';

const dbMock = vi.mocked(db, true);

// ── T-1(a): escape de Markdown legacy ──
describe('escapeTelegramMarkdown (T-1a)', () => {
  it('escapa los cuatro caracteres especiales del Markdown legacy', () => {
    expect(escapeTelegramMarkdown('juan_perez')).toBe('juan\\_perez');
    expect(escapeTelegramMarkdown('negrita*y algo')).toBe('negrita\\*y algo');
    expect(escapeTelegramMarkdown('codigo`x`')).toBe('codigo\\`x\\`');
    expect(escapeTelegramMarkdown('a[b')).toBe('a\\[b');
  });

  it('escapa TODAS las ocurrencias, no solo la primera', () => {
    expect(escapeTelegramMarkdown('a_b_c')).toBe('a\\_b\\_c');
    expect(escapeTelegramMarkdown('*_`_')).toBe('\\*\\_\\`\\_');
  });

  it('no altera texto sin caracteres especiales (emojis, acentos, números)', () => {
    const plain = '✅ ¡Pago exitoso! 123 ¡ñÑáéíóú!';
    expect(escapeTelegramMarkdown(plain)).toBe(plain);
  });

  it('username hostil del caso real: guiones y asteriscos juntos', () => {
    // Un username así rompía el mensaje del admin (400 silencioso)
    expect(escapeTelegramMarkdown('__admin__*')).toBe('\\_\\_admin\\_\\_\\*');
  });
});

// ── T-1(b): reclamo atómico de cargos Stars ──
// v4.3.14 (P0-2 salvedad): el reclamo usa INSERT ... ON CONFLICT DO
// NOTHING vía $executeRaw — cuenta de filas en vez de excepción (1 =
// insertado, 0 = ya existía). Los tests simulan el conteo de filas
// real de PostgreSQL; el INSERT normal (que abortaba la tx con P2002)
// ya no existe.
describe('claimStarsCharge / isStarsChargeProcessed (T-1b)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Por defecto: INSERT inserta 1 fila (claim ganado)
    dbMock.$executeRaw.mockResolvedValue(1);
  });

  it('la clave de reclamo Stars usa el prefijo stars: (espacio separado de QvaPay)', () => {
    expect(starsChargeClaimKey('chg_123')).toBe('stars:chg_123');
  });

  it('primer reclamo gana: INSERT inserta 1 fila → true', async () => {
    const claimed = await claimStarsCharge('chg_nuevo', 'user-1');
    expect(claimed).toBe(true);
    expect(dbMock.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('reintento del webhook: ON CONFLICT DO NOTHING inserta 0 filas → false, NO re-extiende', async () => {
    dbMock.$executeRaw.mockResolvedValue(0);
    const claimed = await claimStarsCharge('chg_ya_procesado', 'user-1');
    expect(claimed).toBe(false);
  });

  it('claimQvaPayCharge sigue usando el uuid SIN prefijo (compatibilidad F5)', async () => {
    const claimed = await claimQvaPayCharge('uuid-qvapay-1', 'user-1');
    expect(claimed).toBe(true);
    expect(dbMock.$executeRaw).toHaveBeenCalledTimes(1);
  });

  it('isStarsChargeProcessed: true por rastro histórico en notes (pagos pre-P1-9)', async () => {
    // Un pago procesado ANTES del fix: su llave solo existe en notes
    dbMock.license.findFirst.mockResolvedValue({ id: 'lic-1' } as never);
    const processed = await isStarsChargeProcessed('chg_viejo');
    expect(processed).toBe(true);
    // El reintento tardío de ese cargo no debe re-extender → no llega
    // a consultar la tabla de reclamos
    expect(dbMock.qvaPayCharge.findUnique).not.toHaveBeenCalled();
  });

  it('isStarsChargeProcessed: true por reclamo en la tabla (pagos post-P1-9)', async () => {
    dbMock.license.findFirst.mockResolvedValue(null as never);
    dbMock.qvaPayCharge.findUnique.mockResolvedValue({ id: 'chg-1' } as never);
    const processed = await isStarsChargeProcessed('chg_nuevo');
    expect(processed).toBe(true);
    expect(dbMock.qvaPayCharge.findUnique).toHaveBeenCalledWith({
      where: { transactionUuid: 'stars:chg_nuevo' },
      select: { id: true },
    });
  });

  it('isStarsChargeProcessed: false cuando el cargo jamás se vio', async () => {
    dbMock.license.findFirst.mockResolvedValue(null as never);
    dbMock.qvaPayCharge.findUnique.mockResolvedValue(null as never);
    const processed = await isStarsChargeProcessed('chg_desconocido');
    expect(processed).toBe(false);
  });
});
