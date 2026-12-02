// ============================================
// TESTS: paginación común de listados
// (auditoría 2026-11-14, sprint 2)
// ============================================
import { describe, it, expect } from 'vitest';
import { parseListPagination, MAX_LIST_LIMIT } from '@/lib/pagination';

const sp = (qs: string) => new URLSearchParams(qs);

describe('parseListPagination', () => {
  it('sin parámetros no impone take ni skip (listado completo)', () => {
    const r = parseListPagination(sp(''));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.take).toBeUndefined();
      expect(r.skip).toBeUndefined();
    }
  });

  it('aplica defaultLimit solo cuando falta limit explícito', () => {
    const r = parseListPagination(sp(''), { defaultLimit: 60 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.take).toBe(60);

    const explicit = parseListPagination(sp('limit=10'), { defaultLimit: 60 });
    expect(explicit.ok).toBe(true);
    if (explicit.ok) expect(explicit.take).toBe(10);
  });

  it('limit y offset válidos pasan directo a take/skip', () => {
    const r = parseListPagination(sp('limit=5&offset=10'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.take).toBe(5);
      expect(r.skip).toBe(10);
    }
  });

  it('limit se recorta al máximo permitido', () => {
    const r = parseListPagination(sp('limit=99999'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.take).toBe(MAX_LIST_LIMIT);
  });

  it('rechaza limit inválido (0, negativo, texto, decimal)', () => {
    for (const bad of ['0', '-3', 'abc', '2.5', '']) {
      const r = parseListPagination(sp(`limit=${bad}`));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('limit');
    }
  });

  it('rechaza offset inválido (negativo, texto, decimal)', () => {
    for (const bad of ['-1', 'abc', '1.5', '']) {
      const r = parseListPagination(sp(`offset=${bad}`));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('offset');
    }
  });

  it('offset=0 es válido', () => {
    const r = parseListPagination(sp('offset=0'));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.skip).toBe(0);
  });
});

// ============================================
// Fase 3 (PG-21): cursor keyset, condición y header
// ============================================
import {
  listCursorCondition,
  buildNextListCursor,
  DEFAULT_LIST_LIMIT,
  type ListCursor,
} from '@/lib/pagination';

describe('parseListPagination — cursor (Fase 3)', () => {
  it('cursor válido se parsea a { col: Date, id }', () => {
    const ms = Date.UTC(2026, 10, 15, 12, 0, 0);
    const r = parseListPagination(sp(`cursor=${ms}|abc123`));
    expect(r.ok).toBe(true);
    if (r.ok && r.cursor) {
      expect(r.cursor.col.getTime()).toBe(ms);
      expect(r.cursor.id).toBe('abc123');
      expect(r.take).toBeUndefined(); // sin defaultLimit explícito
    }
  });

  it('cursor combina con defaultLimit (100 por omisión de la ruta)', () => {
    const r = parseListPagination(sp('cursor=123|abc'), { defaultLimit: DEFAULT_LIST_LIMIT });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.take).toBe(100);
  });

  it('cursor inválido → error (formato, vacío, ms gigante)', () => {
    for (const bad of ['abc', '12', '12|', '|x', '12|a b', '12345678901234567890|x']) {
      const r = parseListPagination(sp(`cursor=${encodeURIComponent(bad)}`));
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain('cursor');
    }
  });

  it('cursor + offset → error explícito (mecanismos incompatibles)', () => {
    const r = parseListPagination(sp('cursor=123|abc&offset=5'));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('incompatibles');
  });

  it('limit + cursor conviven (página por cursor con tamaño explícito)', () => {
    const r = parseListPagination(sp('limit=50&cursor=123|abc'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.take).toBe(50);
      expect(r.cursor?.id).toBe('abc');
    }
  });
});

describe('listCursorCondition — keyset como entrada AND', () => {
  it('col < v  OR  (col = v AND id < idCursor)', () => {
    const cursor: ListCursor = { col: new Date(1700000000000), id: 'xyz' };
    const cond = listCursorCondition(cursor, 'createdAt');
    expect(cond.OR).toEqual([
      { createdAt: { lt: cursor.col } },
      { AND: [{ createdAt: cursor.col }, { id: { lt: 'xyz' } }] },
    ]);
  });
});

describe('buildNextListCursor — token de la página siguiente', () => {
  const rows = [
    { id: 'a', createdAt: new Date(1700000000000) },
    { id: 'b', createdAt: new Date(1699999999999) },
  ];

  it('sin take o página corta → null (fin del listado)', () => {
    expect(buildNextListCursor(rows, undefined, 'createdAt')).toBeNull();
    expect(buildNextListCursor([rows[0]], 2, 'createdAt')).toBeNull();
  });

  it('página llena → <ms>|<id> de la última fila', () => {
    expect(buildNextListCursor(rows, 2, 'createdAt')).toBe('1699999999999|b');
  });

  it('filas con el campo a null/undefined → null (no inventa cursor)', () => {
    expect(buildNextListCursor([{ id: 'a', createdAt: null } as never], 1, 'createdAt')).toBeNull();
  });
});
