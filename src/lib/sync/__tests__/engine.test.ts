// ============================================
// TESTS DEL MOTOR DE SYNC OFFLINE - v3.8.0
// ============================================
// Cubre la lógica del cliente con un LocalStore falso en memoria:
//   1. syncMutate sin red → outbox + aplicación optimista local
//   2. syncMutate con red → envío único idempotente + versión del servidor
//   3. fullSync: pull aplica filas y tumbas, guarda cursor
//   4. fullSync: cambio de época → wipe + re-pull completo
//   5. pushOutbox: FIFO, conflicto descarta, red caída conserva
// ============================================
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// ---- Mocks de red y plataforma ----
const mockApiFetch = vi.fn();
vi.mock('@/lib/api', () => ({ apiFetch: (...args: unknown[]) => mockApiFetch(...args) }));
const { mockIsOnline } = vi.hoisted(() => ({ mockIsOnline: vi.fn() }));
vi.mock('@/lib/platform', () => ({
  isOnline: () => mockIsOnline(),
  onConnectivityChange: () => () => {},
}));

// ---- Store falso en memoria ----
import type { LocalStore } from '../local-db';
import type { OutboxRow, SyncRow } from '../types';

type Entity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions';

class FakeStore implements LocalStore {
  rows: Record<Entity, Map<string, SyncRow>> = {
    pigeons: new Map(), breedings: new Map(), captures: new Map(),
    treatments: new Map(), transactions: new Map(),
  };
  outboxRows: OutboxRow[] = [];
  private seq = 0;
  meta: Record<string, unknown> = {};

  async list(entity: Entity): Promise<SyncRow[]> { return [...this.rows[entity].values()]; }
  async get(entity: Entity, id: string) { return this.rows[entity].get(id); }
  async put(entity: Entity, rows: SyncRow[]) { for (const r of rows) this.rows[entity].set(r.id, r); }
  async patch(entity: Entity, id: string, changes: Record<string, unknown>) {
    const prev = this.rows[entity].get(id);
    if (prev) this.rows[entity].set(id, { ...prev, ...changes });
    return this.rows[entity].get(id);
  }
  async remove(entity: Entity, id: string) { this.rows[entity].delete(id); }
  async wipe() {
    for (const e of Object.keys(this.rows) as Entity[]) this.rows[e].clear();
    this.outboxRows = [];
    this.meta = {};
  }
  async outboxAdd(op: Omit<OutboxRow, 'seq'>) { this.outboxRows.push({ ...op, seq: ++this.seq }); }
  async outboxAll() { return [...this.outboxRows].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)); }
  async outboxUpdate(op: OutboxRow) {
    const i = this.outboxRows.findIndex((o) => o.clientOpId === op.clientOpId);
    if (i >= 0) this.outboxRows[i] = { ...this.outboxRows[i], attempts: op.attempts };
  }
  async outboxRemove(clientOpIds: string[]) {
    this.outboxRows = this.outboxRows.filter((o) => !clientOpIds.includes(o.clientOpId));
  }
  async metaGet<T = unknown>(key: string): Promise<T | undefined> { return this.meta[key] as T | undefined; }
  async metaSet(key: string, value: unknown) { this.meta[key] = value; }
}

// ---- Módulo bajo test (con store inyectable) ----
import { setLocalStore, syncMutate, fullSync, getCachedRows } from '../engine';

let store: FakeStore;

function okJson(body: unknown) {
  return { ok: true, status: 200, json: async () => body } as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockApiFetch.mockReset();
  mockIsOnline.mockReturnValue(true);
  store = new FakeStore();
  setLocalStore(store);
  localStorage.clear();
  localStorage.setItem('palomagest-web-user', JSON.stringify({ id: 'user-1' }));
});

afterEach(() => {
  vi.restoreAllMocks();
});

// Respuesta estándar de pull sin cambios
function pullBody(overrides: Partial<{ cursor: string; epoch: number; hasMore: boolean; entities: Record<string, SyncRow[]> }> = {}) {
  return {
    cursor: '2026-09-06T10:00:00.000Z',
    epoch: 0,
    hasMore: false,
    entities: { pigeons: [], breedings: [], captures: [], treatments: [], transactions: [] },
    ...overrides,
  };
}

describe('syncMutate', () => {
  it('sin red: aplica local (optimista) y encola en el outbox', async () => {
    mockIsOnline.mockReturnValue(false);

    const result = await syncMutate('pigeons', 'create', {
      data: { name: 'Campeón', color: 'Azul', sex: 'MALE', role: 'CORREDOR' },
    });

    expect(result.queued).toBe(true);
    expect(result.ok).toBe(true);
    // Fila local presente
    const rows = await store.list('pigeons');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Campeón');
    // Outbox con 1 op FIFO
    const ops = await store.outboxAll();
    expect(ops).toHaveLength(1);
    expect(ops[0].entity).toBe('pigeons');
    expect(ops[0].action).toBe('create');
    expect(ops[0].clientOpId).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });

  it('con red: envía por /api/sync/push y adopta la versión del servidor', async () => {
    // El servidor real ecoa la fila con el id de la op del cliente
    mockApiFetch.mockImplementationOnce(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body));
      const op = body.ops[0];
      return okJson({
        results: [{ clientOpId: op.clientOpId, status: 'applied', record: { ...op.data, id: op.id, updatedAt: '2026-09-06T10:00:00.000Z' } }],
        serverTime: '2026-09-06T10:00:00.000Z',
      });
    });

    const result = await syncMutate('pigeons', 'create', {
      data: { name: 'Campeón', color: 'Azul', sex: 'MALE', role: 'CORREDOR' },
    });

    expect(result.queued).toBe(false);
    expect(mockApiFetch).toHaveBeenCalledWith('/api/sync/push', expect.objectContaining({ method: 'POST' }));
    // El outbox queda vacío y la fila local lleva la versión del servidor
    expect(await store.outboxAll()).toHaveLength(0);
    const rows = await store.list('pigeons');
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe('Campeón');
    expect(rows[0].updatedAt).toBe('2026-09-06T10:00:00.000Z');
  });

  it('respuesta conflict: revierte el optimismo local y NO encola', async () => {
    mockApiFetch.mockResolvedValueOnce(
      okJson({ results: [{ clientOpId: 'x', status: 'conflict', error: 'Paloma no encontrada' }], serverTime: 't' })
    );

    const result = await syncMutate('pigeons', 'update', {
      id: 'srv-1',
      data: { name: 'Nuevo nombre' },
    });

    expect(result.ok).toBe(false);
    // Sin fila previa en el espejo: la op no deja rastro local
    expect(await store.list('pigeons')).toHaveLength(0);
    expect(await store.outboxAll()).toHaveLength(0);
  });
});

describe('fullSync (pull)', () => {
  it('aplica filas vivas y elimina tumbas; guarda cursor y época', async () => {
    await store.metaSet('epoch', 0);

    mockApiFetch.mockResolvedValueOnce(
      okJson(
        pullBody({
          cursor: '2026-09-06T12:00:00.000Z',
          epoch: 0,
          entities: {
            pigeons: [
              { id: 'p1', name: 'A', updatedAt: '2026-09-06T11:00:00.000Z' },
              { id: 'p2', name: 'B', updatedAt: '2026-09-06T12:00:00.000Z', deletedAt: '2026-09-06T12:00:00.000Z' },
            ],
            breedings: [], captures: [], treatments: [], transactions: [],
          },
        })
      )
    );
    // push (outbox vacío, sin fetch) + re-pull (sin cambios, mismo cursor)
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody({ cursor: '2026-09-06T12:00:00.000Z' })));

    await fullSync();

    const rows = await store.list('pigeons');
    expect(rows.map((r) => r.id)).toEqual(['p1']); // p2 = tumba → eliminada
    expect(await store.metaGet('cursor')).toBe('2026-09-06T12:00:00.000Z');
    expect(await store.metaGet('epoch')).toBe(0);
  });

  it('cambio de época: limpia el espejo y re-pulla desde cero', async () => {
    // Estado local previo (usuario antiguo con datos)
    await store.put('pigeons', [{ id: 'old-1', name: 'Vieja', updatedAt: '2026-09-01T00:00:00.000Z' }]);
    await store.metaSet('epoch', 0);
    await store.metaSet('cursor', '2026-09-01T00:00:00.000Z');
    await store.metaSet('userKey', 'user-1');

    // Primer pull: época distinta → el motor debe re-pull completo
    mockApiFetch.mockResolvedValueOnce(
      okJson(pullBody({ epoch: 7, cursor: '2026-09-06T13:00:00.000Z' }))
    );
    mockApiFetch.mockResolvedValueOnce(
      okJson(
        pullBody({
          epoch: 7,
          cursor: '2026-09-06T13:00:00.000Z',
          entities: { pigeons: [{ id: 'new-1', name: 'Nueva', updatedAt: '2026-09-06T13:00:00.000Z' }], breedings: [], captures: [], treatments: [], transactions: [] },
        })
      )
    );
    // push vacío + re-pull
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody({ epoch: 7 })));
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody({ epoch: 7 })));

    await fullSync();

    const rows = await store.list('pigeons');
    expect(rows.map((r) => r.id)).toEqual(['new-1']); // vieja data fuera
    expect(await store.metaGet('epoch')).toBe(7);
  });

  it('cambio de usuario local: wipe antes de sincronizar', async () => {
    await store.put('pigeons', [{ id: 'u1-pigeon', name: 'Del otro usuario', updatedAt: '2026-09-01T00:00:00.000Z' }]);
    await store.metaSet('userKey', 'user-otro');

    // Login actual es user-1 (localStorage del beforeEach)
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));

    await fullSync();

    expect(await store.list('pigeons')).toHaveLength(0); // wiped
    expect(await store.metaGet('userKey')).toBe('user-1');
  });
});

describe('fullSync (push del outbox)', () => {
  it('FIFO: aplica y vacía el outbox; conflicto descarta la op', async () => {
    // 3 ops encoladas
    await store.outboxAdd({ clientOpId: 'op-1', entity: 'pigeons', action: 'create', id: 'p1', data: { name: 'Uno' }, enqueuedAt: 1, attempts: 0 });
    await store.outboxAdd({ clientOpId: 'op-2', entity: 'pigeons', action: 'create', id: 'p2', data: { name: 'Dos' }, enqueuedAt: 2, attempts: 0 });
    await store.outboxAdd({ clientOpId: 'op-3', entity: 'captures', action: 'create', id: 'c1', data: { capturedName: 'Cap' }, enqueuedAt: 3, attempts: 0 });

    // Pull inicial sin cambios
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));
    // Push: responde las 3 ops
    mockApiFetch.mockImplementationOnce(async (url: string) => {
      expect(url).toBe('/api/sync/push');
      return okJson({
        results: [
          { clientOpId: 'op-1', status: 'applied', record: { id: 'p1', name: 'Uno', updatedAt: '2026-09-06T10:00:00.000Z' } },
          { clientOpId: 'op-2', status: 'conflict', error: 'x' },
          { clientOpId: 'op-3', status: 'applied', record: { id: 'c1', capturedName: 'Cap', updatedAt: '2026-09-06T10:00:00.000Z' } },
        ],
        serverTime: 't',
      });
    });
    // Re-pull final
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));

    await fullSync();

    // op-1 y op-3 aplicadas; op-2 conflicto descartada → outbox vacío
    expect(await store.outboxAll()).toHaveLength(0);
    expect((await store.list('pigeons')).map((r) => r.id)).toEqual(['p1']);
    expect((await store.list('captures')).map((r) => r.id)).toEqual(['c1']);
  });

  it('push fallido por red: las ops permanecen en el outbox', async () => {
    await store.outboxAdd({ clientOpId: 'op-1', entity: 'pigeons', action: 'create', id: 'p1', data: { name: 'Uno' }, enqueuedAt: 1, attempts: 0 });

    mockApiFetch.mockResolvedValueOnce(okJson(pullBody())); // pull OK
    mockApiFetch.mockRejectedValueOnce(new TypeError('fetch failed')); // push sin red
    // fullSync continúa tras el error de push (re-pull): la red "vuelve"
    mockApiFetch.mockResolvedValueOnce(okJson(pullBody()));

    await fullSync();

    expect(await store.outboxAll()).toHaveLength(1); // conservada para reintento
  });
});

describe('ops compuestas offline (v3.9.0: Tratamientos/Reproducción/CompraVenta)', () => {
  it('venta de paloma offline: baja + transacción encoladas en orden FIFO', async () => {
    mockIsOnline.mockReturnValue(false);
    // Estado previo: la paloma vive en el espejo (de un pull anterior)
    await store.put('pigeons', [{ id: 'srv-1', name: 'Vendible', color: 'Azul', sex: 'MALE', role: 'CORREDOR', status: 'ACTIVE', updatedAt: '2026-09-01T00:00:00.000Z' }]);

    // 1ª op: baja por venta (paridad REST: INACTIVE + bajaType SALE)
    const baja = await syncMutate('pigeons', 'update', {
      id: 'srv-1',
      data: { status: 'INACTIVE', bajaType: 'SALE', bajaDate: new Date().toISOString(), bajaReason: 'Venta registrada' },
    });
    expect(baja.queued).toBe(true);

    // 2ª op: la transacción que referencia la paloma
    const tx = await syncMutate('transactions', 'create', {
      data: { type: 'SALE', itemType: 'PIGEON', pigeonId: 'srv-1', value: 120 },
    });
    expect(tx.queued).toBe(true);

    // FIFO estricto: baja ANTES que la transacción (integridad referencial)
    const ops = await store.outboxAll();
    expect(ops.map((o) => o.entity)).toEqual(['pigeons', 'transactions']);
    expect(ops[0].action).toBe('update');
    expect(ops[1].data?.pigeonId).toBe('srv-1');

    // Optimismo local: la paloma quedó INACTIVE en el espejo
    const pigeon = await store.get('pigeons', 'srv-1');
    expect(pigeon?.status).toBe('INACTIVE');
  });

  it('registro de pichón offline: paloma nueva + avance de estado en orden FIFO', async () => {
    mockIsOnline.mockReturnValue(false);

    const chick = await syncMutate('pigeons', 'create', {
      id: 'chick-1',
      data: { name: 'Pichón 01', color: 'Sin definir', sex: 'UNDEFINED', role: 'CHICK', birthDate: new Date().toISOString(), birthBreedingId: 'b-1', motherId: 'f-1', fatherId: 'm-1' },
    });
    expect(chick.queued).toBe(true);

    const state = await syncMutate('breedings', 'update', {
      id: 'b-1',
      data: { state: 'CHICKS_BORN' },
    });
    expect(state.queued).toBe(true);

    const ops = await store.outboxAll();
    expect(ops.map((o) => o.entity)).toEqual(['pigeons', 'breedings']);
    expect(ops[0].data?.birthBreedingId).toBe('b-1');

    // Optimismo local: el pichón ya está en el espejo de palomas
    const row = await store.get('pigeons', 'chick-1');
    expect(row?.role).toBe('CHICK');
    expect(row?.birthBreedingId).toBe('b-1');
  });
});

describe('edición y borrado de capturas offline (v3.10.0)', () => {
  it('editar captura offline: optimistic patch en el espejo + op update en outbox (sin capturerPigeonId)', async () => {
    mockIsOnline.mockReturnValue(false);
    // Estado previo: captura viva en el espejo (de un pull anterior)
    await store.put('captures', [{
      id: 'cap-1', capturerPigeonId: 'srv-1', capturedName: 'La Zurita', capturedColor: 'Azul',
      capturedSex: 'FEMALE', captureDate: '2026-08-20T00:00:00.000Z',
      ringNumber: null, capturedBreed: null, captureTime: '10:30',
      weatherConditions: null, observations: null,
      deletedAt: null, updatedAt: '2026-09-01T00:00:00.000Z',
    }]);

    const result = await syncMutate('captures', 'update', {
      id: 'cap-1',
      data: {
        capturedName: 'La Zurita II',
        capturedColor: 'Gris',
        captureDate: '2026-08-21T00:00:00.000Z',
        observations: 'Edición en campo sin datos',
      },
    });
    expect(result.queued).toBe(true);

    // Optimismo local: el espejo ya refleja la edición
    const row = await store.get('captures', 'cap-1');
    expect(row?.capturedName).toBe('La Zurita II');
    expect(row?.capturedColor).toBe('Gris');
    expect(row?.observations).toBe('Edición en campo sin datos');

    // La op quedó en el outbox (FIFO) con los datos de edición
    const ops = await store.outboxAll();
    expect(ops).toHaveLength(1);
    expect(ops[0].entity).toBe('captures');
    expect(ops[0].action).toBe('update');
    expect(ops[0].id).toBe('cap-1');
    expect(ops[0].data?.capturedName).toBe('La Zurita II');
    // La paloma captora NO viaja en el update (regla REST: no se reasigna)
    expect(ops[0].data?.capturerPigeonId).toBeUndefined();
  });

  it('borrar captura offline: tumba local + op delete en outbox; getCachedRows la excluye', async () => {
    mockIsOnline.mockReturnValue(false);
    await store.put('captures', [{
      id: 'cap-2', capturerPigeonId: 'srv-1', capturedName: 'Ajena', capturedColor: 'Negro',
      capturedSex: 'MALE', captureDate: '2026-08-01T00:00:00.000Z',
      deletedAt: null, updatedAt: '2026-09-01T00:00:00.000Z',
    }]);

    const result = await syncMutate('captures', 'delete', { id: 'cap-2' });
    expect(result.queued).toBe(true);

    // Semántica del engine: hard-remove local (la fila desaparece ya de
    // las lecturas); la TUMBA vive en el servidor y llega a otros
    // dispositivos por el pull delta
    const row = await store.get('captures', 'cap-2');
    expect(row).toBeUndefined();

    // Las lecturas cache-first la excluyen
    const live = await getCachedRows('captures');
    expect(live.find((c) => c.id === 'cap-2')).toBeUndefined();

    // La op delete quedó en el outbox
    const ops = await store.outboxAll();
    expect(ops).toHaveLength(1);
    expect(ops[0].entity).toBe('captures');
    expect(ops[0].action).toBe('delete');
    expect(ops[0].id).toBe('cap-2');
  });
});
