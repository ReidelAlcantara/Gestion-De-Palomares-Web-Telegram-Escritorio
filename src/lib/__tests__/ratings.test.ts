// ============================================
// TESTS: REPUTACIÓN + PERFIL PÚBLICO (V5 Fase F, P6-1/P6-3)
// ============================================
// Contrato puro de valoraciones y perfil:
//   · validateRatingInput: score entero 1-5, comentario ≤ 280;
//   · ratingRoleFor: el papel del CALIFICADO se deriva del
//     participante (ganador → califica al SELLER; vendedor → BUYER);
//     quien no participa → null;
//   · sanitizeLoftSlug: diacríticos fuera, guiones, techo 40;
//   · validateLoftProfileInput: nombre 3-60, bio ≤ 280, destacados
//     sin duplicados y máx 6.
// ============================================
import { describe, it, expect } from 'vitest';
import { validateRatingInput, ratingRoleFor, RATING_COMMENT_MAX } from '@/lib/ratings';
import { sanitizeLoftSlug, validateLoftProfileInput, LOFT_SLUG_MAX } from '@/lib/loft-profile';

describe('Validación de valoraciones (P6-3)', () => {
  it('score entero 1-5 válido; fuera de rango rechazado', () => {
    for (const score of [1, 3, 5]) {
      expect(validateRatingInput({ auctionId: 'a1', score }).ok).toBe(true);
    }
    for (const score of [0, 6, 2.5, NaN]) {
      expect(validateRatingInput({ auctionId: 'a1', score }).ok).toBe(false);
    }
  });

  it('comentario se recorta y el techo de 280 se respeta', () => {
    const v = validateRatingInput({
      auctionId: 'a1',
      score: 5,
      comment: `  corto  `,
    });
    expect(v.ok && v.comment).toBe('corto');
    const tooLong = validateRatingInput({
      auctionId: 'a1',
      score: 5,
      comment: 'x'.repeat(RATING_COMMENT_MAX + 1),
    });
    expect(tooLong.ok).toBe(false);
  });

  it('sin subasta no hay valoración (venta verificada obligatoria)', () => {
    expect(validateRatingInput({ auctionId: '', score: 5 }).ok).toBe(false);
  });
});

describe('ratingRoleFor (el papel se deriva, NUNCA del input)', () => {
  const sellerId = 'vendedor';
  const winnerId = 'ganador';

  it('el ganador califica al vendedor (SELLER)', () => {
    expect(ratingRoleFor({ raterId: winnerId, sellerId, winnerId })).toBe('SELLER');
  });

  it('el vendedor califica al ganador (BUYER)', () => {
    expect(ratingRoleFor({ raterId: sellerId, sellerId, winnerId })).toBe('BUYER');
  });

  it('quien no participa (o subasta sin ganador): null — la ruta rechaza', () => {
    expect(
      ratingRoleFor({ raterId: 'tercero', sellerId, winnerId })
    ).toBeNull();
    expect(
      ratingRoleFor({ raterId: sellerId, sellerId, winnerId: null })
    ).toBeNull();
  });
});

describe('Saneo del slug público del palomar (P6-1)', () => {
  it('diacríticos fuera, minúsculas, palabras por guiones', () => {
    expect(sanitizeLoftSlug('Palomar El Cielo')).toBe('palomar-el-cielo');
    expect(sanitizeLoftSlug('  La Habana,  Cuba ')).toBe('la-habana-cuba');
    // Ñ y acentos → base ASCII (misma política del slug de clubs)
    expect(sanitizeLoftSlug('Palomar Niño Añejo')).toBe('palomar-nino-anejo');
  });

  it('techo de 40 caracteres y símbolos raros colapsan a guiones', () => {
    expect(sanitizeLoftSlug('x'.repeat(100))).toHaveLength(LOFT_SLUG_MAX);
    expect(sanitizeLoftSlug('!!!$$$')).toBe('');
  });
});

describe('Validación del perfil público (P6-1)', () => {
  it('nombre público 3-60 obligatorio', () => {
    expect(validateLoftProfileInput({ displayName: 'El Cielo' }).ok).toBe(true);
    expect(validateLoftProfileInput({ displayName: 'ab' }).ok).toBe(false);
    expect(validateLoftProfileInput({ displayName: 'x'.repeat(61) }).ok).toBe(false);
    expect(validateLoftProfileInput({ displayName: '' }).ok).toBe(false);
  });

  it('bio con techo de 280', () => {
    expect(validateLoftProfileInput({ displayName: 'El Cielo', bio: 'x'.repeat(281) }).ok).toBe(false);
    expect(validateLoftProfileInput({ displayName: 'El Cielo', bio: 'x'.repeat(280) }).ok).toBe(true);
  });

  it('destacados: lista de ids sin duplicados y máx 6', () => {
    expect(
      validateLoftProfileInput({ displayName: 'El Cielo', featuredPigeonIds: ['a', 'b'] }).ok
    ).toBe(true);
    expect(
      validateLoftProfileInput({ displayName: 'El Cielo', featuredPigeonIds: ['a', 'a'] }).ok
    ).toBe(false);
    expect(
      validateLoftProfileInput({ displayName: 'El Cielo', featuredPigeonIds: Array.from({ length: 7 }, (_, i) => `p${i}`) }).ok
    ).toBe(false);
    expect(
      validateLoftProfileInput({ displayName: 'El Cielo', featuredPigeonIds: 'no-lista' }).ok
    ).toBe(false);
  });
});
