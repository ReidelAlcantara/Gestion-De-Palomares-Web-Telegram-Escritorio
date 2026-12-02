// ============================================
// TEST - F9 post-lanzamiento: funciones puras de los scripts de
// métricas/contabilidad (scripts/qvapay-postlaunch.mjs) y de soporte de
// la Conversación (scripts/qvapay-conversation.mjs)
// ============================================
// El plan maestro (§7-F9) exige: métricas, soporte de la Conversación y
// contabilidad de cada cobro (transaction_uuid, fecha, importe). Los
// scripts son operativos (corren en CI contra la BD real); su lógica
// PURA se testea aquí:
//   1. Los precios espejo del script NO divergen de pricing.ts (la
//      fuente única — si el dueño cambia el precio y solo se toca una,
//      el export contable mentiría).
//   2. La ventana mensual, el escapado CSV y la reconstrucción de
//      cobros históricos (importe NULL → precio de entonces, marcado).
//   3. La validación del texto de respuesta de la Conversación y el
//      lector tolerante del thread.
// ============================================
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import {
  PRECIOS,
  HISTORICO,
  USD_EQUIV,
  monthWindow,
  previousMonth,
  csvEscape,
  toCsvLine,
  buildAccountingRows,
  buildAccountingCsv,
  summarizeCharges,
  formatAccountingSummary,
  formatMetricsReport,
} from '../../../scripts/qvapay-postlaunch.mjs';
import {
  MAX_MESSAGE_CHARS,
  validateReply,
  normalizeMessage,
  formatThread,
} from '../../../scripts/qvapay-conversation.mjs';

const ROOT = resolve(__dirname, '../../..');

describe('F9: los precios espejo del script coinciden con pricing.ts (fuente única)', () => {
  it('PRECIOS del script == valores exportados de src/lib/pricing.ts', () => {
    // Se lee el fuente (no se importa) para atrapar el drift aunque TS
    // compilara ambas copias por separado
    const src = readFileSync(join(ROOT, 'src/lib/pricing.ts'), 'utf8');
    const exported = (name: string): number => {
      const m = new RegExp(`export const ${name} = ([\\d.]+);`).exec(src);
      expect(m, `pricing.ts debe exportar ${name}`).toBeTruthy();
      return Number(m![1]);
    };
    expect(PRECIOS.QUSD).toBe(exported('PRO_PRICE_QUSD'));
    expect(PRECIOS.STARS).toBe(exported('PRO_PRICE_STARS'));
    expect(PRECIOS.CUP).toBe(exported('PRO_PRICE_CUP'));
  });

  it('equivalencias USD informativas: qUSD 1:1, 50⭐≈0.995, 500 CUP≈2', () => {
    expect(USD_EQUIV.QUSD(1)).toBe(1);
    expect(USD_EQUIV.STARS(50)).toBeCloseTo(0.995, 3);
    expect(USD_EQUIV.CUP(500)).toBe(2);
  });

  it('HISTORICO del script == LEGACY_* de pricing.ts (la era 4-qUSD para reconstruir cobros viejos)', () => {
    const src = readFileSync(join(ROOT, 'src/lib/pricing.ts'), 'utf8');
    const exported = (name: string): number => {
      const m = new RegExp(`export const ${name} = ([\\d.]+);`).exec(src);
      expect(m, `pricing.ts debe exportar ${name}`).toBeTruthy();
      return Number(m![1]);
    };
    expect(HISTORICO.QUSD).toBe(exported('LEGACY_PRO_PRICE_QUSD'));
    expect(HISTORICO.STARS).toBe(exported('LEGACY_PRO_PRICE_STARS'));
    expect(HISTORICO.CUP).toBe(exported('LEGACY_PRO_PRICE_CUP'));
  });
});

describe('F9: ventana mensual de la contabilidad', () => {
  it('YYYY-MM → [inicio, fin) UTC con virada de año', () => {
    const w = monthWindow('2026-11');
    expect(w.start.toISOString()).toBe('2026-11-01T00:00:00.000Z');
    expect(w.end.toISOString()).toBe('2026-12-01T00:00:00.000Z');
    const w2 = monthWindow('2026-12');
    expect(w2.end.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });

  it('mes inválido → error claro (formato y rango)', () => {
    expect(() => monthWindow('2026/11')).toThrow(/Mes inválido/);
    expect(() => monthWindow('2026-13')).toThrow(/Mes inválido/);
    expect(() => monthWindow('')).toThrow(/Mes inválido/);
  });

  it('previousMonth: el día 1 cierra el mes anterior (virada de año)', () => {
    expect(previousMonth(new Date('2027-01-05T12:00:00Z'))).toBe('2026-12');
    expect(previousMonth(new Date('2026-12-02T00:00:00Z'))).toBe('2026-11');
  });
});

describe('F9: CSV contable (RFC 4180 + reconstrucción de históricos)', () => {
  it('escapado: coma, comillas dobles, salto de línea y vacío', () => {
    expect(csvEscape('Colombo, Ruiz')).toBe('"Colombo, Ruiz"');
    expect(csvEscape('dijo "hola"')).toBe('"dijo ""hola"""');
    expect(csvEscape('línea1\nlínea2')).toBe('"línea1\nlínea2"');
    expect(csvEscape(null)).toBe('');
    expect(csvEscape(undefined)).toBe('');
    expect(toCsvLine(['a', 'b,c', 'd'])).toBe('a,"b,c",d');
  });

  it('cobro QVAPAY con importe registrado (v4.23.0+) queda tal cual', () => {
    const rows = buildAccountingRows(
      [
        {
          fecha: '2026-12-02T15:00:00.000Z',
          id_cobro: 'abc-123',
          usuario: 'Reidel',
          identidad: '@reidel',
          importe: 4,
          moneda: 'QUSD',
          licencia_vence: '2027-12-02T15:00:00.000Z',
        },
      ],
      []
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      canal: 'QVAPAY',
      importe: 4,
      moneda: 'QUSD',
      usd: 4,
      detalle: '',
    });
  });

  it('cobro HISTÓRICO (importe NULL) se reconstruye con el precio de entonces y queda marcado', () => {
    const rows = buildAccountingRows(
      [
        {
          fecha: '2026-11-10T10:00:00.000Z',
          id_cobro: 'uuid-viejo',
          usuario: 'Ana',
          identidad: '@ana',
          importe: null,
          moneda: null,
          licencia_vence: null,
        },
        {
          fecha: '2026-11-20T10:00:00.000Z',
          id_cobro: 'stars:X99',
          usuario: 'Bo',
          identidad: 'tg:42',
          importe: null,
          moneda: null,
          licencia_vence: null,
        },
      ],
      []
    );
    // QVaPay histórico → 4 qUSD; Stars histórico → 200⭐ — ambos marcados
    expect(rows[0]).toMatchObject({ canal: 'QVAPAY', importe: 4, moneda: 'QUSD' });
    expect(rows[0].detalle).toMatch(/histórico/);
    expect(rows[1]).toMatchObject({ canal: 'STARS', importe: 200, moneda: 'STARS' });
    expect(rows[1].detalle).toMatch(/histórico/);
    expect(rows[1].usd).toBeCloseTo(3.98, 2);
  });

  it('cobro MANUAL con priceCup registrado usa el importe pactado', () => {
    const rows = buildAccountingRows(
      [],
      [
        {
          fecha: '2026-11-15T09:00:00.000Z',
          id_cobro: 'lic-1',
          usuario: 'Carla',
          identidad: '@carla',
          priceCup: 1000,
          licencia_vence: '2027-11-15T09:00:00.000Z',
        },
      ]
    );
    expect(rows[0]).toMatchObject({ canal: 'MANUAL', importe: 1000, moneda: 'CUP', usd: 4, detalle: '' });
  });

  it('el CSV sale ordenado por fecha con cabecera y filas escapadas', () => {
    const rows = buildAccountingRows(
      [
        {
          fecha: '2026-11-20T10:00:00.000Z',
          id_cobro: 'stars:X99',
          usuario: 'Bo, Jr.',
          identidad: 'tg:42',
          importe: 200,
          moneda: 'STARS',
          licencia_vence: null,
        },
        {
          fecha: '2026-11-10T10:00:00.000Z',
          id_cobro: 'abc-1',
          usuario: 'Ana',
          identidad: '@ana',
          importe: 4,
          moneda: 'QUSD',
          licencia_vence: null,
        },
      ],
      []
    );
    const csv = buildAccountingCsv(rows);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('fecha,canal,id_cobro,usuario,identidad,importe,moneda,usd_equivalente_aprox,licencia_vence,detalle');
    // ordenado por fecha: Ana (10) antes que Bo (20)
    expect(lines[1]).toContain('abc-1');
    expect(lines[2]).toContain('stars:X99');
    // usuario con coma → escapado
    expect(lines[2]).toContain('"Bo, Jr."');
  });

  it('resumen por canal agrupa conteos e históricos para conciliar', () => {
    const rows = [
      { canal: 'QVAPAY', importe: 4, moneda: 'QUSD', usd: 4, detalle: '' },
      { canal: 'QVAPAY', importe: 4, moneda: 'QUSD', usd: 4, detalle: 'histórico: x' },
      { canal: 'STARS', importe: 200, moneda: 'STARS', usd: 3.98, detalle: '' },
    ];
    const s = summarizeCharges(rows);
    expect(s).toHaveLength(2);
    expect(s.find((x) => x.canal === 'QVAPAY')).toMatchObject({ cobros: 2, importe: 8, historicos: 1 });
    expect(s.find((x) => x.canal === 'STARS')).toMatchObject({ cobros: 1, importe: 200 });
  });

  it('resumen textual del mes menciona canal, importes y CSV', () => {
    const s = formatAccountingSummary('2026-11', summarizeCharges([
      { canal: 'QVAPAY', importe: 4, moneda: 'QUSD', usd: 4, detalle: '' },
    ]), 1234);
    expect(s).toContain('Contabilidad PalomaGest — 2026-11');
    expect(s).toContain('QVAPAY: 1 cobro · 4 QUSD');
    expect(s).toContain('CSV: 1234 B');
  });
});

describe('F9: informe semanal de métricas', () => {
  const fixture = {
    generado: '2026-12-02T20:00:00.000Z',
    usuarios: { total: 42, nuevos7d: 5, nuevos30d: 12, qvapay: 30, telegram: 10, email: 2 },
    sesiones: [
      { plataforma: 'qvapay', activas: 18, dau: 7, wau: 15 },
      { plataforma: 'web', activas: 4, dau: 2, wau: 3 },
    ],
    licencias: { activas: 9, porVencer30d: 1, qvapay: 6, stars: 2, manual: 1, gift: 0, usuariosPro: 9 },
    cobros: { qvapay7d: 2, qvapayTotal: 6, qvapayQusd: 24, stars7d: 1, starsTotal: 2, starsImporte: 400, manuales30d: 1 },
    solicitudesPendientes: 1,
    salud: { dbOk: true, dbLatenciaMs: 120, appOk: true, appLatenciaMs: 300, appError: null },
  };

  it('muestra comunidad, conversión Free→Pro, cobros por canal y salud', () => {
    const r = formatMetricsReport(fixture);
    expect(r).toContain('Usuarios: 42 (+5 en 7d, +12 en 30d)');
    expect(r).toContain('QvaPay 30 · Telegram 10 · email 2');
    expect(r).toContain('qvapay: 18 activas · 7 hoy · 15 en 7d');
    expect(r).toContain('conversión 21.4%');
    expect(r).toContain('QvaPay: 2 en 7d (total 6) · 24 qUSD');
    expect(r).toContain('/api/health: OK · 300 ms');
  });

  it('sin usuarios la conversión no divide por cero', () => {
    const r = formatMetricsReport({ ...fixture, usuarios: { ...fixture.usuarios, total: 0 } });
    expect(r).toContain('conversión —');
  });
});

describe('F9: soporte de la Conversación (validación y lector tolerante)', () => {
  it('validateReply: vacío y sobre el límite de 1.000 chars', () => {
    expect(validateReply('').ok).toBe(false);
    expect(validateReply('   ').ok).toBe(false);
    expect(validateReply('a'.repeat(MAX_MESSAGE_CHARS + 1)).ok).toBe(false);
    expect(validateReply('a'.repeat(MAX_MESSAGE_CHARS)).ok).toBe(true);
    expect(validateReply('Gracias por la revisión — corregido.').ok).toBe(true);
  });

  it('normalizeMessage tolera variantes de campo y rechaza lo que no es mensaje', () => {
    expect(normalizeMessage({ author: 'QvaPay', message: 'Hola', created_at: '2026-12-01T10:00:00Z', read: false }))
      .toMatchObject({ autor: 'QvaPay', texto: 'Hola', leido: false });
    expect(normalizeMessage({ sender: 'Soporte', body: 'OK', at: '2026-12-01' }))
      .toMatchObject({ autor: 'Soporte', texto: 'OK' });
    expect(normalizeMessage({ otra: 'cosa' })).toBeNull();
    expect(normalizeMessage(null)).toBeNull();
    expect(normalizeMessage('texto')).toBeNull();
  });

  it('formatThread muestra autor + fecha + texto', () => {
    const out = formatThread([
      { autor: 'QvaPay', texto: 'Hola', fecha: '2026-12-01T10:00:00Z', leido: false },
      { autor: 'Yo', texto: 'Respuesta', fecha: null, leido: null },
    ]);
    expect(out).toContain('[QvaPay · 2026-12-01 10:00]');
    expect(out).toContain('Hola');
    expect(out).toContain('[Yo]\nRespuesta');
  });
});

describe('F9: contrato de casing de los alias SQL del informe (bug v4.23.0 corregido)', () => {
  // Hallazgo de la primera corrida real (dispatch del 2026-12-02): PostgreSQL
  // DOBLA A MINÚSCULAS todo alias no entrecomillado — "AS usuariosPro" llegaba
  // como "usuariospro" y el informe mostraba undefined/NaN. Los alias
  // todo-minúsculas (activas, qvapay, dau…) por eso sí funcionaban. Este
  // contrato ata el casing del SQL del script: todo alias con mayúscula DEBE
  // ir entrecomillado, y los que el formateo lee por nombre deben existir.
  it('ningún alias con mayúscula queda sin comillas (PG lo doblaría a minúsculas)', () => {
    const src = readFileSync(join(ROOT, 'scripts/qvapay-postlaunch.mjs'), 'utf8');
    // 'TRANSACTION' no es un alias: aparece en el SET SESSION CHARACTERISTICS
    // AS TRANSACTION READ ONLY de la sesión de solo lectura
    const unquoted = [...src.matchAll(/\bAS\s+([A-Za-z_][A-Za-z0-9_]*)\b/g)]
      .map((m) => m[1])
      .filter((a) => a !== 'TRANSACTION');
    const conMayuscula = unquoted.filter((a) => /[A-Z]/.test(a));
    expect(
      conMayuscula,
      `alias sin comillas con mayúsculas (PostgreSQL los dobla a minúsculas): ${conMayuscula.join(', ')}`
    ).toEqual([]);
  });

  it('los alias camelCase que lee el formateo van citados en el SQL', () => {
    const src = readFileSync(join(ROOT, 'scripts/qvapay-postlaunch.mjs'), 'utf8');
    const quoted = [...src.matchAll(/\bAS\s+"([A-Za-z_][A-Za-z0-9_]*)"/g)].map((m) => m[1]);
    for (const alias of ['porVencer30d', 'usuariosPro', 'qvapayTotal', 'starsTotal', 'qvapayQusd', 'starsImporte']) {
      expect(quoted, `el alias "${alias}" debe ir citado para conservar el camelCase`).toContain(alias);
    }
  });
});
