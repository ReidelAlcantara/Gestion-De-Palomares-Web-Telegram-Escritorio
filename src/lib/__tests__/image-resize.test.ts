// ============================================
// TESTS: preparación de imágenes antes de subir (Fase 3, ítem 6 — PG-23)
// ============================================
// Contrato de prepareImageForUpload:
//   - Passthrough intacto: GIF animado / HEIC / AVIF (el canvas los
//     rompería), imágenes ya razonables (≤1,2 MB), decodificación fallida,
//     canvas caído o que no aporta — JAMÁS se rompe el flujo de subida.
//   - Re-codificación SOLO cuando hace falta: dimensión > 1920 px de
//     lado mayor → escala proporcional a 1920 + JPEG q0.85 (PNG conserva
//     PNG para no perder la transparencia).
// + contrato de wiring: los 6 puntos de subida llaman al helper ANTES
// del readAsDataURL.
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  prepareImageForUpload,
  IMAGE_PASSTHROUGH_BYTES,
  IMAGE_MAX_DIMENSION,
} from '@/lib/image-resize';

function fakeFile(size: number, type: string, name = 'test.img'): File {
  return new File([new Uint8Array(Math.max(1, size))], name, { type });
}

// ---------- Mocks de canvas e Image (jsdom no decodifica imágenes) ----------
let toBlobSpy: ReturnType<typeof vi.fn> | null = null;
let drawImageCalled = false;

function stubImage(naturalWidth: number, naturalHeight: number, fail = false) {
  class FakeImage {
    onload: (() => void) | null = null;
    onerror: (() => void) | null = null;
    src = '';
    constructor() {
      setTimeout(() => {
        if (fail) this.onerror?.();
        else this.onload?.();
      }, 0);
    }
  }
  const img = FakeImage as unknown as { new (): HTMLImageElement } & { naturalWidth: number };
  // jsdom permite colgar props extra en el prototipo vía Object.defineProperty
  Object.defineProperty(FakeImage.prototype, 'naturalWidth', { get: () => naturalWidth });
  Object.defineProperty(FakeImage.prototype, 'naturalHeight', { get: () => naturalHeight });
  vi.stubGlobal('Image', img);
}

function stubCanvas(result: Blob | null) {
  drawImageCalled = false;
  toBlobSpy = vi.fn((cb: (b: Blob | null) => void) => cb(result));
  const fakeCtx = { drawImage: vi.fn(() => { drawImageCalled = true; }) };
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext: () => fakeCtx,
    toBlob: toBlobSpy,
  };
  const realCreate = document.createElement.bind(document);
  vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
    if (tag === 'canvas') return fakeCanvas as unknown as HTMLCanvasElement;
    return realCreate(tag);
  });
}

beforeEach(() => {
  vi.stubGlobal('Image', class { onload = null; onerror = null; src = ''; });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  toBlobSpy = null;
});

describe('prepareImageForUpload — passthrough (nunca romper el flujo)', () => {
  it('GIF animado: passthrough directo sin tocar el canvas', async () => {
    stubImage(4000, 3000);
    stubCanvas(new Blob([new Uint8Array(10)]));
    const gif = fakeFile(3 * 1024 * 1024, 'image/gif');
    const r = await prepareImageForUpload(gif);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(gif);
    expect(toBlobSpy).not.toHaveBeenCalled();
  });

  it('HEIC y AVIF: passthrough (el canvas los dejaría rotos)', async () => {
    for (const t of ['image/heic', 'image/avif']) {
      const f = fakeFile(3 * 1024 * 1024, t);
      const r = await prepareImageForUpload(f);
      expect(r.resized).toBe(false);
      expect(r.blob).toBe(f);
    }
  });

  it('imagen ya razonable (≤1,2 MB): ni se miran las dimensiones', async () => {
    stubImage(4000, 3000); // aunque fuera enorme, no llega a mirarse
    stubCanvas(new Blob([new Uint8Array(10)]));
    const small = fakeFile(Math.floor(IMAGE_PASSTHROUGH_BYTES), 'image/jpeg');
    const r = await prepareImageForUpload(small);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(small);
    expect(drawImageCalled).toBe(false);
  });

  it('peso > 1,2 MB pero dimensiones ≤ 1920: no se re-codifica', async () => {
    stubImage(1200, 900);
    stubCanvas(new Blob([new Uint8Array(10)]));
    const heavy = fakeFile(2 * 1024 * 1024, 'image/jpeg');
    const r = await prepareImageForUpload(heavy);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(heavy);
    expect(drawImageCalled).toBe(false);
  });

  it('decodificación fallida (img.onerror): original intacto', async () => {
    stubImage(0, 0, true);
    const f = fakeFile(2 * 1024 * 1024, 'image/jpeg');
    const r = await prepareImageForUpload(f);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(f);
  });

  it('canvas caído (toBlob → null): original intacto', async () => {
    stubImage(4000, 3000);
    stubCanvas(null);
    const f = fakeFile(2 * 1024 * 1024, 'image/jpeg');
    const r = await prepareImageForUpload(f);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(f);
  });

  it('canvas que empeora (blob resultante ≥ original): original intacto', async () => {
    stubImage(4000, 3000);
    stubCanvas(new Blob([new Uint8Array(3 * 1024 * 1024)])); // pesa más que el archivo
    const f = fakeFile(2 * 1024 * 1024, 'image/jpeg');
    const r = await prepareImageForUpload(f);
    expect(r.resized).toBe(false);
    expect(r.blob).toBe(f);
  });
});

describe('prepareImageForUpload — re-codificación cuando hace falta', () => {
  it('JPEG 4000×3000 de 2 MB → escala proporcional a 1920 + JPEG q0.85', async () => {
    stubImage(4000, 3000);
    const resized = new Blob([new Uint8Array(300_000)], { type: 'image/jpeg' });
    stubCanvas(resized);
    const f = fakeFile(2 * 1024 * 1024, 'image/jpeg');
    const r = await prepareImageForUpload(f);
    expect(r.resized).toBe(true);
    expect(r.blob).toBe(resized);
    // Lado mayor a 1920, proporción 4:3 conservada
    expect(r.width).toBe(IMAGE_MAX_DIMENSION);
    expect(r.height).toBe(1440);
    expect(toBlobSpy).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });

  it('PNG: conserva PNG (transparencia) aunque escale', async () => {
    stubImage(3000, 3000);
    const resized = new Blob([new Uint8Array(200_000)], { type: 'image/png' });
    stubCanvas(resized);
    const f = fakeFile(2 * 1024 * 1024, 'image/png');
    const r = await prepareImageForUpload(f);
    expect(r.resized).toBe(true);
    expect(r.width).toBe(IMAGE_MAX_DIMENSION);
    expect(r.height).toBe(IMAGE_MAX_DIMENSION);
    expect(toBlobSpy).toHaveBeenCalledWith(expect.any(Function), 'image/png', 0.85);
  });
});

describe('wiring: los 6 puntos de subida procesan ANTES de leer el data URL', () => {
  const CALLERS = [
    'src/components/pigeon/AddPigeonForm.tsx',
    'src/components/pigeon/PigeonGallery.tsx',
    'src/components/pigeon/PigeonProfileScreen.tsx',
    'src/components/screens/modules/CompraVentaScreen.tsx',
    'src/components/screens/modules/ConfiguracionScreen.tsx',
    'src/components/screens/auth/LoftSetupScreen.tsx',
  ];

  it.each(CALLERS)('%s llama al helper y sube el blob preparado', (path) => {
    const src = readFileSync(path, 'utf-8');
    const prep = src.indexOf('prepareImageForUpload(file)');
    const read = src.indexOf('readAsDataURL(prepared.blob)');
    expect(prep).toBeGreaterThanOrEqual(0);
    expect(read).toBeGreaterThan(prep);
    // Ningún readAsDataURL crudo quedó
    expect(src).not.toContain('readAsDataURL(file)');
  });
});
