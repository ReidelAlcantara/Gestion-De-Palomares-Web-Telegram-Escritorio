// ============================================
// TESTS: optimizador de URLs de imagen Cloudinary
// (auditoría 2026-11-14, sprint 2)
// ============================================
import { describe, it, expect } from 'vitest';
import { optimizedImageUrl, safeImageSrc, cloudinaryPublicIdFromUrl } from '@/lib/image-url';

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

// ============================================
// safeImageSrc (B4, ítem 8 — allowlist de esquema para <img src>)
// ============================================
describe('safeImageSrc', () => {
  it('permite los esquemas legítimos de imagen', () => {
    expect(safeImageSrc('blob:https://palomagest.test/uuid')).toBe('blob:https://palomagest.test/uuid');
    expect(safeImageSrc('data:image/png;base64,iVBOR...')).toBe('data:image/png;base64,iVBOR...');
    expect(safeImageSrc('https://res.cloudinary.com/palomagest/image/upload/v1/a.jpg'))
      .toBe('https://res.cloudinary.com/palomagest/image/upload/v1/a.jpg');
    expect(safeImageSrc('/static/logo.svg')).toBe('/static/logo.svg');
  });

  it('rechaza esquemas que no son de imagen (la clase completa del hallazgo)', () => {
    expect(safeImageSrc('javascript:alert(1)')).toBeUndefined();
    expect(safeImageSrc('data:text/html,<script>…</script>')).toBeUndefined();
    expect(safeImageSrc('http://inseguro.cu/foto.jpg')).toBeUndefined(); // contenido mixto
    expect(safeImageSrc('vbscript:algo')).toBeUndefined();
    expect(safeImageSrc('file:///etc/passwd')).toBeUndefined();
  });

  it('null/undefined/vacío → undefined (el caller pinta su placeholder)', () => {
    expect(safeImageSrc(null)).toBeUndefined();
    expect(safeImageSrc(undefined)).toBeUndefined();
    expect(safeImageSrc('')).toBeUndefined();
  });
});

// ============================================
// cloudinaryPublicIdFromUrl (B4 — extracción lineal del public_id,
// sustituye a la regex polinómica del /api/upload DELETE)
// ============================================
describe('cloudinaryPublicIdFromUrl', () => {
  it('extrae el public_id con versión y carpetas (formato del SDK)', () => {
    expect(cloudinaryPublicIdFromUrl(
      'https://res.cloudinary.com/palomagest/image/upload/v1750000000/palomagest/user-1/paloma.jpg'
    )).toBe('palomagest/user-1/paloma');
  });

  it('extrae sin versión y con puntos internos en el public_id', () => {
    expect(cloudinaryPublicIdFromUrl(
      'https://res.cloudinary.com/palomagest/image/upload/palomagest/u1/pal.oma.2.jpg'
    )).toBe('palomagest/u1/pal.oma.2');
  });

  it('conserva el comportamiento de la regex que sustituye: último punto + solo letras', () => {
    // extensión con números → inválida (la regex vieja también la rechazaba)
    expect(cloudinaryPublicIdFromUrl('.../upload/v1/a.png2')).toBeNull();
    // sin extensión → inválida
    expect(cloudinaryPublicIdFromUrl('https://res.cloudinary.com/p/image/upload/v1/a')).toBeNull();
    // extensión vacía tras el punto → inválida
    expect(cloudinaryPublicIdFromUrl('https://res.cloudinary.com/p/image/upload/v1/a.')).toBeNull();
  });

  it('rechaza lo que no es URL de Cloudinary', () => {
    expect(cloudinaryPublicIdFromUrl('https://otro.cdn.com/image/upload/v1/a.jpg')).toBeNull();
    expect(cloudinaryPublicIdFromUrl('blob:https://x/uuid')).toBeNull();
    expect(cloudinaryPublicIdFromUrl('res.cloudinary.com')).toBeNull(); // sin upload segment
    expect(cloudinaryPublicIdFromUrl('')).toBeNull();
  });

  it('techo de longitud: URLs gigantes (vector del ReDoS) → null inmediato', () => {
    const gigante = 'https://res.cloudinary.com/p/image/upload/v1/' + 'a'.repeat(5000) + '.jpg';
    expect(cloudinaryPublicIdFromUrl(gigante)).toBeNull();
  });
});
