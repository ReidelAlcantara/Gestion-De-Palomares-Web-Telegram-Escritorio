// ============================================
// TESTS - pigeon-export.ts (buildPigeonShareText)
// Cubre:
// - Composición del mensaje: nombre, anilla, genealogía, contadores
// - Pluralización de descendientes/cruces/tratamientos/capturas
// - Recorte de observaciones largas a 180 caracteres
// - Omisión de secciones opcionales (anilla, padres, observaciones)
// - Estado de baja para ejemplares inactivos
// ============================================
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  buildPigeonShareText,
  generatePigeonPdf,
  publicPigeonUrl,
  publicLoftUrl,
  type PigeonExportData,
  type ProfileExportLists,
} from '@/lib/pigeon-export';

const basePigeon: PigeonExportData = {
  id: 'pigeon-123',
  name: 'Aurora',
  ringNumber: 'CU-2026-0345',
  color: 'Azul grava',
  breed: 'Marchenero',
  sex: 'FEMALE',
  birthDate: '2024-03-10T00:00:00Z',
  role: 'REPRODUCTOR',
  photo: null,
  status: 'ACTIVE',
  bajaType: null,
  bajaDate: null,
  bajaReason: null,
  observations: null,
  motherId: 'm-1',
  fatherId: 'f-1',
  motherName: 'Luna',
  fatherName: 'Titan',
  children: [{ id: 'c-1', name: 'Cielo', color: 'Negro', role: 'CHICK', sex: 'FEMALE', birthDate: null }],
  sons: [],
  age: { value: 1, unit: 'años', label: '1 año' },
  createdAt: '2024-03-11T00:00:00Z',
};

const emptyLists: ProfileExportLists = {
  breedings: [],
  treatments: [],
  captures: [],
};

describe('buildPigeonShareText', () => {
  it('incluye nombre en negrita, anilla, raza/color/sexo y rol', () => {
    const text = buildPigeonShareText(basePigeon, emptyLists);
    expect(text).toContain('*Aurora*');
    expect(text).toContain('Anilla: CU-2026-0345');
    expect(text).toContain('Marchenero · Azul grava · ♀ Hembra · Reproductora');
  });

  it('incluye nacimiento con edad y padres cuando existen', () => {
    const text = buildPigeonShareText(basePigeon, emptyLists);
    expect(text).toContain('Nacimiento:');
    expect(text).toContain('(1 año)');
    expect(text).toContain('Padre: Titan · Madre: Luna');
  });

  it('pluraliza los contadores y los separa con punto medio', () => {
    const lists: ProfileExportLists = {
      breedings: [
        { id: 'b1', state: 'COMPLETADO', createdAt: '2025-01-01', chickCount: 2 },
        { id: 'b2', state: 'COMPLETADO', createdAt: '2025-02-01', chickCount: 1 },
      ],
      treatments: [{ id: 't1', disease: 'Catarro', medication: 'Doxi', dosage: '1 ml', duration: 5, startDate: '2025-01-02' }],
      captures: [
        { id: 'c1', captureDate: '2025-01-03', capturedName: 'Reina', capturedColor: 'Rojo', ringNumber: null },
        { id: 'c2', captureDate: '2025-01-04', capturedName: 'Estrella', capturedColor: 'Blanco', ringNumber: 'X-1' },
      ],
    };
    const text = buildPigeonShareText(basePigeon, lists);
    // 1 descendiente (singular), 2 cruces, 1 tratamiento, 2 capturas
    expect(text).toContain('1 descendiente ·');
    expect(text).toContain('2 cruces ·');
    expect(text).toContain('1 tratamiento ·');
    expect(text).toContain('2 capturas');
  });

  it('usa plural cuando hay más de un descendiente', () => {
    const pigeon: PigeonExportData = {
      ...basePigeon,
      children: [
        { id: 'c-1', name: 'Cielo', color: 'Negro', role: 'CHICK', sex: 'FEMALE', birthDate: null },
        { id: 'c-2', name: 'Sol', color: 'Negro', role: 'CHICK', sex: 'MALE', birthDate: null },
      ],
    };
    const text = buildPigeonShareText(pigeon, emptyLists);
    expect(text).toContain('2 descendientes ·');
    expect(text).not.toContain('2 descendiente ·');
  });

  it('recorta observaciones largas a 180 caracteres con elipsis', () => {
    const longObs = 'A'.repeat(300);
    const text = buildPigeonShareText({ ...basePigeon, observations: longObs }, emptyLists);
    const obsLine = text.split('\n').find((l) => l.startsWith('📝 '))!;
    expect(obsLine.length).toBeLessThanOrEqual(182); // emoji + espacio + 180
    expect(obsLine.endsWith('…')).toBe(true);
  });

  it('omite anilla, línea de padres y observaciones cuando no hay datos', () => {
    const minimal: PigeonExportData = {
      ...basePigeon,
      ringNumber: null,
      motherId: null,
      fatherId: null,
      motherName: null,
      fatherName: null,
      mother: undefined,
      father: undefined,
      observations: null,
    };
    const text = buildPigeonShareText(minimal, emptyLists);
    expect(text).not.toContain('Anilla:');
    expect(text).not.toContain('Padre:');
    expect(text).not.toContain('📝');
  });

  it('muestra el estado de baja para ejemplares inactivos', () => {
    const inactive: PigeonExportData = {
      ...basePigeon,
      status: 'INACTIVE',
      bajaType: 'SALE',
    };
    const text = buildPigeonShareText(inactive, emptyLists);
    expect(text).toContain('Estado: Venta');
  });

  it('cierra con la firma de la app', () => {
    const text = buildPigeonShareText(basePigeon, emptyLists);
    expect(text).toContain('Generado con PalomaGest · gestiondepalomares.cu');
  });

  // v4.4.0: enlace público en el mensaje
  it('incluye el enlace público cuando se pasa publicUrl', () => {
    const text = buildPigeonShareText(basePigeon, emptyLists, {
      publicUrl: 'https://gestiondepalomares.cu/p/abc123',
    });
    expect(text).toContain('Ver la ficha siempre actualizada');
    expect(text).toContain('https://gestiondepalomares.cu/p/abc123');
  });

  it('sin publicUrl no aparece la sección de enlace (privado por defecto)', () => {
    const text = buildPigeonShareText(basePigeon, emptyLists);
    expect(text).not.toContain('Ver la ficha');
    expect(text).not.toContain('/p/');
  });
});

describe('generatePigeonPdf', () => {
  it('genera un blob PDF válido con nombre de archivo sanitizado', async () => {
    const lists: ProfileExportLists = {
      breedings: [
        { id: 'b1', state: 'COMPLETADO', createdAt: '2025-01-01T00:00:00Z', chickCount: 3, male: { name: 'Zafiro' }, female: { name: 'Aurora' } },
      ],
      treatments: [
        { id: 't1', disease: 'Catarro', medication: 'Doxiciclina', dosage: '1 ml', duration: 5, startDate: '2025-01-02T00:00:00Z' },
      ],
      captures: [
        { id: 'c1', captureDate: '2025-01-03T00:00:00Z', capturedName: 'Estrella', capturedColor: 'Blanco', ringNumber: 'CU-2026-0100' },
      ],
    };
    const { blob, bytes, fileName } = await generatePigeonPdf(basePigeon, lists);
    expect(blob.type).toBe('application/pdf');
    expect(fileName).toBe('Ficha_CU-2026-0345.pdf');
    expect(bytes.length).toBeGreaterThan(2000); // documento real, no vacío
    // firma de cabecera de todo PDF
    expect(String.fromCharCode(...bytes.slice(0, 5))).toBe('%PDF-');
  }, 30_000);

  it('funciona sin foto, sin padres y con listas vacías (mínimo viable)', async () => {
    const minimal: PigeonExportData = {
      ...basePigeon,
      photo: null,
      ringNumber: null,
      motherId: null,
      fatherId: null,
      motherName: null,
      fatherName: null,
      children: [],
      age: null,
      birthDate: null,
    };
    const { blob, fileName } = await generatePigeonPdf(minimal, emptyLists);
    expect(blob.size).toBeGreaterThan(1000);
    // sin anilla ni nombre ASCII: cae al nombre sanitizado
    expect(fileName).toMatch(/^Ficha_/);
  }, 30_000);
});


// ============================================
// TESTS: URLs públicas compartibles (v4.32.1 — fix APK)
// Regresión del pipeline de la Fase F: en la APK el WebView corre sobre
// el origin INTERNO de Capacitor (https://localhost, sin puerto) — el
// enlace compartido debe apuntar al dominio web donde vive la página
// pública, jamás al origin interno (quien lo recibe no puede abrirlo).
// ============================================
describe('publicPigeonUrl / publicLoftUrl (base pública de enlaces)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('en web: el origen propio de la página (ficha /p/ y perfil /loft/)', () => {
    // jsdom corre sobre un origen real (no el interno de Capacitor):
    // el enlace usa ESE origen — mismo comportamiento web de siempre.
    const origin = window.location.origin;
    expect(publicPigeonUrl('tok-1')).toBe(`${origin}/p/tok-1`);
    expect(publicLoftUrl('mi-palomar')).toBe(`${origin}/loft/mi-palomar`);
  });

  it('APK: origin interno de Capacitor (https://localhost) JAMÁS gana — cae al dominio web', () => {
    vi.stubGlobal('window', { location: { origin: 'https://localhost' } });
    const pigeonUrl = publicPigeonUrl('tok-1');
    const loftUrl = publicLoftUrl('mi-palomar');
    // Apuntan a la ruta pública correcta…
    expect(pigeonUrl.endsWith('/p/tok-1')).toBe(true);
    expect(loftUrl.endsWith('/loft/mi-palomar')).toBe(true);
    // …pero NO al origin interno del WebView (el destinatario no lo abre).
    expect(pigeonUrl.startsWith('https://localhost')).toBe(false);
    expect(loftUrl.startsWith('https://localhost')).toBe(false);
  });

  it('sin window (SSR): dominio por defecto de la plataforma', () => {
    vi.stubGlobal('window', undefined);
    expect(publicPigeonUrl('tok-1')).toBe('https://gestiondepalomares.cu/p/tok-1');
    expect(publicLoftUrl('mi-palomar')).toBe('https://gestiondepalomares.cu/loft/mi-palomar');
  });
});
