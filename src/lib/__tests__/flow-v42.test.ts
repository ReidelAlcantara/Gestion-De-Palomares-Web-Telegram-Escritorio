// ============================================
// TESTS v4.2.0 — flow.ts: flags de onboarding POR USUARIO
// ============================================
// Regresión de la auditoría M3: los flags (loft-setup, wizard) eran
// globales al dispositivo — en un equipo compartido la segunda cuenta
// saltaba el paso 2 y el wizard. Ahora son por userId y se limpian
// en logout (clearOnboardingFlags).
// ============================================
import { describe, it, expect, beforeEach } from 'vitest';
import {
  needsLoftSetup,
  markLoftSetupDone,
  isOnboardingCompleted,
  markOnboardingCompleted,
  clearOnboardingFlags,
  postAuthScreen,
} from '@/lib/flow';

beforeEach(() => {
  localStorage.clear();
});

describe('flags por usuario', () => {
  it('markLoftSetupDone(u1) no marca a u2', () => {
    markLoftSetupDone('user-1');
    expect(needsLoftSetup({ id: 'user-1', loftName: null })).toBe(false);
    expect(needsLoftSetup({ id: 'user-2', loftName: null })).toBe(true);
  });

  it('markOnboardingCompleted(u1) no marca a u2', () => {
    markOnboardingCompleted('user-1');
    expect(isOnboardingCompleted('user-1')).toBe(true);
    expect(isOnboardingCompleted('user-2')).toBe(false);
  });

  it('postAuthScreen respeta el flag por usuario', () => {
    markLoftSetupDone('user-1');
    expect(postAuthScreen({ id: 'user-1', loftName: null })).toBe('dashboard');
    expect(postAuthScreen({ id: 'user-2', loftName: null })).toBe('loft-setup');
  });

  it('sin id (legacy): mantiene el comportamiento previo', () => {
    // Antes de marcar: sin palomar → true (en cualquier variante)
    expect(needsLoftSetup(undefined)).toBe(true);
    expect(needsLoftSetup({ loftName: '' })).toBe(true);
    expect(needsLoftSetup({ loftName: 'Sky Kingdom' })).toBe(false);
    // Tras marcar (legacy sin id): flag global previo respetado
    markLoftSetupDone();
    expect(needsLoftSetup({ loftName: null })).toBe(false);
  });
});

describe('clearOnboardingFlags (logout)', () => {
  it('borra los flags de TODAS las cuentas', () => {
    markLoftSetupDone('user-1');
    markLoftSetupDone('user-2');
    markLoftSetupDone(); // legacy
    markOnboardingCompleted('user-1');

    clearOnboardingFlags();

    expect(needsLoftSetup({ id: 'user-1', loftName: null })).toBe(true);
    expect(needsLoftSetup({ id: 'user-2', loftName: null })).toBe(true);
    expect(isOnboardingCompleted('user-1')).toBe(false);
    expect(localStorage.getItem('palomagest-loft-setup-done')).toBeNull();
  });
});
