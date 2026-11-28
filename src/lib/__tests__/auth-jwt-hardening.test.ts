// ============================================
// TESTS DE ENDURECIMIENTO DE JWT (PG-07 + PG-08)
// Auditoría 2026-11-28 — v4.9.0
// ============================================
// Matriz de aceptación de la auditoría (sección 8):
//   «JWT sin exp, exp string o expirado → 401/rechazo»
// Además: contrato estricto de claims (iat, userId, tv, alg).
// ============================================
import { describe, it, expect, beforeAll } from 'vitest';
import { createHmac } from 'crypto';

// La módulo bajo test exige secreto al importar
process.env.LICENSE_SECRET_SEED = process.env.LICENSE_SECRET_SEED || 'test-secret-palomagest-auditoria-2026';
process.env.AUTH_JWT_SECRET = ''; // ausente → degrada a LICENSE_SECRET_SEED

import { createJWT, verifyJWT } from '@/lib/auth';

const SECRET = process.env.LICENSE_SECRET_SEED as string;

/** Firma manualmente un JWT con payload/header arbitrarios (bypass de createJWT). */
function craftJWT(header: unknown, payload: unknown): string {
  const h = Buffer.from(JSON.stringify(header)).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
  return `${h}.${p}.${sig}`;
}

const NOW = Math.floor(Date.now() / 1000);
const VALID = { alg: 'HS256', typ: 'JWT' };

describe('PG-07: verifyJWT exige el contrato completo de claims', () => {
  it('token válido emitido por createJWT verifica', () => {
    const token = createJWT({ userId: 'user-a', tv: 0 }, 1);
    const payload = verifyJWT(token);
    expect(payload).not.toBeNull();
    expect(payload?.userId).toBe('user-a');
  });

  it('SIN exp (correctamente firmado) → RECHAZADO', () => {
    const token = craftJWT(VALID, { userId: 'user-a', iat: NOW });
    expect(verifyJWT(token)).toBeNull();
  });

  it('exp como STRING → RECHAZADO', () => {
    const token = craftJWT(VALID, { userId: 'user-a', exp: String(NOW + 3600) });
    expect(verifyJWT(token)).toBeNull();
  });

  it('exp null / Infinity / NaN / 0 → RECHAZADO', () => {
    expect(verifyJWT(craftJWT(VALID, { userId: 'u', exp: null }))).toBeNull();
    expect(verifyJWT(craftJWT(VALID, { userId: 'u', exp: Infinity }))).toBeNull();
    expect(verifyJWT(craftJWT(VALID, { userId: 'u', exp: NaN }))).toBeNull();
    expect(verifyJWT(craftJWT(VALID, { userId: 'u', exp: 0 }))).toBeNull();
  });

  it('exp EXPIRADO → RECHAZADO', () => {
    const token = craftJWT(VALID, { userId: 'user-a', exp: NOW - 10 });
    expect(verifyJWT(token)).toBeNull();
  });

  it('exp fraccionario (no entero) → RECHAZADO', () => {
    const token = craftJWT(VALID, { userId: 'user-a', exp: NOW + 3600.5 });
    expect(verifyJWT(token)).toBeNull();
  });

  it('iat como string → RECHAZADO (si viene, debe ser entero)', () => {
    const token = craftJWT(VALID, { userId: 'user-a', exp: NOW + 3600, iat: String(NOW) });
    expect(verifyJWT(token)).toBeNull();
  });

  it('userId ausente / vacío / numérico → RECHAZADO', () => {
    expect(verifyJWT(craftJWT(VALID, { exp: NOW + 3600 }))).toBeNull();
    expect(verifyJWT(craftJWT(VALID, { userId: '', exp: NOW + 3600 }))).toBeNull();
    expect(verifyJWT(craftJWT(VALID, { userId: 123, exp: NOW + 3600 }))).toBeNull();
  });

  it('tv como string → RECHAZADO (si viene, debe ser número)', () => {
    const token = craftJWT(VALID, { userId: 'user-a', exp: NOW + 3600, tv: '0' });
    expect(verifyJWT(token)).toBeNull();
  });

  it('header con alg distinto de HS256 → RECHAZADO', () => {
    const token = craftJWT({ alg: 'none', typ: 'JWT' }, { userId: 'user-a', exp: NOW + 3600 });
    expect(verifyJWT(token)).toBeNull();
  });

  it('payload malformado (no JSON / array) → RECHAZADO', () => {
    const notJson = (() => {
      const h = Buffer.from(JSON.stringify(VALID)).toString('base64url');
      const p = Buffer.from('esto no es json{{{').toString('base64url');
      const sig = createHmac('sha256', SECRET).update(`${h}.${p}`).digest('base64url');
      return `${h}.${p}.${sig}`;
    })();
    expect(verifyJWT(notJson)).toBeNull();

    const asArray = craftJWT(VALID, ['array', 'payload']);
    expect(verifyJWT(asArray)).toBeNull();
  });

  it('firma incorrecta → RECHAZADO', () => {
    const token = createJWT({ userId: 'user-a' }, 1);
    const [h, p] = token.split('.');
    expect(verifyJWT(`${h}.${p}.firma-falsa-totalmente-invalida`)).toBeNull();
  });
});

describe('PG-08: secreto de sesión separable del de licencias', () => {
  it('createJWT/verifyJWT operan con la semilla configurada (fallback documentado)', () => {
    // Con AUTH_JWT_SECRET ausente, el módulo usa LICENSE_SECRET_SEED:
    // migración suave — las sesiones existentes no se cortan.
    const token = createJWT({ userId: 'user-migracion' }, 1);
    expect(verifyJWT(token)?.userId).toBe('user-migracion');
  });
});
