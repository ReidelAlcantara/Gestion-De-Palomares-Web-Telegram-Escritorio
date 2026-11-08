// ============================================
// TESTS DE LA LIB QVAPAY-LINK-SERVER (F5)
// ============================================
// Verifica las piezas puras de la vinculación por código:
//   1. generateLinkCode: 6 chars del alfabeto sin ambiguos
//      (sin I, O, 0, 1) y con entropía real (sin colisiones
//      en una ráfaga de 500).
//   2. normalizeLinkCode: acepta minúsculas/espacios/guiones,
//      rechaza formas inválidas (longitud, caracteres fuera
//      del alfabeto, tipos que no son string).
// ============================================
import { describe, it, expect } from 'vitest';
import {
  generateLinkCode,
  normalizeLinkCode,
  isLinkCodeLive,
  LINK_CODE_LENGTH,
  LINK_CODE_TTL_MS,
} from '@/lib/qvapay-link-server';

const ALPHABET = /^[A-HJ-NP-Z2-9]+$/; // sin I ni O, sin 0 ni 1

describe('generateLinkCode', () => {
  it('genera códigos de 6 caracteres del alfabeto sin ambiguos', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateLinkCode();
      expect(code).toHaveLength(LINK_CODE_LENGTH);
      expect(code).toMatch(ALPHABET);
      // Nunca contiene los ambiguos
      expect(code).not.toMatch(/[IO01]/);
    }
  });

  it('no repite códigos en una ráfaga de 500 (31^6 de espacio)', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 500; i++) seen.add(generateLinkCode());
    expect(seen.size).toBe(500);
  });
});

describe('normalizeLinkCode', () => {
  it('acepta un código ya normalizado', () => {
    expect(normalizeLinkCode('AB3D7K')).toBe('AB3D7K');
  });

  it('normaliza minúsculas, espacios y guiones', () => {
    expect(normalizeLinkCode(' ab3d 7k ')).toBe('AB3D7K');
    expect(normalizeLinkCode('ab-3d7k')).toBe('AB3D7K');
    expect(normalizeLinkCode('aB3D7K')).toBe('AB3D7K');
  });

  it('rechaza longitudes incorrectas', () => {
    expect(normalizeLinkCode('ABC12')).toBeNull();
    expect(normalizeLinkCode('ABC1234')).toBeNull();
    expect(normalizeLinkCode('')).toBeNull();
  });

  it('rechaza caracteres ambiguos y otros símbolos', () => {
    expect(normalizeLinkCode('AB3D7I')).toBeNull(); // I ambiguo
    expect(normalizeLinkCode('AB3D7O')).toBeNull(); // O ambigua
    expect(normalizeLinkCode('AB3D70')).toBeNull(); // 0 ambiguo
    expect(normalizeLinkCode('AB3D71')).toBeNull(); // 1 ambiguo
    expect(normalizeLinkCode('AB3D7!')).toBeNull();
    expect(normalizeLinkCode('AB3D7É')).toBeNull();
  });

  it('rechaza tipos que no son string', () => {
    expect(normalizeLinkCode(undefined)).toBeNull();
    expect(normalizeLinkCode(null)).toBeNull();
    expect(normalizeLinkCode(123456)).toBeNull();
    expect(normalizeLinkCode({ code: 'AB3D7K' })).toBeNull();
  });
});

describe('isLinkCodeLive / constantes', () => {
  it('un expiresAt futuro está vivo; uno pasado no', () => {
    expect(isLinkCodeLive(new Date(Date.now() + 1000))).toBe(true);
    expect(isLinkCodeLive(new Date(Date.now() - 1000))).toBe(false);
  });

  it('TTL del código: 10 minutos exactos', () => {
    expect(LINK_CODE_TTL_MS).toBe(10 * 60 * 1000);
  });
});
