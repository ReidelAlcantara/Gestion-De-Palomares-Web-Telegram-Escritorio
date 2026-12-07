// ============================================
// TESTS: src/lib/loft-team.ts — roles del palomar (V5 Fase A, P8-1)
// ============================================
// Contrato de permisos (plan V5 tabla 11 P8-1: «lectura, registro con
// límites, sin bajas ni finanzas») y del anti-replay de códigos:
//   - OWNER: todo
//   - CAREGIVER: leer datos y registrar capturas; NUNCA mutar ni ver finanzas
//   - resolveLoftAccess: sin header → OWNER (v4 intacta); header ajeno
//     sin membresía ACTIVA → 403; sesión muerta → 401
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NextRequest } from 'next/server';

// Mock de db: solo loftMember.findFirst (lo que toca resolveLoftAccess)
const loftMemberFindFirst = vi.hoisted(() => vi.fn());
vi.mock('@/lib/db', () => ({
  db: { loftMember: { findFirst: (...a: unknown[]) => loftMemberFindFirst(...a) } },
}));

const authMock = vi.hoisted(() => ({ extractUserId: vi.fn() }));
vi.mock('@/lib/auth', () => ({ extractUserId: authMock.extractUserId }));

import {
  canCreateCapture,
  canMutateLoftData,
  canReadFinances,
  canReadLoftData,
  generateInviteCode,
  hashInviteCode,
  normalizeInviteCode,
  resolveLoftAccess,
  LOFT_CONTEXT_HEADER,
  INVITE_TTL_DAYS,
  MAX_ACTIVE_INVITES_PER_LOFT,
  MAX_ACTIVE_MEMBERSHIPS_PER_USER,
} from '@/lib/loft-team';
import { LOFT_CONTEXT_HEADER as CLIENT_HEADER } from '@/lib/loft-constants';

function req(headers: Record<string, string> = {}): NextRequest {
  const r = new NextRequest('https://palomagest.test/api/captures');
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}

beforeEach(() => {
  vi.clearAllMocks();
  authMock.extractUserId.mockResolvedValue('user-1');
  loftMemberFindFirst.mockResolvedValue(null);
});

// ============================================
// Matriz de permisos (la letra del plan V5 P8-1)
// ============================================
describe('matriz de permisos del cuidador (P8-1)', () => {
  it('OWNER puede todo', () => {
    expect(canReadLoftData('OWNER')).toBe(true);
    expect(canCreateCapture('OWNER')).toBe(true);
    expect(canMutateLoftData('OWNER')).toBe(true);
    expect(canReadFinances('OWNER')).toBe(true);
  });

  it('CAREGIVER lee datos y registra capturas — pero NUNCA muta ni ve finanzas', () => {
    expect(canReadLoftData('CAREGIVER')).toBe(true);
    expect(canCreateCapture('CAREGIVER')).toBe(true);
    // «sin bajas ni finanzas» — literal del plan:
    expect(canMutateLoftData('CAREGIVER')).toBe(false);
    expect(canReadFinances('CAREGIVER')).toBe(false);
  });
});

// ============================================
// resolveLoftAccess — el guard que decide contra quién se filtra
// ============================================
describe('resolveLoftAccess', () => {
  it('sin header: OWNER sobre su propio palomar (v4 intacta, cero regresión)', async () => {
    const access = await resolveLoftAccess(req());
    expect(access).toEqual({
      ok: true,
      userId: 'user-1',
      actorUserId: 'user-1',
      role: 'OWNER',
    });
    // Sin header NO se consulta la BD (el camino v4 no paga lookup extra)
    expect(loftMemberFindFirst).not.toHaveBeenCalled();
  });

  it('header con el propio userId: OWNER (self-header no activa modo cuidador)', async () => {
    const access = await resolveLoftAccess(req({ [LOFT_CONTEXT_HEADER]: 'user-1' }));
    expect(access.ok).toBe(true);
    if (access.ok) {
      expect(access.role).toBe('OWNER');
      expect(access.userId).toBe('user-1');
    }
  });

  it('sin sesión válida → 401 (idéntico al guard de cada ruta)', async () => {
    authMock.extractUserId.mockResolvedValue(null);
    const access = await resolveLoftAccess(req());
    expect(access).toEqual({ ok: false, status: 401 });
  });

  it('header de otro palomar con membresía ACTIVA → CAREGIVER sobre el dueño', async () => {
    loftMemberFindFirst.mockResolvedValue({ id: 'm-1', loftId: 'owner-9' });
    const access = await resolveLoftAccess(req({ [LOFT_CONTEXT_HEADER]: 'owner-9' }));
    expect(access).toEqual({
      ok: true,
      userId: 'owner-9',
      actorUserId: 'user-1',
      role: 'CAREGIVER',
    });
    // La membresía se valida EN la BD (revocación corta al instante)
    expect(loftMemberFindFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          loftId: 'owner-9',
          memberId: 'user-1',
          status: 'ACTIVE',
        }),
      })
    );
  });

  it('header de otro palomar SIN membresía → 403 (fail-closed, sin revelar existencia)', async () => {
    loftMemberFindFirst.mockResolvedValue(null);
    const access = await resolveLoftAccess(req({ [LOFT_CONTEXT_HEADER]: 'owner-9' }));
    expect(access).toEqual({ ok: false, status: 403 });
  });

  it('membresía REVOCADA → 403 (el dueño corta el acceso al instante)', async () => {
    // findFirst con status ACTIVE no la encuentra (está REVOKED) → null
    loftMemberFindFirst.mockResolvedValue(null);
    const access = await resolveLoftAccess(req({ [LOFT_CONTEXT_HEADER]: 'owner-9' }));
    expect(access).toEqual({ ok: false, status: 403 });
  });

  it('header vacío o basura → modo OWNER (las llamadas v4 nunca se rompen)', async () => {
    const vacio = await resolveLoftAccess(req({ [LOFT_CONTEXT_HEADER]: '' }));
    expect(vacio.ok).toBe(true);
    if (vacio.ok) expect(vacio.role).toBe('OWNER');
  });
});

// ============================================
// Códigos de invitación — generación y hash
// ============================================
describe('códigos de invitación', () => {
  it('la constante del header es LA MISMA en servidor y cliente (contrato único)', () => {
    // loft-team.ts (servidor) reexporta la constante compartida de
    // loft-constants.ts; si alguien bifurca una copia, este test rompe.
    expect(LOFT_CONTEXT_HEADER).toBe(CLIENT_HEADER);
  });

  it('los límites operativos del plan quedan fijados por contrato', () => {
    // Ventana de 7 días y topes de higiene (plan V5 §6.8 P8-1)
    expect(INVITE_TTL_DAYS).toBe(7);
    expect(MAX_ACTIVE_INVITES_PER_LOFT).toBe(5);
    expect(MAX_ACTIVE_MEMBERSHIPS_PER_USER).toBe(5);
  });

  it('generateInviteCode: 8 caracteres del alfabeto sin ambiguos', () => {
    for (let i = 0; i < 50; i++) {
      const code = generateInviteCode();
      expect(code).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);
      // Sin 0/O ni 1/I/L (confusos al leerlos por voz o pantalla)
      expect(code).not.toMatch(/[OIL01]/);
    }
  });

  it('dos generaciones no colisionan en práctica (espacio 51^8)', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) seen.add(generateInviteCode());
    expect(seen.size).toBeGreaterThan(150); // tolerancia estadística alta
  });

  it('normalizeInviteCode: mayúsculas + sin espacios ni guiones', () => {
    expect(normalizeInviteCode(' ab-cd ef ')).toBe('ABCDEF');
    expect(normalizeInviteCode('ABCDEFGH')).toBe('ABCDEFGH');
  });

  it('hashInviteCode: SHA-256 hex estable y sin el código en claro', () => {
    const hash = hashInviteCode('ABCDEFGH');
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(hashInviteCode('ABCDEFGH')); // determinista
    expect(hash).not.toContain('ABCDEFGH'); // nunca el claro
    // Valor conocido (vector SHA-256 de "ABCDEFGH", calculado con
    // python hashlib — no inventado: 9ac2… es el digest real)
    expect(hash).toBe(
      '9ac2197d9258257b1ae8463e4214e4cd0a578bc1517f2415928b91be4283fc48'
    );
  });
});
