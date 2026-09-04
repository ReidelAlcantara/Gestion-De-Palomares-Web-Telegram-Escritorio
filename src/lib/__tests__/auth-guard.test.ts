// ============================================
// TESTS DE AUTORIZACIÓN - Fase 0 (regresión C1/C2)
// ============================================
// Verifica que TODAS las rutas API que manejan datos de usuario
// rechacen con 401 cualquier petición sin autenticación válida,
// ANTES de tocar la base de datos.
//
// El mock de db es un Proxy que LANZA ERROR si se accede a
// cualquier propiedad: si un guard 401 falla y la lógica llega
// a la BD, el test falla con un mensaje descriptivo (no un 500
// silencioso). Así se prueba el orden real: auth -> datos.
// ============================================
import { describe, it, expect, vi } from 'vitest';
import { NextRequest } from 'next/server';

// La BD "explota" si se accede sin autenticación
vi.mock('@/lib/db', () => ({
  db: new Proxy(
    {},
    {
      get() {
        throw new Error(
          'ACCESO A LA BD SIN AUTENTICACIÓN: el guard 401 de Fase 0 falló en esta ruta'
        );
      },
    }
  ),
}));

// Sin credenciales: extractUserId siempre devuelve null
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue(null),
}));

// ==== Importaciones de rutas (después de los mocks) ====
import { GET as pigeonsGET, POST as pigeonsPOST } from '@/app/api/pigeons/route';
import { GET as pigeonIdGET, PUT as pigeonIdPUT, DELETE as pigeonIdDELETE } from '@/app/api/pigeons/[id]/route';
import { GET as pigeonsEligibleGET } from '@/app/api/pigeons/eligible/route';
import { GET as breedingsGET, POST as breedingsPOST } from '@/app/api/breedings/route';
import { GET as breedingIdGET, PUT as breedingIdPUT, DELETE as breedingIdDELETE } from '@/app/api/breedings/[id]/route';
import { GET as capturesGET } from '@/app/api/captures/route';
import { GET as capturesByPigeonGET } from '@/app/api/captures/by-pigeon/route';
import { GET as transactionsGET } from '@/app/api/transactions/route';
import { GET as transactionsSummaryGET } from '@/app/api/transactions/summary/route';
import { GET as treatmentsGET } from '@/app/api/treatments/route';
import { GET as treatmentsCalendarGET } from '@/app/api/treatments/calendar/route';
import { GET as treatmentIdGET, PUT as treatmentIdPUT, PATCH as treatmentIdPATCH } from '@/app/api/treatments/[id]/route';
import { GET as statisticsGET } from '@/app/api/statistics/route';

// ============================================
// Helpers
// ============================================
// NextRequest espera su propio tipo RequestInit (signal: AbortSignal | undefined,
// no | null como el DOM) — extraerlo del constructor evita el choque de tipos
type NextInit = ConstructorParameters<typeof NextRequest>[1];

function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

const ID_PARAMS = { params: Promise.resolve({ id: '00000000-0000-0000-0000-000000000000' }) };

// ============================================
// 401 en listados (C1: antes devolvían datos de todos)
// ============================================
describe('C1: listados sin token → 401 (sin tocar BD)', () => {
  it('GET /api/pigeons', async () => {
    const res = await pigeonsGET(req('/api/pigeons'));
    expect(res.status).toBe(401);
  });

  it('GET /api/pigeons/eligible?sex=FEMALE', async () => {
    const res = await pigeonsEligibleGET(req('/api/pigeons/eligible?sex=FEMALE'));
    expect(res.status).toBe(401);
  });

  it('GET /api/breedings', async () => {
    const res = await breedingsGET(req('/api/breedings'));
    expect(res.status).toBe(401);
  });

  it('GET /api/captures', async () => {
    const res = await capturesGET(req('/api/captures'));
    expect(res.status).toBe(401);
  });

  it('GET /api/captures/by-pigeon', async () => {
    const res = await capturesByPigeonGET(req('/api/captures/by-pigeon?pigeonId=x'));
    expect(res.status).toBe(401);
  });

  it('GET /api/transactions', async () => {
    const res = await transactionsGET(req('/api/transactions'));
    expect(res.status).toBe(401);
  });

  it('GET /api/transactions/summary', async () => {
    const res = await transactionsSummaryGET(req('/api/transactions/summary'));
    expect(res.status).toBe(401);
  });

  it('GET /api/treatments', async () => {
    const res = await treatmentsGET(req('/api/treatments'));
    expect(res.status).toBe(401);
  });

  it('GET /api/treatments/calendar', async () => {
    const res = await treatmentsCalendarGET(req('/api/treatments/calendar'));
    expect(res.status).toBe(401);
  });

  it('GET /api/statistics', async () => {
    const res = await statisticsGET(req('/api/statistics'));
    expect(res.status).toBe(401);
  });
});

// ============================================
// 401 en creaciones (POST con body válido)
// ============================================
describe('Creaciones sin token → 401', () => {
  it('POST /api/pigeons (body válido)', async () => {
    const res = await pigeonsPOST(
      req('/api/pigeons', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Test', color: 'Azul', sex: 'MALE', role: 'Paloma' }),
      })
    );
    expect(res.status).toBe(401);
  });

  it('POST /api/breedings (body válido)', async () => {
    const res = await breedingsPOST(
      req('/api/breedings', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          maleId: '11111111-1111-1111-1111-111111111111',
          femaleId: '22222222-2222-2222-2222-222222222222',
        }),
      })
    );
    expect(res.status).toBe(401);
  });
});

// ============================================
// 401 en rutas [id] (C2: el guard se bypasseaba con null)
// ============================================
describe('C2: rutas [id] sin token → 401', () => {
  it('GET /api/pigeons/[id]', async () => {
    const res = await pigeonIdGET(req('/api/pigeons/x'), ID_PARAMS);
    expect(res.status).toBe(401);
  });

  it('PUT /api/pigeons/[id]', async () => {
    const res = await pigeonIdPUT(
      req('/api/pigeons/x', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Hack' }),
      }),
      ID_PARAMS
    );
    expect(res.status).toBe(401);
  });

  it('DELETE /api/pigeons/[id]', async () => {
    const res = await pigeonIdDELETE(req('/api/pigeons/x', { method: 'DELETE' }), ID_PARAMS);
    expect(res.status).toBe(401);
  });

  it('GET /api/breedings/[id]', async () => {
    const res = await breedingIdGET(req('/api/breedings/x'), ID_PARAMS);
    expect(res.status).toBe(401);
  });

  it('PUT /api/breedings/[id]', async () => {
    const res = await breedingIdPUT(
      req('/api/breedings/x', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ state: 'INCUBATING' }),
      }),
      ID_PARAMS
    );
    expect(res.status).toBe(401);
  });

  it('DELETE /api/breedings/[id]', async () => {
    const res = await breedingIdDELETE(req('/api/breedings/x', { method: 'DELETE' }), ID_PARAMS);
    expect(res.status).toBe(401);
  });

  it('GET /api/treatments/[id]', async () => {
    const res = await treatmentIdGET(req('/api/treatments/x'), ID_PARAMS);
    expect(res.status).toBe(401);
  });

  it('PUT /api/treatments/[id]', async () => {
    const res = await treatmentIdPUT(
      req('/api/treatments/x', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Hack' }),
      }),
      ID_PARAMS
    );
    expect(res.status).toBe(401);
  });

  it('PATCH /api/treatments/[id]', async () => {
    const res = await treatmentIdPATCH(
      req('/api/treatments/x', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Hack' }),
      }),
      ID_PARAMS
    );
    expect(res.status).toBe(401);
  });
});
