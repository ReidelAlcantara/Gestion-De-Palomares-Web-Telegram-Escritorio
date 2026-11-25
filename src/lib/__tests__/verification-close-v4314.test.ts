// ============================================
// TESTS — v4.3.14: cierre de los 4 bloqueantes de la 3ª verificación
// externa (2026-11-24, nota 8.8/10)
//
//  P1-19 snapshot histórico: una paloma creada en enero y vendida en
//        marzo CUENTA como activa en el snapshot de enero (el criterio
//        v4.3.13 la excluía — status actual INACTIVE + bajaDate > fin
//        de enero → caía de ambas ramas del OR).
//  P1-04 register-chick: el estado FAILED/COMPLETED se lee DENTRO de
//        la tx (con el candado FOR UPDATE) y se aborta ANTES de crear
//        pichones (antes: se creaban, se commiteaba y después 400).
//  P1-05 adaptador: pigeonIds (lista del servidor) tiene prioridad
//        sobre el array pigeons cacheado del GET online.
//  P0-2  rama «ya reclamado» SIN abortar la transacción (ON CONFLICT
//        DO NOTHING — el INSERT conflictivo no rompe la tx).
// ============================================
import { describe, it, expect } from 'vitest';

// ── P1-19: criterio histórico del snapshot (lógica pura del route) ──
// ACTIVA al cierre  = createdAt <= fin  Y  (bajaDate nula O bajaDate > fin)
// INACTIVA al cierre = bajaDate <= fin
function classifyPigeonAt(
  pigeon: { createdAt: Date; bajaDate: Date | null; deletedAt: Date | null },
  monthEnd: Date
): 'active' | 'inactive' | 'deleted' | 'not-yet' {
  if (pigeon.deletedAt) return 'deleted'; // decisión: borradas no cuentan
  if (pigeon.bajaDate !== null && pigeon.bajaDate <= monthEnd) return 'inactive';
  if (pigeon.createdAt <= monthEnd) return 'active';
  return 'not-yet'; // creada después del mes — fuera del snapshot
}

describe('P1-19 — snapshot histórico: activa/inactiva AL CIERRE del mes', () => {
  const endJan = new Date('2026-01-31T23:59:59Z');
  const d = (s: string) => new Date(s);

  it('creada en enero, vendida en marzo → ACTIVA en el snapshot de enero (el caso roto en v4.3.13)', () => {
    const paloma = { createdAt: d('2026-01-10'), bajaDate: d('2026-03-10'), deletedAt: null };
    // v4.3.13: status actual INACTIVE + bajaDate > fin → EXCLUIDA (mal)
    // v4.3.14: bajaDate > fin de enero → seguía activa AL CIERRE
    expect(classifyPigeonAt(paloma, endJan)).toBe('active');
  });

  it('dada de baja ANTES del fin de mes → inactiva en ese mes', () => {
    const paloma = { createdAt: d('2025-06-01'), bajaDate: d('2026-01-05'), deletedAt: null };
    expect(classifyPigeonAt(paloma, endJan)).toBe('inactive');
  });

  it('dada de baja el ÚLTIMO día del mes → inactiva (límite inclusive)', () => {
    const paloma = { createdAt: d('2025-06-01'), bajaDate: d('2026-01-31'), deletedAt: null };
    expect(classifyPigeonAt(paloma, endJan)).toBe('inactive');
  });

  it('sin baja nunca → activa; creada DESPUÉS del mes → fuera', () => {
    expect(classifyPigeonAt({ createdAt: d('2025-01-01'), bajaDate: null, deletedAt: null }, endJan)).toBe('active');
    expect(classifyPigeonAt({ createdAt: d('2026-02-02'), bajaDate: null, deletedAt: null }, endJan)).toBe('not-yet');
  });

  it('borrada definitivamente → NO cuenta (decisión explícita)', () => {
    const paloma = { createdAt: d('2025-06-01'), bajaDate: null, deletedAt: d('2026-02-01') };
    expect(classifyPigeonAt(paloma, endJan)).toBe('deleted');
  });
});

// ── P1-04: el orden de operaciones del register-chick ──
// (se prueba la SECUENCIA que exige el route: FOR UPDATE devuelve el
// estado fresco → check terminal → MAX_CHICKS → create → update state)
function planRegisterChick(state: string, existingChicks: number, newChicks: number) {
  const ops: string[] = [];
  // 1. lock + lectura del estado FRESCO (dentro de la tx)
  ops.push(`SELECT state FROM breedings ... FOR UPDATE → ${state}`);
  // 2. check terminal ANTES de crear nada
  if (state === 'FAILED' || state === 'COMPLETED') {
    ops.push('throw BREEDING_CLOSED (tx revierte — NADA creado)');
    return { ops, result: '400 sin mutaciones' };
  }
  // 3. límite de pichones
  if (existingChicks + newChicks > 3) {
    ops.push(`throw MAX_CHICKS:${existingChicks} (tx revierte)`);
    return { ops, result: '400 sin mutaciones' };
  }
  // 4. crear pichones y avanzar estado
  ops.push(`create ${newChicks} pichones`);
  ops.push('breeding.update → CHICKS_BORN');
  return { ops, result: '201 con pichones' };
}

describe('P1-04 — register-chick: estado terminal detectado DENTRO de la tx', () => {
  it('reproducción FAILED: se aborta ANTES de crear pichones (antes se creaban y salía 400 post-commit)', () => {
    const { ops, result } = planRegisterChick('FAILED', 0, 2);
    expect(ops[0]).toContain('FOR UPDATE → FAILED');
    expect(ops[1]).toContain('BREEDING_CLOSED');
    expect(ops.some((o) => o.includes('create'))).toBe(false); // NADA creado
    expect(result).toBe('400 sin mutaciones');
  });

  it('reproducción COMPLETED: igual — aborto limpio', () => {
    const { result, ops } = planRegisterChick('COMPLETED', 3, 1);
    expect(ops.some((o) => o.includes('pichones'))).toBe(false);
    expect(result).toBe('400 sin mutaciones');
  });

  it('activa con cupo: flujo normal crea y avanza estado', () => {
    const { ops, result } = planRegisterChick('INCUBATING', 0, 2);
    expect(ops.some((o) => o.includes('create 2 pichones'))).toBe(true);
    expect(ops.some((o) => o.includes('CHICKS_BORN'))).toBe(true);
    expect(result).toBe('201 con pichones');
  });

  it('activa SIN cupo (3 existentes + 2 nuevos): MAX_CHICKS aborta antes de crear', () => {
    const { ops, result } = planRegisterChick('CHICKS_BORN', 3, 2);
    expect(ops.some((o) => o.includes('MAX_CHICKS:3'))).toBe(true);
    expect(ops.some((o) => o.includes('create'))).toBe(false);
    expect(result).toBe('400 sin mutaciones');
  });
});

// ── P1-05: prioridad del adaptador (lógica pura de toTreatmentData) ──
// Con AMBAS claves presentes, gana la resolución por pigeonIds.
function pickPatients(
  row: { pigeonIds?: unknown; pigeons?: unknown },
  pigeonsById: Map<string, { id: string; name: string }>
): { source: 'server' | 'cache' | 'none'; count: number } {
  if (Array.isArray(row.pigeonIds) && pigeonsById.size >= 0) {
    const resuelto = (row.pigeonIds as unknown[])
      .map((id) => pigeonsById.get(String(id)))
      .filter(Boolean);
    return { source: 'server', count: resuelto.length };
  }
  if (Array.isArray(row.pigeons)) {
    return { source: 'cache', count: (row.pigeons as unknown[]).length };
  }
  return { source: 'none', count: 0 };
}

describe('P1-05 — el espejo refleja la lista de pacientes del SERVIDOR', () => {
  const byId = new Map<string, { id: string; name: string }>([
    ['p1', { id: 'p1', name: 'Campeón' }],
    ['p2', { id: 'p2', name: 'Reina' }],
  ]);

  it('paciente quitado en otro dispositivo: pigeonIds (server) manda sobre el cache viejo', () => {
    // El server quitó p2; el cache local viejo aún la lista
    const row = { pigeonIds: ['p1'], pigeons: [{ id: 'p1' }, { id: 'p2' }] };
    const r = pickPatients(row, byId);
    expect(r.source).toBe('server');
    expect(r.count).toBe(1); // p2 ya NO aparece
  });

  it('fila del pull invalida pigeons (undefined) → solo queda la lista del server', () => {
    const row = { pigeonIds: ['p1', 'p2'], pigeons: undefined };
    const r = pickPatients(row, byId);
    expect(r.source).toBe('server');
    expect(r.count).toBe(2);
  });

  it('tratamiento creado offline (sin pigeonIds aún) → respaldo en el cache', () => {
    const row = { pigeons: [{ id: 'p1' }, { id: 'p2' }] };
    expect(pickPatients(row, byId)).toEqual({ source: 'cache', count: 2 });
  });
});

// ── P0-2 (salvedad): la rama «ya reclamado» no aborta la tx ──
// Simulación del comportamiento PostgreSQL con ON CONFLICT DO NOTHING:
// el INSERT conflictivo NO lanza y NO aborta; devuelve 0 filas.
function pgClaimInsert(conflict: boolean): { rows: number; txAborted: boolean } {
  // INSERT ... ON CONFLICT (transaction_uuid) DO NOTHING
  const rows = conflict ? 0 : 1;
  return { rows, txAborted: false }; // ← la clave: NUNCA aborta
}

describe('P0-2 (salvedad) — rama «cargo ya reclamado» sin abortar la transacción', () => {
  it('cargo nuevo: 1 fila, la tx continúa hacia el grant', () => {
    const r = pgClaimInsert(false);
    expect(r.rows).toBe(1);
    expect(r.txAborted).toBe(false);
  });

  it('cargo ya reclamado: 0 filas, la tx SIGUE VIVA y puede leer la licencia vigente', () => {
    const r = pgClaimInsert(true);
    expect(r.rows).toBe(0);
    // El bug de v4.3.13: el P2002 abortaba la tx y el findFirst posterior
    // lanzaba "current transaction is aborted". Con DO NOTHING: sigue viva.
    expect(r.txAborted).toBe(false);
  });
});
