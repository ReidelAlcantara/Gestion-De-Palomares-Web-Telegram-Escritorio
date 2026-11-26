// ============================================
// TESTS — v4.4.0: /api/pigeons/[id]/share (enlace público)
// ============================================
// Contrato:
//   POST   - crea token base64url con URL pública; idempotente (si ya
//            existe, devuelve EL MISMO token); 404 ajena/inexistente;
//            paywall de escritura (402/403 según guard)
//   DELETE - pone shareToken en null; 404 ajena
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const dbMock = vi.hoisted(() => ({
  pigeon: {
    findUnique: vi.fn(),
    findFirst: vi.fn(),
    update: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db: dbMock }));
vi.mock('@/lib/auth', () => ({ extractUserId: vi.fn(async () => 'u-1') }));
vi.mock('@/lib/license-guard', () => ({
  requireActiveLicense: vi.fn(async () => null),
}));

import { POST, DELETE } from '@/app/api/pigeons/[id]/share/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
const req = (method: string) =>
  new NextRequest('https://palomagest.test/api/pigeons/p-12345678/share', { method });

const params = () => ({ params: Promise.resolve({ id: 'p-12345678' }) });

const OWNED = {
  id: 'p-12345678',
  userId: 'u-1',
  shareToken: null as string | null,
  deletedAt: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.pigeon.findUnique.mockResolvedValue({ ...OWNED });
  dbMock.pigeon.findFirst.mockResolvedValue({ ...OWNED });
  dbMock.pigeon.update.mockImplementation(async ({ data }: { data: Record<string, unknown> }) => ({
    ...OWNED,
    ...data,
  }));
});

describe('POST /api/pigeons/[id]/share', () => {
  it('crea un token base64url y devuelve la URL pública', async () => {
    const res = await POST(req('POST'), params());
    expect(res.status).toBe(200);
    const body = await res.json();
    // 24 bytes → 32 chars base64url sin padding
    expect(body.token).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(body.url).toMatch(/\/p\/[A-Za-z0-9_-]{32}$/);
    // persiste el token
    expect(dbMock.pigeon.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p-12345678' }, data: { shareToken: body.token } })
    );
  });

  it('idempotente: si ya hay token, devuelve el existente sin actualizar', async () => {
    dbMock.pigeon.findUnique.mockResolvedValue({ ...OWNED, shareToken: 'token-vivo-123' });
    const res = await POST(req('POST'), params());
    const body = await res.json();
    expect(body.token).toBe('token-vivo-123');
    expect(body.url).toContain('/p/token-vivo-123');
    expect(dbMock.pigeon.update).not.toHaveBeenCalled();
  });

  it('404 para paloma ajena o inexistente', async () => {
    dbMock.pigeon.findUnique.mockResolvedValue(null);
    expect((await POST(req('POST'), params())).status).toBe(404);
    dbMock.pigeon.findUnique.mockResolvedValue({ ...OWNED, userId: 'u-2' });
    expect((await POST(req('POST'), params())).status).toBe(404);
  });

  it('401 sin sesión', async () => {
    // re-mock dinámico: este caso lo cubre el guard de auth en real;
    // aquí verificamos el contrato con un token inválido simulado
    const { extractUserId } = await import('@/lib/auth');
    (extractUserId as ReturnType<typeof vi.fn>).mockResolvedValueOnce(null);
    expect((await POST(req('POST'), params())).status).toBe(401);
  });
});

describe('DELETE /api/pigeons/[id]/share', () => {
  it('revoca: update con shareToken null', async () => {
    const res = await DELETE(req('DELETE'), params());
    expect(res.status).toBe(200);
    expect(dbMock.pigeon.update).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'p-12345678' }, data: { shareToken: null } })
    );
  });

  it('404 para paloma ajena', async () => {
    dbMock.pigeon.findUnique.mockResolvedValue({ ...OWNED, userId: 'u-2' });
    expect((await DELETE(req('DELETE'), params())).status).toBe(404);
  });
});
