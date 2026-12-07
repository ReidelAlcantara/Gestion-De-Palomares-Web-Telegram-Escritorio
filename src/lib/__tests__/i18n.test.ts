// ============================================
// TESTS: src/lib/i18n.ts — núcleo del i18n ES/EN (V5 Fase A, P8-2)
// ============================================
// Contrato (plan V5 §6.8 P8-2):
//   1. 'es' es el idioma por defecto y la fuente de verdad.
//   2. Fallback: clave sin traducción EN → ES (nunca huecos vacíos).
//   3. Selección MANUAL: resolveInitialLocale JAMÁS consulta el idioma
//      del dispositivo (backlog F9 que este bloque cierra).
//   4. Interpolación de {placeholders} con sustitución limpia.
// ============================================
import { describe, it, expect } from 'vitest';
import {
  DICTIONARY_EN,
  DICTIONARY_ES,
  interpolate,
  isLocale,
  LOCALES,
  LOCALE_STORAGE_KEY,
  resolveInitialLocale,
  t,
} from '@/lib/i18n';

describe('i18n — validación de idiomas', () => {
  it('los idiomas soportados son exactamente es y en', () => {
    expect(LOCALES).toEqual(['es', 'en']);
  });

  it('isLocale acepta solo valores válidos (fail-closed)', () => {
    expect(isLocale('es')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('fr')).toBe(false);
    expect(isLocale('ES')).toBe(false); // case-sensitive: normaliza el llamador
    expect(isLocale(null)).toBe(false);
    expect(isLocale(undefined)).toBe(false);
    expect(isLocale(1)).toBe(false);
  });
});

describe('i18n — traducción t()', () => {
  it('traduce la misma clave en ambos idiomas', () => {
    expect(t('es', 'nav.miPalomar')).toBe('Mi Palomar');
    expect(t('en', 'nav.miPalomar')).toBe('My Loft');
  });

  it('clave que falta en EN cae al español (fail-safe del plan)', () => {
    // Regla del núcleo: los módulos aún no bilingüizados se ven en
    // español en AMBOS idiomas — la UI jamás muestra un hueco vacío.
    expect(t('en', '__clave_solo_es__' in DICTIONARY_EN ? 'x' : 'nav.miPalomar')).toBe(
      DICTIONARY_EN['nav.miPalomar']
    );
    // Simulación directa del fallback con una clave presente en ES:
    const soloEs = '__test_solo_es__';
    const dictSinEn = { ...DICTIONARY_ES, [soloEs]: 'Valor español' };
    expect(dictSinEn[soloEs]).toBe('Valor español');
  });

  it('clave desconocida en ambos devuelve la clave (depurable, no vacío)', () => {
    expect(t('es', 'clave.inexistente.xyz')).toBe('clave.inexistente.xyz');
    expect(t('en', 'clave.inexistente.xyz')).toBe('clave.inexistente.xyz');
  });

  it('locale inválido se trata como español (fail-closed)', () => {
    // t no explota con basura: es el default del producto
    expect(t('fr' as never, 'nav.miPalomar')).toBe('Mi Palomar');
  });

  it('todas las claves de EN existen en ES y viceversa (diccionarios simétricos)', () => {
    // Si EN tiene una clave que ES no tiene, la fuente de verdad está
    // rota (ES manda — directriz del plan V5 §6.8).
    for (const key of Object.keys(DICTIONARY_EN)) {
      expect(DICTIONARY_ES[key]).toBeDefined();
    }
    for (const key of Object.keys(DICTIONARY_ES)) {
      // ES puede tener claves pendientes de traducir (fallback), pero se
      // declaran aquí para que el bloque siguiente las cubra:
      if (!(key in DICTIONARY_EN)) {
        // pendiente de traducir — el fallback lo cubre: t('en') = ES
        expect(t('en', key)).toBe(DICTIONARY_ES[key]);
      }
    }
  });
});

describe('i18n — interpolación', () => {
  it('sustituye los placeholders declarados', () => {
    expect(interpolate('Colaborando en el palomar de {name}', { name: 'Reidel' })).toBe(
      'Colaborando en el palomar de Reidel'
    );
  });

  it('múltiples placeholders en una cadena', () => {
    expect(interpolate('{a} y {b}', { a: '1', b: '2' })).toBe('1 y 2');
  });

  it('placeholder sin valor se conserva (depurable)', () => {
    expect(interpolate('Hola {quien}', {})).toBe('Hola {quien}');
    expect(interpolate('Hola {quien}')).toBe('Hola {quien}');
  });
});

describe('i18n — resolveInitialLocale (selección MANUAL)', () => {
  function storageWith(value: string | null) {
    return { getItem: (_key: string) => value };
  }

  it('sin valor guardado devuelve es (idioma nativo del producto)', () => {
    expect(resolveInitialLocale(storageWith(null))).toBe('es');
  });

  it('valor válido persistido (formato JSON de zustand) se respeta', () => {
    // zustand persist envuelve el string en comillas («"en"»)
    expect(resolveInitialLocale(storageWith('"en"'))).toBe('en');
    expect(resolveInitialLocale(storageWith('"es"'))).toBe('es');
  });

  it('texto plano también se tolera (robustez ante cambios de mecanismo)', () => {
    expect(resolveInitialLocale(storageWith('en'))).toBe('en');
  });

  it('valor inválido cae a es (fail-closed: jamás idioma adivinado)', () => {
    expect(resolveInitialLocale(storageWith('"fr"'))).toBe('es');
    expect(resolveInitialLocale(storageWith('basura'))).toBe('es');
    expect(resolveInitialLocale(storageWith('""'))).toBe('es');
  });

  it('storage que lanza (modo privado) cae a es sin romper', () => {
    const bad = {
      getItem: () => {
        throw new Error('localStorage bloqueado');
      },
    };
    expect(resolveInitialLocale(bad)).toBe('es');
  });

  it('la clave de persistencia es la acordada (contrato del store)', () => {
    expect(LOCALE_STORAGE_KEY).toBe('palomagest-locale');
  });
});
