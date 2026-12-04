// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0, N-12)
// Fail-closed del secreto de firma de sesiones (validateSessionSecret):
// ausente / placeholder / corto → FATAL en runtime de producción;
// solo warning fuera de producción (build/CI con semillas dummy).
// ============================================
import { describe, it, expect } from 'vitest';
import { validateSessionSecret } from '@/lib/auth';

const STRONG = 'x'.repeat(48); // entropía simulada ≥32 chars

describe('N-12: validateSessionSecret — matriz fail-closed', () => {
  it('secreto fuerte → ok (producción y no producción)', () => {
    expect(validateSessionSecret(STRONG, { isProductionRuntime: true })).toEqual({ ok: true });
    expect(validateSessionSecret(STRONG, { isProductionRuntime: false })).toEqual({ ok: true });
  });

  it('AUSENTE en runtime de producción → fatal (el runtime se niega a firmar)', () => {
    const r = validateSessionSecret(undefined, { isProductionRuntime: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fatal).toBe(true);
  });

  it('PLACEHOLDERS reales de la documentación → fatal en producción (N-12: el de .env.example faltaba)', () => {
    const placeholders = [
      'tu-semilla-secreta-muy-segura-aqui-2025', // docs/DEPLOY.md
      'tu-semilla-secreta-muy-segura', // docs/INSTRUCCIONES-INSTALACION.md
      'tu-semilla-de-licencias-muy-segura-aqui-2025', // .env.example (el que faltaba)
      'changeme',
      'secret',
      'test',
    ];
    for (const p of placeholders) {
      const r = validateSessionSecret(p, { isProductionRuntime: true });
      expect(r.ok, `placeholder ${p} debe ser rechazado`).toBe(false);
      if (!r.ok) expect(r.fatal, `placeholder ${p} debe ser FATAL en runtime`).toBe(true);
    }
  });

  it('corto (<32 chars) → fatal en runtime de producción', () => {
    const r = validateSessionSecret('secreto-corto-123', { isProductionRuntime: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fatal).toBe(true);
  });

  it('fuera de producción (build/CI): débil → NO fatal (el build compila con semillas dummy)', () => {
    const cases = [
      undefined,
      'tu-semilla-de-licencias-muy-segura-aqui-2025',
      'corto',
    ];
    for (const c of cases) {
      const r = validateSessionSecret(c, { isProductionRuntime: false });
      expect(r.ok, `case ${c}`).toBe(false);
      if (!r.ok) expect(r.fatal, `case ${c} no debe ser fatal fuera de producción`).toBe(false);
    }
  });

  it('secreto vacío (cadena "") → tratado como débil, no como válido', () => {
    const r = validateSessionSecret('', { isProductionRuntime: true });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fatal).toBe(true);
  });
});
