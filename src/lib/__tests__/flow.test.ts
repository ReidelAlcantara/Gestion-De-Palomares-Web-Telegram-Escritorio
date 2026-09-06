// ============================================
// TESTS: Flujo post-registro (v4.0.0)
// needsLoftSetup / postAuthScreen / markLoftSetupDone
// ============================================
import { describe, it, expect, beforeEach } from 'vitest';
import { needsLoftSetup, markLoftSetupDone, postAuthScreen } from '@/lib/flow';

describe('flujo post-registro (cuenta → palomar → wizard)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('cuenta recién creada (sin loftName) necesita configurar el palomar', () => {
    expect(needsLoftSetup({ loftName: null })).toBe(true);
    expect(postAuthScreen({ loftName: null })).toBe('loft-setup');
  });

  it('cuenta con palomar existente va directa al dashboard', () => {
    expect(needsLoftSetup({ loftName: 'Sky Kingdom' })).toBe(false);
    expect(postAuthScreen({ loftName: 'Sky Kingdom' })).toBe('dashboard');
  });

  it('el flag local marca el paso como completado aunque falte loftName', () => {
    markLoftSetupDone();
    expect(needsLoftSetup({ loftName: null })).toBe(false);
    expect(postAuthScreen({ loftName: null })).toBe('dashboard');
  });

  it('usuario indefinido (edge) no bloquea: pide configurar palomar', () => {
    expect(needsLoftSetup(undefined)).toBe(true);
  });

  it('loftName vacío (usuario lo omitió) cuenta como no configurado', () => {
    expect(needsLoftSetup({ loftName: '' })).toBe(true);
  });
});
