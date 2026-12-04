// ============================================
// TESTS — v4.25.0 (auditoría 4.24.0)
// N-03: el tracker de cuota por batch libera el cupo cuando la op
// NO se aplica; N-04: reserva/premium/entidades sin cuota.
// ============================================
import { describe, it, expect } from 'vitest';
import { BatchQuotaTracker, type LiveCounts } from '@/lib/push-quota';
import type { FreeTierEntity } from '@/lib/freemium';

const ENTITY_MAP: Partial<Record<string, FreeTierEntity>> = {
  pigeons: 'pigeon',
  breedings: 'breeding',
  captures: 'capture',
};

function tracker(isPremiumUser: boolean, counts: LiveCounts) {
  return new BatchQuotaTracker(isPremiumUser, counts, ENTITY_MAP);
}

describe('N-03/N-04: BatchQuotaTracker', () => {
  it('reserva cupo en creates de entidad con cuota y suma el conteo vivo', () => {
    const live: LiveCounts = new Map([['pigeon', 7]]);
    const q = tracker(false, live);
    expect(q.reserve({ action: 'create', entity: 'pigeons' })).toBeNull();
    expect(live.get('pigeon')).toBe(8);
  });

  it('rechaza con mensaje cuando el cupo está lleno (y NO consume)', () => {
    const live: LiveCounts = new Map([['pigeon', 8]]);
    const q = tracker(false, live);
    const err = q.reserve({ action: 'create', entity: 'pigeons' });
    expect(err).toContain('Límite del plan Free alcanzado: 8 palomas');
    expect(live.get('pigeon')).toBe(8); // sin cupo fantasma
  });

  it('N-03 (LA corrección): release devuelve el cupo de una op que terminó error/conflict', () => {
    const live: LiveCounts = new Map([['pigeon', 7]]);
    const q = tracker(false, live);
    const op = { action: 'create', entity: 'pigeons' };
    expect(q.reserve(op)).toBeNull(); // 7 → 8 (reservado)
    // La op falla (error de validación): ANTES el 8 quedaba consumido y
    // un create VÁLIDO posterior del mismo batch recibía rechazo falso.
    q.release(op);
    expect(live.get('pigeon')).toBe(7);
    // La op válida posterior ahora pasa (era el bug N-03)
    expect(q.reserve(op)).toBeNull();
  });

  it('release no afecta updates/deletes ni entidades sin cuota (nunca reservaron)', () => {
    const live: LiveCounts = new Map([['capture', 2]]);
    const q = tracker(false, live);
    q.release({ action: 'update', entity: 'captures' });
    q.release({ action: 'delete', entity: 'pigeons' });
    q.release({ action: 'create', entity: 'catalog' });
    expect(live.get('capture')).toBe(2);
  });

  it('ops rechazadas por cupo lleno no llaman release (el route las salta con continue)', () => {
    const live: LiveCounts = new Map([['pigeon', 8]]);
    const q = tracker(false, live);
    expect(q.reserve({ action: 'create', entity: 'pigeons' })).toContain('Límite');
    // El flujo real NO llama release para una op que nunca reservó
    // (continúa al siguiente resultado) — el conteo queda intacto.
    expect(live.get('pigeon')).toBe(8);
  });

  it('Pro: ni reserva ni libera (sin límites)', () => {
    const live: LiveCounts = new Map();
    const q = tracker(true, live);
    expect(q.reserve({ action: 'create', entity: 'pigeons' })).toBeNull();
    expect(live.get('pigeon')).toBeUndefined();
    q.release({ action: 'create', entity: 'pigeons' });
    expect(live.get('pigeon')).toBeUndefined();
  });

  it('entidades sin cuota (catalog/profile) y acciones no-create: libres', () => {
    const live: LiveCounts = new Map();
    const q = tracker(false, live);
    expect(q.reserve({ action: 'create', entity: 'catalog' })).toBeNull();
    expect(q.reserve({ action: 'update', entity: 'pigeons' })).toBeNull();
    expect(q.reserve({ action: 'delete', entity: 'transactions' })).toBeNull();
    expect(live.size).toBe(0);
  });
});
