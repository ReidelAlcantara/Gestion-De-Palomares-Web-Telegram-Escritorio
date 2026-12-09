// ============================================
// TESTS: /api/rounds/[id] — Detalle con velocidad + cierre (V5 Fase D)
// ============================================
// El GET materializa el contrato de la jornada: capturas con su
// velocidad (m/min) por captura y mini-ranking; el PATCH abre/cierra
// (el ciclo de la jornada). El DELETE es soft (tumba).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const roundFindFirst = vi.hoisted(() => vi.fn());
const roundUpdate = vi.hoisted(() => vi.fn());
const captureFindMany = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    round: {
      findFirst: (...a: unknown[]) => roundFindFirst(...a),
      update: (...a: unknown[]) => roundUpdate(...a),
    },
    capture: { findMany: (...a: unknown[]) => captureFindMany(...a) },
  },
}));

const authMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/auth', () => ({ extractUserId: authMock }));

import { GET, PUT, PATCH, DELETE } from '@/app/api/rounds/[id]/route';

function req(method: string, body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/rounds/round-1', {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const baseRound = {
  id: 'round-1',
  userId: 'user-1',
  seasonId: 'season-1',
  number: 2,
  date: new Date('2026-12-10'),
  releasePoint: 'Loma del Sur',
  distanceKm: 12,
  releaseTime: '08:00',
  status: 'OPEN',
  notes: null,
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const captureRow = (over: Record<string, unknown> = {}) => ({
  id: 'cap-' + Math.random().toString(36).slice(2, 7),
  capturerPigeonId: 'pigeon-sed',
  capturerPigeon: { id: 'pigeon-sed', name: 'Seductor A', color: 'Gris', role: 'SEDUCTOR', sex: 'MALE', photo: null, status: 'ACTIVE' },
  capturedName: 'Capturada X',
  ringNumber: null,
  capturedColor: 'Azul',
  capturedSex: 'FEMALE',
  captureDate: new Date('2026-12-10'),
  captureTime: '09:00',
  weatherConditions: 'Soleado',
  rival: null,
  windDirection: 'N',
  windSpeedKmh: 10,
  temperatureC: 27,
  observations: null,
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  authMock.mockResolvedValue('user-1');
  roundFindFirst.mockResolvedValue({ ...baseRound });
  captureFindMany.mockResolvedValue([]);
  roundUpdate.mockImplementation((async (args: { data: Record<string, unknown> }) => ({
    ...baseRound,
    ...args.data,
    date: baseRound.date,
  })) as unknown as typeof roundUpdate);
});

describe('GET /api/rounds/[id]', () => {
  it('sin sesión → 401', async () => {
    authMock.mockResolvedValue(null);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(401);
  });

  it('jornada ajena/inexistente → 404', async () => {
    roundFindFirst.mockResolvedValue(null);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(404);
  });

  it('captura con hora 09:00 sobre suelta 08:00 y 12 km → velocidad 200 m/min', async () => {
    captureFindMany.mockResolvedValue([captureRow()]);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.captures[0].velocity).toBe(200);
    expect(body.ranking[0].avgVelocity).toBe(200);
  });

  it('captura sin hora → velocidad null (honesto) y ranking por capturas', async () => {
    captureFindMany.mockResolvedValue([captureRow({ captureTime: null })]);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: 'round-1' }) });
    const body = await res.json();
    expect(body.captures[0].velocity).toBeNull();
    expect(body.ranking[0].avgVelocity).toBeNull();
    expect(body.ranking[0].captures).toBe(1);
  });

  it('jornada sin distancia → velocidades null (no se inventa)', async () => {
    roundFindFirst.mockResolvedValue({ ...baseRound, distanceKm: null });
    captureFindMany.mockResolvedValue([captureRow()]);
    const res = await GET(req('GET'), { params: Promise.resolve({ id: 'round-1' }) });
    const body = await res.json();
    expect(body.captures[0].velocity).toBeNull();
  });
});

describe('PATCH /api/rounds/[id] (ciclo abrir → capturar → cerrar)', () => {
  it('cierra la jornada con status CLOSED', async () => {
    const res = await PATCH(req('PATCH', { status: 'CLOSED' }), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe('CLOSED');
    expect(roundUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'round-1' }, data: { status: 'CLOSED' } }),
    );
  });

  it('status inválido → 400', async () => {
    const res = await PATCH(req('PATCH', { status: 'PAUSED' }), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(400);
  });
});

describe('PUT /api/rounds/[id]', () => {
  it('edita distancia y hora de suelta con validación HH:mm', async () => {
    const res = await PUT(req('PUT', { distanceKm: 15, releaseTime: '07:30' }), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(200);
    expect(roundUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ distanceKm: 15, releaseTime: '07:30' }) }),
    );
  });

  it('hora malformada → 400', async () => {
    const res = await PUT(req('PUT', { releaseTime: 'mañana' }), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(400);
  });
});

describe('DELETE /api/rounds/[id]', () => {
  it('soft delete (tumba) — las capturas quedan sueltas por el FK', async () => {
    const res = await DELETE(req('DELETE'), { params: Promise.resolve({ id: 'round-1' }) });
    expect(res.status).toBe(200);
    expect(roundUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ deletedAt: expect.any(Date) }) }),
    );
  });
});
