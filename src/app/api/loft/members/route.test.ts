// ============================================
// TESTS: /api/loft/members, /api/loft/members/[id], /api/loft/context
// (V5 Fase A, P8-1 — equipo del palomar del dueño y colaboraciones)
// ============================================
// Contrato:
//   GET    /api/loft/members      → SOLO el equipo del propio palomar
//   DELETE /api/loft/members/[id] → revoca (status REVOKED, idempotente,
//                                   where compuesto loftId=autenticado)
//   GET    /api/loft/context       → SOLO las membresías propias
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const memberFindMany = vi.hoisted(() => vi.fn());
const memberFindFirst = vi.hoisted(() => vi.fn());
const memberUpdate = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    loftMember: {
      findMany: (...a: unknown[]) => memberFindMany(...a),
      findFirst: (...a: unknown[]) => memberFindFirst(...a),
      update: (...a: unknown[]) => memberUpdate(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import { GET as GETMembers } from '@/app/api/loft/members/route';
import { GET as GETContext } from '@/app/api/loft/context/route';
import { DELETE as DELETEMember } from '@/app/api/loft/members/[id]/route';

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('owner-1');
});

describe('GET /api/loft/members — equipo del propio palomar', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GETMembers(new NextRequest('https://palomagest.test/api/loft/members'));
    expect(res.status).toBe(401);
  });

  it('filtra por el palomar del autenticado (jamás el equipo de otro)', async () => {
    memberFindMany.mockResolvedValue([
      {
        id: 'm-1',
        status: 'ACTIVE',
        role: 'CAREGIVER',
        joinedAt: new Date('2026-12-01T00:00:00Z'),
        revokedAt: null,
        member: { username: 'cuida', loftName: 'Loft Cuida' },
      },
    ]);
    const res = await GETMembers(new NextRequest('https://palomagest.test/api/loft/members'));
    expect(res.status).toBe(200);
    expect(memberFindMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ loftId: 'owner-1' }) })
    );
    const data = await res.json();
    expect(data.members[0]).toMatchObject({
      id: 'm-1',
      username: 'cuida',
      loftName: 'Loft Cuida',
      status: 'ACTIVE',
      revokedAt: null,
    });
  });

  it('no expone datos sensibles del cuidador (solo username/loftName)', async () => {
    memberFindMany.mockResolvedValue([]);
    await GETMembers(new NextRequest('https://palomagest.test/api/loft/members'));
    const select = memberFindMany.mock.calls[0][0].select;
    expect(Object.keys(select.member.select)).toEqual(['username', 'loftName']);
  });
});

describe('DELETE /api/loft/members/[id] — revocación', () => {
  function req(id: string): NextRequest {
    return new NextRequest(`https://palomagest.test/api/loft/members/${id}`, {
      method: 'DELETE',
    });
  }

  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await DELETEMember(req('m-1'), { params: Promise.resolve({ id: 'm-1' }) });
    expect(res.status).toBe(401);
  });

  it('membresía inexistente O de otro palomar → 404 (where compuesto)', async () => {
    memberFindFirst.mockResolvedValue(null);
    const res = await DELETEMember(req('m-1'), { params: Promise.resolve({ id: 'm-1' }) });
    expect(res.status).toBe(404);
    // La búsqueda SIEMPRE acota al palomar del autenticado
    expect(memberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 'm-1', loftId: 'owner-1' }) })
    );
  });

  it('revocación válida → status REVOKED con marca temporal (auditoría)', async () => {
    memberFindFirst.mockResolvedValue({ id: 'm-1', status: 'ACTIVE' });
    const res = await DELETEMember(req('m-1'), { params: Promise.resolve({ id: 'm-1' }) });
    expect(res.status).toBe(200);
    expect(memberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm-1' },
        data: expect.objectContaining({ status: 'REVOKED', revokedAt: expect.any(Date) }),
      })
    );
  });

  it('revocación repetida → 200 idempotente sin segundo update', async () => {
    memberFindFirst.mockResolvedValue({ id: 'm-1', status: 'REVOKED' });
    const res = await DELETEMember(req('m-1'), { params: Promise.resolve({ id: 'm-1' }) });
    expect(res.status).toBe(200);
    expect(memberUpdate).not.toHaveBeenCalled();
  });
});

describe('GET /api/loft/context — colaboraciones propias', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GETContext(new NextRequest('https://palomagest.test/api/loft/context'));
    expect(res.status).toBe(401);
  });

  it('lista SOLO las membresías activas del propio usuario (ACTIVE)', async () => {
    memberFindMany.mockResolvedValue([
      {
        joinedAt: new Date('2026-12-02T00:00:00Z'),
        loft: { id: 'owner-9', username: 'reidel', loftName: 'Palomar Sur' },
      },
    ]);
    const res = await GETContext(new NextRequest('https://palomagest.test/api/loft/context'));
    expect(res.status).toBe(200);
    expect(memberFindMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ memberId: 'owner-1', status: 'ACTIVE' }),
      })
    );
    const data = await res.json();
    expect(data.memberships[0]).toMatchObject({
      loftId: 'owner-9',
      ownerUsername: 'reidel',
      loftName: 'Palomar Sur',
    });
  });
});
