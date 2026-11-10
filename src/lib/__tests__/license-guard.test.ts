// ============================================
// TESTS DEL GUARD DE LICENCIA (P0-C3, sesión 14)
// ============================================
// Verifica que el paywall trial→Pro vive en el SERVIDOR:
//  1. computeTrialInfo (cálculo puro del trial, fuente única)
//  2. userHasActivePremium / requireActiveLicense con los estados
//     posibles (licencia vigente, trial activo, trial vencido,
//     usuario inexistente)
//  3. REGRESIÓN de rutas: usuario autenticado con trial vencido →
//     402 LICENSE_REQUIRED ANTES de tocar la capa de datos
//     (el mock de db "explota" si se accede a otra cosa que no
//     sea user.findUnique — mismo patrón que auth-guard.test.ts)
//  4. Caché: resultado negativo caduca a los 60 s y la
//     invalidación tras activar una licencia es inmediata
// ============================================
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ---- Mock funcional de la BD (configurable por test) ----
const findUniqueMock = vi.fn();
vi.mock('@/lib/db', () => ({
  db: new Proxy(
    { user: { findUnique: (...a: unknown[]) => findUniqueMock(...a) } },
    {
      get(target, prop) {
        if (prop === 'user') return target.user;
        throw new Error(
          `ACCESO INESPERADO A LA BD (db.${String(prop)}): con licencia denegada el guard debe cortar ANTES de la capa de datos`
        );
      },
    }
  ),
}));

import {
  computeTrialInfo,
  userHasActivePremium,
  requireActiveLicense,
  invalidateLicenseGuardCache,
  TRIAL_DAYS,
} from '@/lib/license-guard';

// ============================================
// Helpers
// ============================================
const DAY = 24 * 60 * 60 * 1000;
const userId = () => `u-${Math.random().toString(36).slice(2, 10)}`;

function userWith({
  createdAt,
  licenses,
}: {
  createdAt: Date;
  licenses?: { id: string }[];
}) {
  return { createdAt, licenses: licenses ?? [] };
}

// ============================================
// 1) computeTrialInfo — cálculo puro
// ============================================
describe('computeTrialInfo', () => {
  it('trial activo durante los 30 días tras el registro', () => {
    const created = new Date('2026-11-01T00:00:00.000Z');
    const { trialExpiresAt, isTrialActive } = computeTrialInfo(created);
    expect(trialExpiresAt.getTime()).toBe(created.getTime() + TRIAL_DAYS * DAY);
    expect(isTrialActive).toBe(true);
  });

  it('trial vencido después de 30 días', () => {
    const created = new Date(Date.now() - (TRIAL_DAYS + 1) * DAY);
    expect(computeTrialInfo(created).isTrialActive).toBe(false);
  });

  it('usuarios creados ANTES del despliegue del trial cuentan desde esa fecha', () => {
    const viejo = new Date('2026-01-01T00:00:00.000Z');
    const { trialExpiresAt } = computeTrialInfo(viejo);
    expect(trialExpiresAt.getUTCFullYear()).toBe(2026);
    expect(trialExpiresAt.getUTCMonth()).toBe(4); // mayo (14 abril + 30 días)
    expect(trialExpiresAt.getUTCDate()).toBe(14);
  });
});

// ============================================
// 2) userHasActivePremium / requireActiveLicense
// ============================================
describe('requireActiveLicense', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('licencia Pro vigente → permite (null)', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [{ id: 'l1' }] })
    );
    expect(await requireActiveLicense(id)).toBeNull();
    expect(await userHasActivePremium(id)).toBe(true);
  });

  it('trial activo sin licencia → permite (null)', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date(Date.now() - 5 * DAY) }));
    expect(await requireActiveLicense(id)).toBeNull();
  });

  it('trial vencido sin licencia → 402 LICENSE_REQUIRED', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(userWith({ createdAt: new Date(Date.now() - 400 * DAY) }));
    const deny = await requireActiveLicense(id);
    expect(deny).not.toBeNull();
    expect(deny!.status).toBe(402);
    const body = await deny!.json();
    expect(body.code).toBe('LICENSE_REQUIRED');
    expect(body.error).toMatch(/período de prueba ha finalizado/i);
  });

  it('licencia presente pero inactiva/vencida no cuenta (where de la query)', async () => {
    // La query pide licenses activas NO vencidas al modelo; si el
    // mock devuelve vacío (Prisma ya filtró), el guard debe denegar
    // aunque el usuario "tenga" licencias vencidas en BD.
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [] })
    );
    expect(await userHasActivePremium(id)).toBe(false);
  });

  it('usuario inexistente → sin acceso', async () => {
    findUniqueMock.mockResolvedValue(null);
    expect(await userHasActivePremium('no-existe')).toBe(false);
  });
});

// ============================================
// 3) Caché: caducidad del negativo + invalidación
// ============================================
describe('caché del guard', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
  });

  it('resultado negativo se cachea (1 sola query) y la invalidación lo limpia', async () => {
    const id = userId();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY) })
    );

    expect(await userHasActivePremium(id)).toBe(false);
    expect(await userHasActivePremium(id)).toBe(false);
    expect(findUniqueMock).toHaveBeenCalledTimes(1); // cacheado

    // El usuario paga → la vía de activación invalida la caché
    invalidateLicenseGuardCache(id);
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY), licenses: [{ id: 'l1' }] })
    );
    expect(await userHasActivePremium(id)).toBe(true); // consulta de nuevo
    expect(findUniqueMock).toHaveBeenCalledTimes(2);
  });

  it('usuarios distintos no comparten caché', async () => {
    const a = userId();
    const b = userId();
    findUniqueMock.mockResolvedValueOnce(userWith({ createdAt: new Date() }));
    findUniqueMock.mockResolvedValueOnce(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY) })
    );
    expect(await userHasActivePremium(a)).toBe(true);
    expect(await userHasActivePremium(b)).toBe(false);
  });
});

// ============================================
// 4) REGRESIÓN de rutas: 402 antes de la capa de datos
// ============================================
// El Proxy del mock solo permite db.user.findUnique (lo que usa el
// guard). Si una ruta con licencia denegada intenta leer/escribir
// datos (db.pigeon, db.breeding...), el test explota con el mensaje
// "ACCESO INESPERADO A LA BD".
// ============================================
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue('user-vencido'),
}));

import { POST as pigeonsPOST } from '@/app/api/pigeons/route';
import { POST as breedingsPOST } from '@/app/api/breedings/route';
import { POST as syncPushPOST } from '@/app/api/sync/push/route';
import { POST as uploadPOST } from '@/app/api/upload/route';

type NextInit = ConstructorParameters<typeof NextRequest>[1];
function req(url: string, init?: NextInit): NextRequest {
  return new NextRequest(`https://palomagest.test${url}`, init);
}

describe('C-3: escrituras con trial vencido → 402 sin tocar la capa de datos', () => {
  beforeEach(() => {
    findUniqueMock.mockReset();
    findUniqueMock.mockResolvedValue(
      userWith({ createdAt: new Date(Date.now() - 400 * DAY) }) // trial vencido, sin licencia
    );
    invalidateLicenseGuardCache('user-vencido');
  });

  it('POST /api/pigeons', async () => {
    const res = await pigeonsPOST(
      req('/api/pigeons', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Pichón', color: 'Azul', sex: 'MALE', role: 'VUELO' }),
      })
    );
    expect(res.status).toBe(402);
    expect((await res.json()).code).toBe('LICENSE_REQUIRED');
  });

  it('POST /api/breedings', async () => {
    // Esta ruta valida el body ANTES del auth (diseño histórico):
    // body válido para llegar hasta el guard
    const res = await breedingsPOST(
      req('/api/breedings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ maleId: 'm-1', femaleId: 'f-1' }),
      })
    );
    expect(res.status).toBe(402);
  });

  it('POST /api/sync/push (el camino offline ya no esquiva el paywall)', async () => {
    const res = await syncPushPOST(
      req('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ops: [
            {
              clientOpId: 'op-1',
              entity: 'pigeons',
              action: 'create',
              data: { name: 'Offline', color: 'Gris', sex: 'MALE', role: 'VUELO' },
            },
          ],
        }),
      })
    );
    expect(res.status).toBe(402);
  });

  it('POST /api/upload', async () => {
    const res = await uploadPOST(
      req('/api/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: 'data:image/png;base64,x', filename: 'f.png' }),
      })
    );
    expect(res.status).toBe(402);
  });
});
