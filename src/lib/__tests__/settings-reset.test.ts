// ============================================
// Tests v4.3.10: «Borrar Todo el Palomar» conserva cuenta, licencia y trial
// ============================================
// El diseño (indicación del dueño):
//   - El usuario SOBREVIVE (re-login por telegramId/qvaPayUuid/Google).
//   - Las licencias NO se borran (premium activa conserva vencimiento).
//   - El trial transcurrido sobrevive (vive en user.createdAt).
//   - Los datos del palomar SÍ se borran.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

// ==== Mocks del guard y de la auth (patrón license-guard-routes.test) ====
vi.mock('@/lib/license-guard', () => ({
  requireActiveLicense: vi.fn().mockResolvedValue(null), // con acceso
}));
vi.mock('@/lib/auth', () => ({
  extractUserId: vi.fn().mockResolvedValue('user-reset-1'),
}));

// v4.9.0 (PG-25): el reset exige step-up con código de un solo uso —
// se mockea el verificador (la persistencia del challenge tiene sus
// propios tests de contrato en export-stepup) para probar el flujo
// del BORRADO en sí.
const stepUpMock = vi.hoisted(() => ({ verifyStepUpCode: vi.fn() }));
vi.mock('@/lib/export-stepup', () => ({
  verifyStepUpCode: stepUpMock.verifyStepUpCode,
}));

// ==== Capturador de la transacción: ve TODO lo que el reset pide ====
const txCalls: { model: string; op: string; args: unknown }[] = [];
const tx = new Proxy(
  {},
  {
    get: (_t, model: string) => {
      if (model === '$transaction') {
        return async (fn: (tx: unknown) => Promise<void>) => {
          await fn(tx);
          return;
        };
      }
      return new Proxy(
        {},
        {
          get: (_m, op: string) => {
            return (args: unknown) => {
              txCalls.push({ model: String(model), op: String(op), args });
              return Promise.resolve({ count: 1 });
            };
          },
        }
      );
    },
  }
) as unknown as typeof import('@/lib/db').db;

vi.mock('@/lib/db', () => ({
  db: {
    user: {
      findUnique: vi.fn().mockResolvedValue({
        id: 'user-reset-1',
        username: 'Dueño',
        createdAt: new Date('2026-10-01T00:00:00.000Z'),
        loftName: 'Palomar Viejo',
      }),
    },
    get $transaction() {
      return (tx as { $transaction: unknown }).$transaction as unknown;
    },
  },
}));

import { POST as resetPOST } from '@/app/api/settings/reset/route';

function jsonReq(body?: unknown): NextRequest {
  return new NextRequest('http://localhost/api/settings/reset', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });
}

function calls(model: string) {
  return txCalls.filter((c) => c.model === model);
}

beforeEach(() => {
  txCalls.length = 0;
  stepUpMock.verifyStepUpCode.mockReset();
  stepUpMock.verifyStepUpCode.mockResolvedValue({ ok: true });
});

describe('v4.3.10 — reset: cuenta, licencia y trial sobreviven; datos no', () => {
  it('el usuario NO se borra: se hace update del perfil, nunca delete', async () => {
    const res = await resetPOST(jsonReq({ confirm: 'RESET', code: '123456' }));
    expect(res.status).toBe(200);

    // user.delete JAMÁS; user.update SÍ (perfil del palomar a null)
    expect(calls('user').filter((c) => c.op === 'delete')).toHaveLength(0);
    const upd = calls('user').filter((c) => c.op === 'update');
    expect(upd).toHaveLength(1);
    expect((upd[0].args as { data: Record<string, unknown> }).data).toMatchObject({
      loftName: null,
      loftPhoto: null,
      location: null,
      tipsCompleted: false,
    });
  });

  it('las licencias NO se borran (deleteMany sobre license: cero)', async () => {
    await resetPOST(jsonReq({ confirm: 'RESET', code: '123456' }));
    expect(calls('license')).toHaveLength(0);
  });

  it('los datos del palomar SÍ se borran (palomas, crías, capturas…)', async () => {
    const res = await resetPOST(jsonReq({ confirm: 'RESET', code: '123456' }));
    expect(res.status).toBe(200);

    for (const model of [
      'pigeon',
      'breeding',
      'capture',
      'transaction',
      'treatment',
      'treatmentPigeon',
      'treatmentPlan',
      'pigeonProfileHistory',
      'notification',
      'configurableList',
      'monthlyStatistics',
      'licenseRequest',
      'syncState',
      'syncOpLog',
    ]) {
      expect(calls(model).length).toBeGreaterThanOrEqual(1);
    }
    // todas las ops de datos son deleteMany (nada de create/update de datos)
    for (const c of txCalls) {
      if (c.model !== 'user') expect(c.op).toBe('deleteMany');
    }
  });

  it('sin confirm RESET → 400 y sin tocar la BD', async () => {
    txCalls.length = 0;
    const res = await resetPOST(jsonReq({ confirm: 'no', code: '123456' }));
    expect(res.status).toBe(400);
    expect(txCalls).toHaveLength(0);
  });

  it('v4.9.0 (PG-25): sin código de un solo uso → 401 STEP_UP_REQUIRED sin tocar la BD', async () => {
    txCalls.length = 0;
    const res = await resetPOST(jsonReq({ confirm: 'RESET' }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.code).toBe('STEP_UP_REQUIRED');
    expect(txCalls).toHaveLength(0);
    expect(stepUpMock.verifyStepUpCode).not.toHaveBeenCalled();
  });

  it('v4.9.0 (PG-25): código inválido/caducado → 400 con motivo y SIN borrar nada', async () => {
    txCalls.length = 0;
    stepUpMock.verifyStepUpCode.mockResolvedValue({ ok: false, reason: 'mismatch' });
    const res = await resetPOST(jsonReq({ confirm: 'RESET', code: '000000' }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.code).toBe('STEP_UP_MISMATCH');
    expect(txCalls).toHaveLength(0);
  });

  it('respuesta: informa conservación de cuenta y licencia', async () => {
    const res = await resetPOST(jsonReq({ confirm: 'RESET', code: '123456' }));
    const body = await res.json();
    expect(body.message).toMatch(/cuenta y tu licencia/i);
    expect(body.resetUser).toBe('Dueño');
  });
});
