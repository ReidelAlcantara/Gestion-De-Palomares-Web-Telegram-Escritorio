// ============================================
// TESTS: POST /api/loft/join — unirse como cuidador (V5 Fase A, P8-1)
// ============================================
// Contrato (anti-replay del canje, patrón SessionLinkCode/N-07):
//   401 sin sesión → 400 formato → 404 código inválido/vencido/usado →
//   409 propio palomar / ya activo / tope de membresías / carrera de
//   doble canje → 201 con datos del dueño (username/palomar).
//   El consumo se reclama DENTRO de la transacción con updateMany
//   condicionado a consumedAt IS NULL.
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { createHash } from 'crypto';

const inviteFindUnique = vi.hoisted(() => vi.fn());
const memberFindUnique = vi.hoisted(() => vi.fn());
const memberCount = vi.hoisted(() => vi.fn());
const txUpdateMany = vi.hoisted(() => vi.fn());
const txMemberCreate = vi.hoisted(() => vi.fn());
const txMemberUpdate = vi.hoisted(() => vi.fn());
const txUserFindUnique = vi.hoisted(() => vi.fn());
const transactionMock = vi.hoisted(() => vi.fn());

vi.mock('@/lib/db', () => ({
  db: {
    loftInviteCode: { findUnique: (...a: unknown[]) => inviteFindUnique(...a) },
    loftMember: {
      findUnique: (...a: unknown[]) => memberFindUnique(...a),
      count: (...a: unknown[]) => memberCount(...a),
    },
    // La transacción entrega un tx con los mismos helpers que usa la ruta
    $transaction: (fn: (tx: unknown) => unknown) =>
      transactionMock(fn, {
        loftInviteCode: { updateMany: (...a: unknown[]) => txUpdateMany(...a) },
        loftMember: {
          create: (...a: unknown[]) => txMemberCreate(...a),
          update: (...a: unknown[]) => txMemberUpdate(...a),
        },
        user: { findUnique: (...a: unknown[]) => txUserFindUnique(...a) },
      }),
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const rateMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/rate-limit', () => ({ checkRateLimit: (...a: unknown[]) => rateMock(...a) }));

import { POST } from '@/app/api/loft/join/route';

const CODE = 'ABCDEFGH';
const CODE_HASH = createHash('sha256').update(CODE, 'utf8').digest('hex');
const FUTURE = new Date(Date.now() + 3600_000);

function req(body: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/loft/join', {
    method: 'POST',
    body: JSON.stringify(body ?? {}),
  });
}

function invite(extra: Record<string, unknown> = {}) {
  return {
    id: 'inv-1',
    loftId: 'owner-9',
    codeHash: CODE_HASH,
    consumedAt: null,
    expiresAt: FUTURE,
    ...extra,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  rateMock.mockReturnValue({ allowed: true, remaining: 9 });
  inviteFindUnique.mockResolvedValue(invite());
  memberFindUnique.mockResolvedValue(null);
  memberCount.mockResolvedValue(0);
  txUpdateMany.mockResolvedValue({ count: 1 });
  txMemberCreate.mockResolvedValue({});
  txMemberUpdate.mockResolvedValue({});
  txUserFindUnique.mockResolvedValue({ username: 'reidel', loftName: 'Palomar Sur' });
  // La transacción del mock ejecuta el callback con el tx de arriba
  transactionMock.mockImplementation(
    (fn: (tx: unknown) => unknown, tx: unknown) => fn(tx)
  );
});

describe('POST /api/loft/join', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(401);
  });

  it('código malformado → 400 sin tocar la BD', async () => {
    const res = await POST(req({ code: 'ABC' }));
    expect(res.status).toBe(400);
    expect(inviteFindUnique).not.toHaveBeenCalled();
  });

  it('la búsqueda del código es por HASH (nunca el claro)', async () => {
    await POST(req({ code: ' abcd-efgh ' })); // normalizado a ABCDEFGH
    expect(inviteFindUnique).toHaveBeenCalledWith({ where: { codeHash: CODE_HASH } });
  });

  it('código desconocido → 404 genérico', async () => {
    inviteFindUnique.mockResolvedValue(null);
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(404);
  });

  it('código ya consumido → 404 genérico (no distingue de inválido)', async () => {
    inviteFindUnique.mockResolvedValue(invite({ consumedAt: new Date() }));
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(404);
  });

  it('código vencido → 404 genérico', async () => {
    inviteFindUnique.mockResolvedValue(invite({ expiresAt: new Date(Date.now() - 1000) }));
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(404);
  });

  it('invitación al propio palomar → 409 con explicación', async () => {
    inviteFindUnique.mockResolvedValue(invite({ loftId: 'user-1' }));
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(409);
  });

  it('ya es cuidador ACTIVO de ese palomar → 409', async () => {
    memberFindUnique.mockResolvedValue({ id: 'm-1', status: 'ACTIVE' });
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(409);
  });

  it('tope de 5 colaboraciones activas → 409', async () => {
    memberCount.mockResolvedValue(5);
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(409);
  });

  it('canje válido → 201 + datos del dueño + membresía ACTIVA creada', async () => {
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.loft.loftId).toBe('owner-9');
    expect(data.loft.ownerName).toBe('reidel');
    expect(data.loft.loftName).toBe('Palomar Sur');
    // La membresía se crea CAREGIVER + ACTIVE
    expect(txMemberCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          loftId: 'owner-9',
          memberId: 'user-1',
          role: 'CAREGIVER',
          status: 'ACTIVE',
        }),
      })
    );
    // El consumo registra quién canjeó (auditoría)
    expect(txUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 'inv-1', consumedAt: null }),
        data: expect.objectContaining({ consumedBy: 'user-1' }),
      })
    );
  });

  it('cuidador reinvitado tras revocación → la membresía se REACTIVA (no se duplica)', async () => {
    memberFindUnique.mockResolvedValue({ id: 'm-9', status: 'REVOKED' });
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(201);
    expect(txMemberUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'm-9' },
        data: expect.objectContaining({ status: 'ACTIVE', revokedAt: null }),
      })
    );
    expect(txMemberCreate).not.toHaveBeenCalled();
  });

  it('carrera de doble canje → 409 cuando el updateMany reclama 0 filas', async () => {
    // Otra petición concurrente consumió el código primero
    txUpdateMany.mockResolvedValue({ count: 0 });
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(409);
    // La membresía NO se crea en esa carrera
    expect(txMemberCreate).not.toHaveBeenCalled();
  });

  it('rate limit de canjes → 429 (fuerza bruta del código)', async () => {
    rateMock.mockReturnValue({ allowed: false, retryAfter: 60 });
    const res = await POST(req({ code: CODE }));
    expect(res.status).toBe(429);
  });
});
