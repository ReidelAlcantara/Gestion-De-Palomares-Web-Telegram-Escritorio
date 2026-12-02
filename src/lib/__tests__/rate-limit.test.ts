// ============================================
// TESTS - rate-limit.ts
// Cubre:
// - checkRateLimit(): comportamiento del limitador genérico
// - checkAuthSetupRateLimit(): límite de 5/hora por IP
// - checkLicenseValidateRateLimit(): límite de 10/15min por userId
// - checkUploadRateLimit(): límite de 30/10min por userId
// - getClientIP(): extracción de IP de headers
// (F6: los límites de los códigos de escritorio se retiraron junto
//  con las rutas que los usaban)
// ============================================
import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  checkRateLimit,
  dbCheckRateLimit,
  checkAuthSetupRateLimit,
  checkLicenseValidateRateLimit,
  checkUploadRateLimit,
  getClientIP,
  RATE_LIMIT_MAX_KEYS,
} from '@/lib/rate-limit';

// v4.3.3 (P1-14): los helpers sensibles son ASYNC y persisten en la
// tabla rate_limit_hits (dbCheckRateLimit). Mock de la BD con un
// contador real por key para ejercitar el camino persistente.
// v4.9.0 (PG-14): el camino persistente corre en UNA $transaction con
// advisory lock — el mock expone $transaction (invoca el callback con
// un cliente transaccional) y los raw como no-ops.
const dbHits = vi.hoisted(() => new Map<string, number>());
const dbFailing = vi.hoisted(() => ({ failing: false }));
vi.mock('@/lib/db', () => {
  const raw = async () => 0;
  const rateLimitHit = {
    count: vi.fn(async (args: { where: { key: string } }) => {
      if (dbFailing.failing) throw new Error('BD caída (test)');
      return dbHits.get(args.where.key) ?? 0;
    }),
    create: vi.fn(async (args: { data: { key: string } }) => {
      if (dbFailing.failing) throw new Error('BD caída (test)');
      dbHits.set(args.data.key, (dbHits.get(args.data.key) ?? 0) + 1);
    }),
    deleteMany: vi.fn(async () => { /* limpieza: irrelevante aquí */ }),
  };
  const tx = { rateLimitHit, $executeRaw: raw, $executeRawUnsafe: raw };
  return {
    db: {
      rateLimitHit,
      $executeRaw: raw,
      $executeRawUnsafe: raw,
      $transaction: (fn: (t: typeof tx) => Promise<unknown>) => fn(tx),
    },
  };
});

beforeEach(() => {
  dbHits.clear();
  dbFailing.failing = false;
});

describe('checkRateLimit', () => {
  it('debe permitir la primera request', () => {
    const result = checkRateLimit('test-key-1', 5, 60000);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(4);
  });

  it('debe decrementar el contador en cada request', () => {
    const key = 'test-key-2';
    checkRateLimit(key, 3, 60000);
    checkRateLimit(key, 3, 60000);
    const result = checkRateLimit(key, 3, 60000);
    expect(result.allowed).toBe(true);
    expect(result.remaining).toBe(0);
  });

  it('debe bloquear cuando se excede el límite', () => {
    const key = 'test-key-3';
    for (let i = 0; i < 5; i++) {
      checkRateLimit(key, 5, 60000);
    }
    const result = checkRateLimit(key, 5, 60000);
    expect(result.allowed).toBe(false);
    expect(result.remaining).toBe(0);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe manejar claves independientes', () => {
    checkRateLimit('key-a', 1, 60000);
    const blockedA = checkRateLimit('key-a', 1, 60000);
    const allowedB = checkRateLimit('key-b', 1, 60000);

    expect(blockedA.allowed).toBe(false);
    expect(allowedB.allowed).toBe(true);
  });
});

describe('checkAuthSetupRateLimit (persistido en BD — v4.3.3)', () => {
  it('debe permitir hasta 5 requests por IP', async () => {
    for (let i = 0; i < 5; i++) {
      const result = await checkAuthSetupRateLimit('192.168.1.100');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear la 6ª request', async () => {
    const ip = '192.168.1.101';
    for (let i = 0; i < 5; i++) {
      await checkAuthSetupRateLimit(ip);
    }
    const result = await checkAuthSetupRateLimit(ip);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe aislar por IP', async () => {
    for (let i = 0; i < 5; i++) {
      await checkAuthSetupRateLimit('10.0.0.1');
    }
    const blocked = await checkAuthSetupRateLimit('10.0.0.1');
    const allowed = await checkAuthSetupRateLimit('10.0.0.2');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('checkLicenseValidateRateLimit (persistido en BD — v4.3.3)', () => {
  it('debe permitir hasta 10 intentos por userId', async () => {
    for (let i = 0; i < 10; i++) {
      const result = await checkLicenseValidateRateLimit('user-test-1');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear el 11º intento', async () => {
    const userId = 'user-test-2';
    for (let i = 0; i < 10; i++) {
      await checkLicenseValidateRateLimit(userId);
    }
    const result = await checkLicenseValidateRateLimit(userId);
    expect(result.allowed).toBe(false);
    expect(result.retryAfter).toBeGreaterThan(0);
  });

  it('debe aislar por userId', async () => {
    for (let i = 0; i < 10; i++) {
      await checkLicenseValidateRateLimit('user-test-3');
    }
    const blocked = await checkLicenseValidateRateLimit('user-test-3');
    const allowed = await checkLicenseValidateRateLimit('user-test-4');

    expect(blocked.allowed).toBe(false);
    expect(allowed.allowed).toBe(true);
  });
});

describe('dbCheckRateLimit (v4.3.3 — P1-14)', () => {
  it('cuenta en la BD: registra hits y bloquea al llegar al tope', async () => {
    const key = 'db-test-1';
    for (let i = 0; i < 3; i++) {
      const r = await dbCheckRateLimit(key, 3, 60_000);
      expect(r.allowed).toBe(true);
    }
    expect(dbHits.get(key)).toBe(3);
    const blocked = await dbCheckRateLimit(key, 3, 60_000);
    expect(blocked.allowed).toBe(false);
    // Bloqueado: NO se registra otro hit (el contador no crece de más)
    expect(dbHits.get(key)).toBe(3);
  });

  it('degrada a memoria cuando la BD falla (nunca bloquea de más)', async () => {
    dbFailing.failing = true;
    const key = 'db-test-fallback';
    // La 1ª llamada falla contra la BD → circuit breaker + memoria
    const a = await dbCheckRateLimit(key, 2, 60_000);
    expect(a.allowed).toBe(true);
    // Las siguientes van directas a memoria (circuit breaker abierto)
    const b = await dbCheckRateLimit(key, 2, 60_000);
    expect(b.allowed).toBe(true);
    const c = await dbCheckRateLimit(key, 2, 60_000);
    expect(c.allowed).toBe(false);
    dbFailing.failing = false;
  });
});

describe('checkUploadRateLimit', () => {
  it('debe permitir hasta 30 subidas por userId', () => {
    for (let i = 0; i < 30; i++) {
      const result = checkUploadRateLimit('user-upload-1');
      expect(result.allowed).toBe(true);
    }
  });

  it('debe bloquear la 31ª subida', () => {
    const userId = 'user-upload-2';
    for (let i = 0; i < 30; i++) {
      checkUploadRateLimit(userId);
    }
    const result = checkUploadRateLimit(userId);
    expect(result.allowed).toBe(false);
  });
});

describe('getClientIP', () => {
  it('debe extraer la ÚLTIMA IP de X-Forwarded-For (la que añade el proxy de confianza)', () => {
    // Fase 2: las primeras entradas pueden venir falsificadas por
    // el cliente; Vercel AÑADE la IP real al final de la lista
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1, 70.41.3.18',
      },
    });
    expect(getClientIP(request)).toBe('70.41.3.18');
  });

  it('con una sola entrada (sin falsificación) devuelve esa IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.1');
  });

  it('debe usar X-Real-IP si no hay X-Forwarded-For', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-real-ip': '198.51.100.42',
      },
    });
    expect(getClientIP(request)).toBe('198.51.100.42');
  });

  it('debe retornar "unknown" si no hay headers de IP', () => {
    const request = new Request('https://example.com');
    expect(getClientIP(request)).toBe('unknown');
  });

  it('debe priorizar X-Forwarded-For sobre X-Real-IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.1',
        'x-real-ip': '198.51.100.42',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.1');
  });

  it('debe manejar X-Forwarded-For con una sola IP', () => {
    const request = new Request('https://example.com', {
      headers: {
        'x-forwarded-for': '203.0.113.50',
      },
    });
    expect(getClientIP(request)).toBe('203.0.113.50');
  });
});

// ============================================
// TOPE DURO DEL MAPA (B3, ítem 6, plan fase 4, v4.22.1)
// ============================================
// El riesgo del informe: la limpieza periódica cada 5 min NO acota el
// tamaño ENTRE limpiezas — una ráfaga de IPs únicas podía crecer el
// mapa sin límite. Estos tests prueban el contrato del tope con
// EVIDENCIA CONDUCTUAL (el mapa es privado del módulo):
//   - expulsión: una clave expulsada reinicia su ventana (segunda
//     llamada permitida de nuevo);
//   - supervivencia: una clave NO expulsada mantiene su contador
//     (segunda llamada denegada).
// Corren AL FINAL del archivo a propósito: llenan el mapa compartido
// del módulo con claves cap-test:* y podrían expulsar contadores de
// tests anteriores si se ejecutasen antes (los tests previos usan
// claves distintas y ya terminaron).
// ============================================
describe('Tope duro del rateLimitMap (B3, ítem 6, v4.22.1)', () => {
  const LIVE_WINDOW = 60_000; // ventana viva: no caduca durante el test

  it('el mapa jamás supera el tope: la clave más antigua se expulsa al llenarse', () => {
    // Llenar MÁS claves únicas que el tope (simula la ráfaga de IPs):
    // cada inserción nueva con el mapa lleno expulsa la más antigua.
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS + 2_000; i++) {
      const r = checkRateLimit(`cap-test:${i}`, 1, LIVE_WINDOW);
      expect(r.allowed).toBe(true); // primera llamada de cada clave
    }
    // 'cap-test:0' fue la primera insertada → expulsada por las 2.000
    // últimas. Evidencia conductual de la expulsión: su segunda llamada
    // vuelve a estar PERMITIDA (la ventana se reinició al reinsertarse).
    const evicted = checkRateLimit('cap-test:0', 1, LIVE_WINDOW);
    expect(evicted.allowed).toBe(true);
    // La ÚLTIMA clave sigue en el mapa: su segunda llamada se deniega
    // (el contador de la primera llamada sobrevivió).
    const last = checkRateLimit(`cap-test:${RATE_LIMIT_MAX_KEYS + 1_999}`, 1, LIVE_WINDOW);
    expect(last.allowed).toBe(false);
  });

  it('tope: purga las expiradas ANTES de expulsar vivas', () => {
    // 9.999 claves con ventana de 1 ms (expiran al instante, pero
    // permanecen en el mapa: la limpieza periódica no corre en el test)
    // + 1 clave viva al final del orden de inserción.
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 1; i++) {
      checkRateLimit(`cap-purge:${i}`, 1, 1);
    }
    const live = checkRateLimit('cap-purge:VIVA', 1, LIVE_WINDOW);
    expect(live.allowed).toBe(true);

    // Esta inserción dispara el tope: las 9.999 expiradas se purgan y
    // la clave VIVA NO se expulsa (la purga liberó espacio de sobra).
    checkRateLimit('cap-purge:NUEVA', 1, LIVE_WINDOW);

    // Evidencia conductual: la clave viva MANTIENE su contador (segunda
    // llamada denegada — no fue expulsada por la inserción nueva).
    const liveSecond = checkRateLimit('cap-purge:VIVA', 1, LIVE_WINDOW);
    expect(liveSecond.allowed).toBe(false);
  });

  it('recencia LRU: una clave ACTIVAMENTE usada sobrevive a la expulsión (Codex P2)', () => {
    // Clave A insertada PRIMERA y con el presupuesto agotado (denegada
    // en su segunda llamada — pero ese acceso REFRESCA su recencia).
    checkRateLimit('cap-lru:A', 1, LIVE_WINDOW);
    // Llenar el resto del mapa (A queda como la más antigua por
    // INSERCIÓN, pero la más reciente por USO tras su 2ª llamada).
    for (let i = 0; i < RATE_LIMIT_MAX_KEYS - 1; i++) {
      checkRateLimit(`cap-lru:k${i}`, 1, LIVE_WINDOW);
    }
    const deniedA = checkRateLimit('cap-lru:A', 1, LIVE_WINDOW);
    expect(deniedA.allowed).toBe(false); // presupuesto agotado + recencia refrescada
    // Inserción nueva con el mapa lleno → expulsa la MENOS reciente
    // (cap-lru:k0, la primera de las "relleno"), NO a A.
    checkRateLimit('cap-lru:NUEVA', 1, LIVE_WINDOW);
    // Evidencia conductual: A NO fue expulsada — su contador sobrevive
    // (tercera llamada sigue denegada; si hubiera sido expulsada, la
    // ventana se habría reiniciado y estaría PERMITIDA).
    const thirdA = checkRateLimit('cap-lru:A', 1, LIVE_WINDOW);
    expect(thirdA.allowed).toBe(false);
    // Y la clave expulsada sí reinició su ventana (segunda llamada
    // permitida de nuevo): expulsión = k0, no A.
    const k0second = checkRateLimit('cap-lru:k0', 1, LIVE_WINDOW);
    expect(k0second.allowed).toBe(true);
  });
});
