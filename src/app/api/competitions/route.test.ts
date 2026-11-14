// ============================================
// TESTS: GET /api/competitions — paginación
// (auditoría 2026-11-14, sprint 2)
// ============================================
// Contrato: ?limit=N&offset=M opcionales. Sin ?limit, listado completo
// (volumen bajo: solo el admin crea competiciones).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { competition: { findMany: (...a: unknown[]) => findManyMock(...a) } },
}));

// La ruta importa isAdminUser (para el POST): el mock debe exponerlo
const authMock = vi.hoisted(() => ({
  extractUserId: vi.fn(),
  isAdminUser: vi.fn().mockResolvedValue(true),
}));
vi.mock('@/lib/auth', () => ({
  extractUserId: authMock.extractUserId,
  isAdminUser: authMock.isAdminUser,
}));

import { GET } from '@/app/api/competitions/route';

const competition = (id: string) => ({
  id,
  createdById: 'user-1',
  name: `Competición ${id}`,
  type: 'OFICIAL',
  date: new Date('2026-11-01T00:00:00Z'),
  location: null,
  distance: null,
  weather: null,
  notes: null,
  imageUrl: null,
  status: 'COMPLETED',
  createdAt: new Date('2026-11-01T00:00:00Z'),
  updatedAt: new Date('2026-11-01T00:00:00Z'),
  results: [],
  createdBy: { username: 'admin', loftName: 'Admin Loft' },
});

function req(url: string): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`);
}

beforeEach(() => {
  authMock.extractUserId.mockResolvedValue('user-1');
  findManyMock.mockResolvedValue([competition('a')]);
});

describe('GET /api/competitions — paginación (sprint 2)', () => {
  it('sin ?limit no impone take/skip (listado completo)', async () => {
    const res = await GET(req('/api/competitions'));
    expect(res.status).toBe(200);
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBeUndefined();
    expect(call.skip).toBeUndefined();
    const body = await res.json();
    expect(Array.isArray(body)).toBe(true);
    expect(body[0].results).toEqual([]);
  });

  it('honra limit y offset en findMany', async () => {
    await GET(req('/api/competitions?limit=30&offset=30'));
    const call = findManyMock.mock.calls[0][0];
    expect(call.take).toBe(30);
    expect(call.skip).toBe(30);
  });

  it('parámetros inválidos → 400 sin tocar la BD', async () => {
    for (const bad of ['limit=0', 'limit=xyz', 'offset=-1']) {
      const res = await GET(req(`/api/competitions?${bad}`));
      expect(res.status).toBe(400);
    }
    expect(findManyMock).not.toHaveBeenCalled();
  });

  it('sin autenticación → 401 (fail-closed)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('/api/competitions?limit=10'));
    expect(res.status).toBe(401);
    expect(findManyMock).not.toHaveBeenCalled();
  });
});
