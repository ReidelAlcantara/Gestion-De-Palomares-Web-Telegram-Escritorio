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
