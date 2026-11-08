// ============================================
// TESTS /api/auth/qvapay-link/start (F5)
// ============================================
// Verifica (plan §7-F5):
//   1. Genera un código válido (6 chars A-Z2-9) con expiresAt a
//      ~10 minutos y ttlSeconds 600.
//   2. Persiste la fila en qvapay_link_codes.
//   3. Rate limit: 6º start desde la misma IP en 10 min → 429.
//
// BD mockeada en memoria (patrón de qvapay-auth.test.ts). Cada test
// usa una IP distinta para no contaminar el rate limit del módulo.
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

interface MockLinkRow {
  id: string;
  code: string;
  userId: string | null;
  createdAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
}

const linkRows: MockLinkRow[] = [];
let rowSeq = 0;

vi.mock('@/lib/db', () => ({
  db: {
    qvaPayLinkCode: {
      create: vi.fn(async ({ data }: { data: { code: string; expiresAt: Date } }) => {
        linkRows.push({
          id: `row-${++rowSeq}`,
          code: data.code,
          userId: null,
          createdAt: new Date(),
          expiresAt: data.expiresAt,
          consumedAt: null,
        });
      }),
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  },
}));

import { POST } from './route';

function startRequest(ip: string): NextRequest {
  return new NextRequest('https://palomagest.test/api/auth/qvapay-link/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip },
    body: JSON.stringify({}),
  });
}

beforeEach(() => {
  linkRows.length = 0;
  rowSeq = 0;
});

describe('POST /api/auth/qvapay-link/start', () => {
  it('genera un código válido de 6 chars con TTL de 10 minutos', async () => {
    const res = await POST(startRequest('192.168.1.1'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(data.ttlSeconds).toBe(600);

    const expiresAt = new Date(data.expiresAt).getTime();
    const tenMin = 10 * 60 * 1000;
    // La expiración cae dentro de la ventana [9.9 min, 10 min] desde ahora
    expect(expiresAt).toBeGreaterThan(Date.now() + tenMin - 6_000);
    expect(expiresAt).toBeLessThanOrEqual(Date.now() + tenMin);
  });

  it('persiste la fila en qvapay_link_codes sin consumir', async () => {
    await POST(startRequest('192.168.1.2'));
    expect(linkRows).toHaveLength(1);
    expect(linkRows[0].consumedAt).toBeNull();
    expect(linkRows[0].userId).toBeNull();
    expect(linkRows[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('códigos sucesivos son distintos (no reutiliza el último)', async () => {
    const codes = new Set<string>();
    for (let i = 0; i < 4; i++) {
      const res = await POST(startRequest(`192.168.2.${i}`));
      const data = await res.json();
      codes.add(data.code);
    }
    expect(codes.size).toBe(4);
  });

  it('6º start desde la misma IP en 10 min → 429 con retryAfter', async () => {
    const ip = '192.168.3.1';
    for (let i = 0; i < 5; i++) {
      const res = await POST(startRequest(ip));
      expect(res.status).toBe(200);
    }
    const blocked = await POST(startRequest(ip));
    expect(blocked.status).toBe(429);
    const data = await blocked.json();
    expect(data.error).toMatch(/Demasiados códigos/i);
    expect(data.retryAfter).toBeGreaterThan(0);
    // El rate limit global del proxy no cuenta: el límite específico
    // salta primero (5 < 300)
  });
});
