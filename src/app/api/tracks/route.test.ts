// ============================================
// TESTS: /api/tracks — pistas GPS de telemetría (V5 Fase H, P7-2)
// ============================================
// Contrato:
//   GET  → 401 sin sesión; 200 con la lista (sin contenido comprimido).
//   POST → 401 sin sesión → 402 Free al límite (cuota gpsTrack=2) →
//          400 validaciones (formato/contenido/vacío) y errores del
//          motor (TrackParseError) → 201 con la fila de resumen.
//   La BD se mockea al nivel de gpsTrack (count/create/findMany).
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

const countMock = vi.hoisted(() => vi.fn());
const createMock = vi.hoisted(() => vi.fn());
const findManyMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: {
    gpsTrack: {
      count: (...a: unknown[]) => countMock(...a),
      create: (...a: unknown[]) => createMock(...a),
      findMany: (...a: unknown[]) => findManyMock(...a),
    },
  },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

const premiumMock = vi.hoisted(() => vi.fn());
vi.mock('@/lib/license-guard', () => ({ userHasActivePremium: (...a: unknown[]) => premiumMock(...a) }));

import { GET, POST } from '@/app/api/tracks/route';

const GPX_MIN = `<?xml version="1.0"?><gpx><trk><trkseg>
<trkpt lat="10" lon="10"></trkpt><trkpt lat="10.01" lon="10.01"></trkpt>
</trkseg></trk></gpx>`;

function req(method: 'GET' | 'POST', body?: unknown): NextRequest {
  return new NextRequest('https://palomagest.test/api/tracks', {
    method,
    ...(body === undefined
      ? {}
      : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
  });
}

const TRACK_ROW = {
  id: 'track-1',
  name: 'Suelta Bejucal',
  sourceFormat: 'gpx',
  pointCount: 2,
  distanceM: 1500.5,
  durationSec: null,
  startedAt: null,
  endedAt: null,
  elevationGainM: null,
  contentCompressed: 'H4sIAAAAAAAA',
  contentBytes: 120,
  createdAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  premiumMock.mockResolvedValue(true);
});

describe('/api/tracks — GET (listar)', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await GET(req('GET'));
    expect(res.status).toBe(401);
  });

  it('con sesión → 200 con resumen y SIN contenido comprimido', async () => {
    findManyMock.mockResolvedValue([TRACK_ROW]);
    const res = await GET(req('GET'));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.tracks).toHaveLength(1);
    expect(data.tracks[0].name).toBe('Suelta Bejucal');
    // El contenido comprimido JAMÁS viaja en el listado (select)
    const select = findManyMock.mock.calls[0][0].select;
    expect(Object.keys(select)).not.toContain('contentCompressed');
  });
});

describe('/api/tracks — POST (importar)', () => {
  it('sin sesión → 401', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const res = await POST(req('POST', { name: 'X', format: 'gpx', content: GPX_MIN }));
    expect(res.status).toBe(401);
  });

  it('Free al límite → 402 FREE_LIMIT_REACHED (cuota gpsTrack = 2)', async () => {
    premiumMock.mockResolvedValue(false);
    countMock.mockResolvedValue(2); // límite exacto alcanzado
    const res = await POST(req('POST', { name: 'X', format: 'gpx', content: GPX_MIN }));
    expect(res.status).toBe(402);
    const body = await res.json();
    expect(body.code).toBe('FREE_LIMIT_REACHED');
    expect(body.entity).toBe('gpsTrack');
    expect(body.limit).toBe(2);
    expect(body.current).toBe(2);
  });

  it('validaciones de entrada → 400 (nombre, formato, contenido)', async () => {
    expect((await POST(req('POST', { format: 'gpx', content: GPX_MIN }))).status).toBe(400);
    expect((await POST(req('POST', { name: 'X', format: 'tcx', content: GPX_MIN }))).status).toBe(400);
    expect((await POST(req('POST', { name: 'X', format: 'gpx' }))).status).toBe(400);
    expect((await POST(req('POST', { name: 'X', format: 'gpx', content: '  ' }))).status).toBe(400);
  });

  it('archivo sin puntos → 400 con el mensaje del motor (TrackParseError)', async () => {
    const res = await POST(req('POST', { name: 'Vacia', format: 'gpx', content: '<gpx></gpx>' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('GPX');
  });

  it('import válida → 201 con el resumen y el ORIGINAL comprimido en BD', async () => {
    createMock.mockImplementation(({ data }: { data: Record<string, unknown> }) => ({
      id: 'track-nuevo',
      ...data,
      createdAt: new Date(),
    }));
    const res = await POST(req('POST', { name: 'Suelta Bejucal', format: 'gpx', content: GPX_MIN }));
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.pointCount).toBe(2);
    expect(body.distanceM).toBeGreaterThan(0);

    // La BD recibe el ORIGINAL COMPRIMIDO (gzip+base64), no el XML crudo
    const createArgs = createMock.mock.calls[0][0];
    const compressed = createArgs.data.contentCompressed as string;
    expect(compressed.length).toBeGreaterThan(10);
    expect(compressed).not.toContain('<gpx>');
    expect(createArgs.data.contentBytes).toBeGreaterThan(50);
    expect(createArgs.data.name).toBe('Suelta Bejucal');
    expect(createArgs.data.sourceFormat).toBe('gpx');
  });
});
