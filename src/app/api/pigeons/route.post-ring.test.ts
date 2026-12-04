// ============================================
// TESTS — v4.3.15: No. de anilla opcional en el registro de palomas
//
// Contrato del POST /api/pigeons con el campo nuevo:
//   - ringNumber se persiste normalizado (trim) cuando llega
//   - ringNumber vacío/ausente → NULL (retrocompatible)
//   - el resto de validaciones no cambia (el campo es OPCIONAL:
//     sin anilla se crea la paloma igual)
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ── Mocks (vi.hoisted: la fábrica de vi.mock se iza primero) ──
const dbMock = vi.hoisted(() => ({
  user: { findUnique: vi.fn() },
  pigeon: {
    findMany: vi.fn(),
    count: vi.fn(),
    create: vi.fn(),
  },
  pigeonProfileHistory: { create: vi.fn() },
  // v4.25.0 (N-04): la creación va en $transaction con candado de cuota
  // — el mock ejecuta el callback con el MISMO objeto (tx === db).
  $executeRaw: vi.fn(async () => 0),
  $transaction: vi.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(dbMock)),
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

vi.mock('@/lib/db', () => ({ db: dbMock }));

// Paywall del servidor: licencia vigente (los tests no son de paywall)
vi.mock('@/lib/license-guard', () => ({
  // v4.7.0 (freemium): Pro → sin cuotas (requireFreeTierQuota/requireProFeature cortan antes)
  userHasActivePremium: vi.fn(async () => true),
  invalidateLicenseGuardCache: vi.fn(),
}));

import { POST } from '@/app/api/pigeons/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];

const body = (data: Record<string, unknown>) =>
  new NextRequest('https://palomagest.test/api/pigeons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

const VALID = {
  name: 'Centella Blanca',
  color: 'Azul',
  sex: 'FEMALE',
  role: 'REPRODUCTOR',
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  dbMock.user.findUnique.mockResolvedValue({ id: 'user-1', username: 'reidel' });
  dbMock.pigeon.count.mockResolvedValue(0); // padres propios: vacío
  dbMock.pigeon.create.mockImplementation(({ data }: { data: Record<string, unknown> }) =>
    Promise.resolve({ ...data, id: 'p1', createdAt: new Date(), updatedAt: new Date() })
  );
});

describe('POST /api/pigeons — No. de anilla (v4.3.15)', () => {
  it('ringNumber presente → se persiste (trim) y viaja en el historial', async () => {
    const res = await POST(body({ ...VALID, ringNumber: '  CU-2026-0345  ' }));

    expect(res.status).toBe(201);
    const createArgs = dbMock.pigeon.create.mock.calls[0][0];
    expect(createArgs.data.ringNumber).toBe('CU-2026-0345'); // normalizado
    // El historial del perfil registra la anilla
    const historyArgs = dbMock.pigeonProfileHistory.create.mock.calls[0][0];
    expect(JSON.parse(historyArgs.data.metadata).ringNumber).toBe('CU-2026-0345');
  });

  it('ringNumber vacío → NULL (opcional de verdad)', async () => {
    const res = await POST(body({ ...VALID, ringNumber: '   ' }));

    expect(res.status).toBe(201);
    expect(dbMock.pigeon.create.mock.calls[0][0].data.ringNumber).toBeNull();
  });

  it('SIN ringNumber → NULL y la paloma se crea igual (retrocompatible)', async () => {
    const res = await POST(body({ ...VALID }));

    expect(res.status).toBe(201);
    expect(dbMock.pigeon.create.mock.calls[0][0].data.ringNumber).toBeNull();
    // El POST NO exige el campo: sin anilla no hay 400
    const row = await res.json();
    expect(row.name).toBe('Centella Blanca');
  });

  it('validaciones intactas: sin color sigue siendo 400 (la anilla no relaja nada)', async () => {
    const res = await POST(body({ ...VALID, color: undefined }));

    expect(res.status).toBe(400);
    expect(dbMock.pigeon.create).not.toHaveBeenCalled();
  });
});

// ============================================
// v4.3.19 (N-03, 5ª verificación): contrato del SERVIDOR para la
// anilla — antes solo la UI validaba (maxLength=40); el POST aceptaba
// cualquier longitud/tipo y PostgreSQL la guardaba como TEXT enorme.
// ============================================
describe('POST /api/pigeons — validación de anilla en el servidor (v4.3.19, N-03)', () => {
  it('ringNumber de 41+ caracteres → 400 sin tocar la BD', async () => {
    const res = await POST(body({ ...VALID, ringNumber: 'A'.repeat(41) }));
    expect(res.status).toBe(400);
    expect(dbMock.pigeon.create).not.toHaveBeenCalled();
  });

  it('ringNumber de exactamente 40 caracteres → 201 (límite inclusive)', async () => {
    const res = await POST(body({ ...VALID, ringNumber: 'A'.repeat(40) }));
    expect(res.status).toBe(201);
  });

  it('ringNumber no-string (número) → 400', async () => {
    const res = await POST(body({ ...VALID, ringNumber: 12345 }));
    expect(res.status).toBe(400);
    expect(dbMock.pigeon.create).not.toHaveBeenCalled();
  });

  it('ringNumber null explícito → 201 (limpiar anilla es válido)', async () => {
    const res = await POST(body({ ...VALID, ringNumber: null }));
    expect(res.status).toBe(201);
  });
});
