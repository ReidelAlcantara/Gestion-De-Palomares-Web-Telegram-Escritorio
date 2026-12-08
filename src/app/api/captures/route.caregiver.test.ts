// ============================================
// TESTS: /api/captures — modo cuidador (V5 Fase A, P8-1)
// ============================================
// Contrato de la ruta con roles:
//   GET  sin header → capturas del propio (v4 intacta: userId actor)
//   GET  con header + membresía ACTIVA → capturas del DUEÑO
//   GET  con header sin membresía → 403
//   POST cuidador → registra en el palomar del dueño, con la cuota del
//        DUEÑO, la captora del DUEÑO y notificación al dueño
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const captureFindMany = vi.hoisted(() => vi.fn());
const loftMemberFindFirst = vi.hoisted(() => vi.fn());
const pigeonFindUnique = vi.hoisted(() => vi.fn());
const userFindUnique = vi.hoisted(() => vi.fn());
const txCaptureCreate = vi.hoisted(() => vi.fn());
const txPigeonCreate = vi.hoisted(() => vi.fn());
const txHistoryCreate = vi.hoisted(() => vi.fn());
const transactionMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    capture: { findMany: (...a: unknown[]) => captureFindMany(...a) },
    loftMember: { findFirst: (...a: unknown[]) => loftMemberFindFirst(...a) },
    pigeon: { findUnique: (...a: unknown[]) => pigeonFindUnique(...a) },
    user: { findUnique: (...a: unknown[]) => userFindUnique(...a) },
    $transaction: (fn: (tx: unknown) => unknown) =>
      transactionMock(fn, {
        capture: { create: (...a: unknown[]) => txCaptureCreate(...a) },
        pigeon: { create: (...a: unknown[]) => txPigeonCreate(...a) },
        pigeonProfileHistory: { create: (...a: unknown[]) => txHistoryCreate(...a) },
      }),
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const freemiumMock = vi.hoisted(() => ({
  requireFreeTierQuota: vi.fn(),
  acquireUserQuotaLock: vi.fn(),
  reserveFreeTierQuotaInTx: vi.fn(),
}));
vi.mock('@/lib/freemium', () => ({
  requireFreeTierQuota: (...a: unknown[]) => freemiumMock.requireFreeTierQuota(...a),
  acquireUserQuotaLock: (...a: unknown[]) => freemiumMock.acquireUserQuotaLock(...a),
  reserveFreeTierQuotaInTx: (...a: unknown[]) => freemiumMock.reserveFreeTierQuotaInTx(...a),
}));

const notifyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/notifications', () => ({
  sendGeneralNotification: (...a: unknown[]) => notifyMock(...a),
}));

import { GET, POST } from '@/app/api/captures/route';

const OWNER_ID = 'owner-9';
const CAREGIVER_ID = 'user-1';

function reqGet(headers: Record<string, string> = {}): NextRequest {
  const r = new NextRequest('https://palomagest.test/api/captures');
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}

function reqPost(body: unknown, headers: Record<string, string> = {}): NextRequest {
  const r = new NextRequest('https://palomagest.test/api/captures', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}

const capture = (id: string, userId: string) => ({
  id,
  userId,
  capturerPigeonId: 'pigeon-1',
  capturedSex: 'MALE',
  weatherConditions: null,
  notes: null,
  captureDate: new Date('2026-12-01T00:00:00Z'),
  createdAt: new Date('2026-12-01T00:00:00Z'),
  updatedAt: new Date('2026-12-01T00:00:00Z'),
  deletedAt: null,
  capturerPigeon: null,
});

const captureBody = {
  capturerPigeonId: 'pigeon-1',
  capturedName: 'Paloma Nueva',
  capturedColor: 'Azul',
  capturedSex: 'MALE',
  captureDate: '2026-12-07T10:00:00.000Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue(CAREGIVER_ID);
  loftMemberFindFirst.mockResolvedValue(null);
  freemiumMock.requireFreeTierQuota.mockResolvedValue(null);
  freemiumMock.reserveFreeTierQuotaInTx.mockResolvedValue(null);
  freemiumMock.acquireUserQuotaLock.mockResolvedValue(undefined);
  pigeonFindUnique.mockResolvedValue({ id: 'pigeon-1', userId: OWNER_ID, name: 'Seductor' });
  // El usuario consultado responde según el id pedido (dueño o actor)
  userFindUnique.mockImplementation(
    vi.fn((args: { where: { id: string } }) =>
      Promise.resolve({ id: args.where.id, username: 'owner' }))
  );
  captureFindMany.mockResolvedValue([capture('a', OWNER_ID)]);
  txCaptureCreate.mockResolvedValue({
    id: 'cap-1',
    captureDate: new Date('2026-12-07T10:00:00Z'),
    createdAt: new Date('2026-12-07T10:00:00Z'),
    updatedAt: new Date('2026-12-07T10:00:00Z'),
  });
  txPigeonCreate.mockResolvedValue({ id: 'pigeon-9', name: 'Paloma Nueva' });
  txHistoryCreate.mockResolvedValue({});
  transactionMock.mockImplementation(
    (fn: (tx: unknown) => unknown, tx: unknown) => fn(tx)
  );
  notifyMock.mockResolvedValue(undefined);
});

function asCaregiver(): void {
  // Membresía ACTIVA del cuidador en el palomar del dueño
  loftMemberFindFirst.mockResolvedValue({ id: 'm-1', loftId: OWNER_ID });
}

describe('GET /api/captures — modo cuidador (P8-1)', () => {
  it('sin header: capturas del PROPIO usuario (v4 intacta)', async () => {
    const res = await GET(reqGet());
    expect(res.status).toBe(200);
    const where = captureFindMany.mock.calls[0][0].where;
    expect(where.userId).toBe(CAREGIVER_ID);
  });

  it('con header + membresía ACTIVA: capturas del DUEÑO', async () => {
    asCaregiver();
    const res = await GET(reqGet({ 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(200);
    const where = captureFindMany.mock.calls[0][0].where;
    expect(where.userId).toBe(OWNER_ID);
  });

  it('con header SIN membresía → 403 (el cuidador solo ve a quien lo invitó)', async () => {
    loftMemberFindFirst.mockResolvedValue(null);
    const res = await GET(reqGet({ 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(403);
    expect(captureFindMany).not.toHaveBeenCalled();
  });

  it('sin sesión → 401 (fail-fast)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(reqGet());
    expect(res.status).toBe(401);
  });
});

describe('POST /api/captures — registro del cuidador (P8-1)', () => {
  it('cuidador con membresía ACTIVA registra EN el palomar del dueño', async () => {
    asCaregiver();
    const res = await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(201);
    // La captura y la paloma creada pertenecen al DUEÑO
    expect(txCaptureCreate.mock.calls[0][0].data.userId).toBe(OWNER_ID);
    expect(txPigeonCreate.mock.calls[0][0].data.userId).toBe(OWNER_ID);
  });

  it('la cuota que se reserva es la del DUEÑO (el plan manda el dueño)', async () => {
    asCaregiver();
    await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(freemiumMock.requireFreeTierQuota).toHaveBeenCalledWith(OWNER_ID, 'capture');
    expect(freemiumMock.acquireUserQuotaLock).toHaveBeenCalledWith(expect.anything(), OWNER_ID);
    expect(freemiumMock.reserveFreeTierQuotaInTx).toHaveBeenCalledWith(
      expect.anything(),
      OWNER_ID,
      'capture'
    );
  });

  it('la captora debe pertenecer al palomar del DUEÑO (404 si es ajena)', async () => {
    asCaregiver();
    pigeonFindUnique.mockResolvedValue({ id: 'pigeon-1', userId: 'otro', name: 'X' });
    const res = await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(404);
  });

  it('el DUEÑO recibe notificación del registro de su cuidador', async () => {
    asCaregiver();
    // El cuidador se llama «cuida» para el mensaje al dueño
    userFindUnique.mockImplementation(
      vi.fn((args: { where: { id: string } }) => {
        if (args.where.id === CAREGIVER_ID) {
          return Promise.resolve({ username: 'cuida' });
        }
        return Promise.resolve({ id: OWNER_ID, username: 'owner' });
      })
    );
    const res = await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(201);
    expect(notifyMock).toHaveBeenCalledWith(
      OWNER_ID,
      'Tu cuidador registró una captura',
      expect.stringContaining('cuida'),
      undefined,
      'cap-1'
    );
  });

  it('header SIN membresía → 403: el cuidador no puede registrar', async () => {
    loftMemberFindFirst.mockResolvedValue(null);
    const res = await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(403);
    expect(txCaptureCreate).not.toHaveBeenCalled();
  });

  it('sin header, el dueño sigue registrando SOLO en su palomar (v4)', async () => {
    // La captora pertenece al propio usuario (modo OWNER clásico)
    pigeonFindUnique.mockResolvedValue({
      id: 'pigeon-1',
      userId: CAREGIVER_ID,
      name: 'Seductor',
    });
    const res = await POST(reqPost(captureBody));
    expect(res.status).toBe(201);
    expect(txCaptureCreate.mock.calls[0][0].data.userId).toBe(CAREGIVER_ID);
    // El dueño que registra no genera notificación (solo el cuidador)
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('cuota agotada del DUEÑO → la respuesta es el rechazo del freemium', async () => {
    asCaregiver();
    const deny = new Response(JSON.stringify({ error: 'Límite alcanzado' }), { status: 402 });
    freemiumMock.requireFreeTierQuota.mockResolvedValue(deny);
    const res = await POST(reqPost(captureBody, { 'X-Palomagest-Loft': OWNER_ID }));
    expect(res.status).toBe(402);
    expect(txCaptureCreate).not.toHaveBeenCalled();
  });
});
