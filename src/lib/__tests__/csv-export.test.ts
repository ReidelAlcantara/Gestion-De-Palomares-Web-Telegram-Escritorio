// ============================================
// TESTS: src/lib/csv-export.ts — CSV para el Excel del nicho (P7-3)
// ============================================
// Contrato:
//   1. BOM UTF-8 + cabecera con separador «;» (Excel es-ES).
//   2. Escapes RFC 4180: campo con separador/comillas/salto se envuelve
//      y las comillas internas se doblan.
//   3. Números con coma decimal (convención es-ES), null/vacío limpio.
//   4. CRLF de registro (Excel espera \r\n).
// ============================================
import { describe, it, expect } from 'vitest';
import { toCsv, PIGEON_CSV_HEADERS, CAPTURE_CSV_HEADERS } from '@/lib/csv-export';

describe('csv-export — toCsv', () => {
  it('empieza con BOM UTF-8 y la cabecera en «;»', () => {
    const csv = toCsv(['A', 'B'], []);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1, csv.indexOf('\r'))).toBe('A;B');
  });

  it('filas con valores null/undefined → celdas vacías (nunca "null")', () => {
    const csv = toCsv(['A', 'B'], [{ A: 'x', B: null }, { A: 'y', B: undefined }]);
    const rows = csv.slice(1).trim().split('\r\n');
    expect(rows[1]).toBe('x;');
    expect(rows[2]).toBe('y;');
    expect(csv).not.toContain('null');
    expect(csv).not.toContain('undefined');
  });

  it('números con coma decimal (convención es-ES)', () => {
    const csv = toCsv(['A'], [{ A: 12.34 }]);
    expect(csv).toContain('12,34');
    expect(csv).not.toContain('12.34');
  });

  it('campo con separador interno se envuelve en comillas', () => {
    const csv = toCsv(['A'], [{ A: 'un;dos' }]);
    expect(csv).toContain('"un;dos"');
  });

  it('comillas internas se doblan (RFC 4180)', () => {
    const csv = toCsv(['A'], [{ A: 'dijo "hola"' }]);
    expect(csv).toContain('"dijo ""hola"""');
  });

  it('saltos de línea internos envuelven el campo (multilínea de Excel)', () => {
    const csv = toCsv(['A'], [{ A: 'línea 1\nlínea 2' }]);
    expect(csv).toContain('"línea 1\nlínea 2"');
  });

  it('registros separados por CRLF y cierre con CRLF', () => {
    const csv = toCsv(['A'], [{ A: '1' }, { A: '2' }]);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(csv.slice(1).trim().split('\r\n')).toEqual(['A', '1', '2']);
  });

  it('las cabeceras exportadas cubren chip/RFID y velocidad (P7)', () => {
    expect(PIGEON_CSV_HEADERS).toContain('Chip/RFID');
    expect(CAPTURE_CSV_HEADERS).toContain('Velocidad (m/min)');
    expect(PIGEON_CSV_HEADERS.length).toBeGreaterThanOrEqual(13);
    expect(CAPTURE_CSV_HEADERS.length).toBeGreaterThanOrEqual(11);
  });
});
