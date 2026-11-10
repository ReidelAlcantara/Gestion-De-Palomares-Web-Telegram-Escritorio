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
describe('claimStarsCharge / isStarsChargeProcessed (T-1b)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('la clave de reclamo Stars usa el prefijo stars: (espacio separado de QvaPay)', () => {
    expect(starsChargeClaimKey('chg_123')).toBe('stars:chg_123');
  });

  it('primer reclamo gana: INSERT ok → true', async () => {
    dbMock.qvaPayCharge.create.mockResolvedValue({} as never);
    const claimed = await claimStarsCharge('chg_nuevo', 'user-1');
    expect(claimed).toBe(true);
    expect(dbMock.qvaPayCharge.create).toHaveBeenCalledWith({
      data: { transactionUuid: 'stars:chg_nuevo', userId: 'user-1' },
    });
  });

  it('reintento del webhook: unique violation → false, NO re-extiende', async () => {
    const error = new Error(
      'Invalid `db.qvaPayCharge.create()` invocation: Unique constraint failed on the fields: (`transactionUuid`)'
    );
    dbMock.qvaPayCharge.create.mockRejectedValue(error);
    const claimed = await claimStarsCharge('chg_ya_procesado', 'user-1');
    expect(claimed).toBe(false);
  });

  it('código de error P2002 de Prisma también cuenta como unique violation', async () => {
    const error = new Error('P2002: Unique constraint failed');
    dbMock.qvaPayCharge.create.mockRejectedValue(error);
    const claimed = await claimStarsCharge('chg_x', 'user-1');
    expect(claimed).toBe(false);
  });

  it('otros errores de BD se propagan (no se tragan como "ya reclamado")', async () => {
    dbMock.qvaPayCharge.create.mockRejectedValue(new Error('ECONNREFUSED'));
    await expect(claimStarsCharge('chg_x', 'user-1')).rejects.toThrow('ECONNREFUSED');
  });

  it('claimQvaPayCharge sigue usando el uuid SIN prefijo (compatibilidad F5)', async () => {
    dbMock.qvaPayCharge.create.mockResolvedValue({} as never);
    const claimed = await claimQvaPayCharge('uuid-qvapay-1', 'user-1');
    expect(claimed).toBe(true);
    expect(dbMock.qvaPayCharge.create).toHaveBeenCalledWith({
      data: { transactionUuid: 'uuid-qvapay-1', userId: 'user-1' },
    });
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
