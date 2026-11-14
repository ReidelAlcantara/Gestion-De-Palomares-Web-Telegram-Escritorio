// ============================================
// TESTS: optimizador de URLs de imagen Cloudinary
// (auditoría 2026-11-14, sprint 2)
// ============================================
import { describe, it, expect } from 'vitest';
import { optimizedImageUrl } from '@/lib/image-url';

const CLOUD = 'https://res.cloudinary.com/palomagest/image/upload';
// Formato que produce el upload del SDK (folder palomagest/<userId>)
const RAW = `${CLOUD}/v1750000000/palomagest/user-1/paloma.jpg`;

describe('optimizedImageUrl', () => {
  it('devuelve intactos null / undefined / cadena vacía', () => {
    expect(optimizedImageUrl(null, 600)).toBeNull();
    expect(optimizedImageUrl(undefined, 600)).toBeUndefined();
    expect(optimizedImageUrl('', 600)).toBe('');
  });

  it('devuelve intactas las URLs que no son delivery de Cloudinary', () => {
    expect(optimizedImageUrl('blob:https://palomagest.test/abc', 600))
      .toBe('blob:https://palomagest.test/abc');
    expect(optimizedImageUrl('https://ejemplo.cu/foto.jpg', 600))
      .toBe('https://ejemplo.cu/foto.jpg');
    // Parecido pero NO es res.cloudinary.com: no se toca
    expect(optimizedImageUrl('https://otro.cdn.com/image/upload/v1/a.jpg', 600))
      .toBe('https://otro.cdn.com/image/upload/v1/a.jpg');
  });

  it('inyecta f_auto,q_auto,w_N antes de la versión', () => {
    expect(optimizedImageUrl(RAW, 600))
      .toBe(`${CLOUD}/f_auto,q_auto,w_600/v1750000000/palomagest/user-1/paloma.jpg`);
    expect(optimizedImageUrl(RAW, 200))
      .toBe(`${CLOUD}/f_auto,q_auto,w_200/v1750000000/palomagest/user-1/paloma.jpg`);
  });

  it('prefija transformaciones existentes sin romperlas', () => {
    const crop = `${CLOUD}/c_thumb,w_150/v1750000000/a.jpg`;
    expect(optimizedImageUrl(crop, 600))
      .toBe(`${CLOUD}/f_auto,q_auto,w_600,c_thumb,w_150/v1750000000/a.jpg`);
  });

  it('no toca las URLs firmadas (la firma cubre las transformaciones)', () => {
    const signed = `${CLOUD}/s--AbCdEf0--/v1750000000/a.jpg`;
    expect(optimizedImageUrl(signed, 600)).toBe(signed);
  });

  it('devuelve sin tocar rutas no reconocidas (carpeta sin versión)', () => {
    const weird = `${CLOUD}/palomagest/user-1/a.jpg`;
    expect(optimizedImageUrl(weird, 600)).toBe(weird);
  });
});
