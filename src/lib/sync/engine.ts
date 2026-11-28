// ============================================
// SYNC OFFLINE (cliente) - Motor de sincronización
// ============================================
// Ciclo bidireccional (pull → push FIFO → eventos):
//   - fullSync(): pull delta (cursor por updatedAt, tumbas incluidas) +
//     push del outbox en orden FIFO + evento 'palomagest-synced'.
//   - syncMutate(): ÚNICO camino de mutación de las entidades sincronizadas:
//     aplica local (optimista) y envía por /api/sync/push; si no hay red
//     (o falla) la operación queda en el outbox y se envía al reconectar.
//     Un solo camino online/offline = sin bifurcaciones inconsistentes.
//
// Disparadores (los registra SyncProvider): arranque, reconexión,
// visibilidad/foreground (Capacitor), intervalo de 5 min y evento manual
// 'palomagest-sync-now'.
//
// Invariantes:
//   - Idempotencia: clientOpId único por operación (el servidor deduplica).
//   - Orden: el outbox se procesa FIFO (las referencias entre entidades
//     creadas offline se respetan).
//   - Propiedad: las ops nunca cruzan usuarios (el servidor lo verifica).
//   - 401 (revocación/expiración): el outbox NO se purga — se conserva y
//     se reintenta tras re-login.
// ============================================
import { apiFetch } from '@/lib/api';
import { isOnline, onConnectivityChange } from '@/lib/platform';
import { DexieStore, type LocalStore } from './local-db';
import { setSyncStatus } from './store';
import { genId, PROFILE_LOCAL_ID, SYNC_ENTITIES, type DeadLetterRow, type OutboxRow, type PullResponse, type PushResponse, type SyncEntity, type SyncRow } from './types';
import { catalogListTypeToShort } from '@/lib/catalog-lists';

// Store inyectable (tests) — por defecto Dexie/IndexedDB
let store: LocalStore = new DexieStore();

export function setLocalStore(s: LocalStore): void {
  store = s;
}

/** Acceso al store inyectado (módulos satélite: catálogo, caché global). */
export function getSyncStore(): LocalStore {
  return store;
}

// Resultado de una mutación desde una pantalla
export interface SyncMutateResult {
  ok: boolean;
  queued: boolean; // true: quedó en el outbox (offline)
  record?: SyncRow;
  error?: string;
}

// ============================================
// Identidad local: la BD local es por usuario (wipe al cambiar de cuenta)
// ============================================
export function resolveUserKey(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const raw = localStorage.getItem('palomagest-web-user');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.id) return String(parsed.id);
    }
  } catch {
    /* JSON corrupto: caer al siguiente método */
  }
  const tg = (window as unknown as { Telegram?: { WebApp?: { initDataUnsafe?: { user?: { id?: number } } } } })
    .Telegram?.WebApp?.initDataUnsafe?.user?.id;
  if (tg) return `tg-${tg}`;
  return 'anon';
}

async function refreshPending(): Promise<void> {
  const [ops, dead] = await Promise.all([store.outboxAll(), store.dlqAll()]);
  setSyncStatus({ pending: ops.length, failed: dead.length });
}

// ============================================
// PULL: delta desde el cursor (tumbas incluidas)
// ============================================
/**
 * v4.2.0 (auditoría A-2): el pull trae la FILA cruda del servidor —
 * los tratamientos sin pacientes (el pull no incluye treatmentPigeons).
 * Al reemplazar la fila completa se destruía el enriquecimiento local
 * (pigeons/pigeonIds/pigeonCount cacheado del GET REST o del alta
 * offline) → el detalle mostraba "0 pacientes" hasta el próximo GET.
 * Solución: merge — las claves del server mandan; las claves solo
 * locales (enriquecimiento) se conservan.
 */
async function mergedPut(entity: SyncEntity, rows: SyncRow[]): Promise<void> {
  if (entity !== 'treatments') {
    await store.put(entity, rows);
    return;
  }
  const merged: SyncRow[] = [];
  for (const r of rows) {
    const prev = r.id ? await store.get(entity, r.id) : undefined;
    merged.push(prev ? { ...prev, ...r } : r);
  }
  await store.put(entity, merged);
}

async function applyPullBatch(data: PullResponse): Promise<void> {
  for (const entity of SYNC_ENTITIES) {
    const rows = data.entities?.[entity] ?? [];
    const alive = rows.filter((r) => !r.deletedAt);
    if (alive.length > 0) await mergedPut(entity, alive);
    for (const dead of rows) {
      if (dead.deletedAt && dead.id) await store.remove(entity, dead.id);
    }
  }

  // Catálogo (Fase C1): reemplazo del espejo. El server manda la lista
  // COMPLETA (sin delta/tumbas — los ítems son decenas); los ítems locales
  // que ya no están en el server se eliminan (borrados hechos desde
  // cualquier dispositivo o vía REST), EXCEPTO los que tienen una op
  // create pendiente en el outbox (aún no aplicada — el server no los
  // conoce todavía).
  const rawCatalog = data.entities?.catalog;
  if (rawCatalog) {
    const pendingOps = await store.outboxAll();
    // v4.2.0 (auditoría M-3): un ítem con delete PENDIENTE en el outbox
    // no debe "revivir" en el espejo si el pull (que corre antes del
    // push) trae la lista completa con él todavía dentro
    const pendingDeletes = pendingOps
      .filter((o) => o.entity === 'catalog' && o.action === 'delete' && o.data)
      .map((o) => ({
        listType: String((o.data as Record<string, unknown>).listType ?? ''),
        value: String((o.data as Record<string, unknown>).value ?? ''),
      }));
    const catalogRows = rawCatalog.filter((r) => {
      const lt = catalogListTypeToShort(r.listType);
      const v = String(r.value ?? '');
      return !pendingDeletes.some((d) => d.listType === lt && d.value === v);
    });
    const serverIds = new Set(catalogRows.map((r) => r.id));
    const pendingCreates = new Set(
      pendingOps
        .filter((o) => o.entity === 'catalog' && o.action === 'create' && o.id)
        .map((o) => o.id as string)
    );
    for (const row of await store.list('catalog')) {
      if (!serverIds.has(row.id) && !pendingCreates.has(row.id)) {
        await store.remove('catalog', row.id);
      }
    }
    if (catalogRows.length > 0) await store.put('catalog', catalogRows);
  }

  // Perfil (Fase C1): registro único con id local sintético 'me' (la fila
  // real del server puede tener cualquier id — el espejo siempre usa 'me')
  const profileRows = data.entities?.profile;
  if (profileRows && profileRows.length > 0) {
    await store.put('profile', [{ ...profileRows[0], id: PROFILE_LOCAL_ID }]);
  }
}

/**
 * Adopta la versión del server de un registro aplicado por push en el
 * espejo. Normaliza el perfil a su id local 'me' (la fila del server usa
 * el id real del usuario).
 */
async function applyServerRecord(entity: SyncEntity, record: unknown): Promise<void> {
  if (!record || typeof record !== 'object') return;
  const row = record as SyncRow;
  if (entity === 'profile') {
    await store.put('profile', [{ ...row, id: PROFILE_LOCAL_ID }]);
    return;
  }
  // v4.2.0 (auditoría M-2b): el server deduplica catálogo por
  // (userId, listType, value) y devuelve la fila EXISTENTE (id ≠ id
  // local del create) — sin esto el espejo acumularía dos filas para
  // el mismo ítem. Se elimina la duplicada antes de adoptar la server.
  if (entity === 'catalog' && row.id) {
    try {
      const rows = await store.list('catalog');
      const dup = rows.find(
        (r) =>
          String(r.id) !== String(row.id) &&
          String(r.value) === String(row.value) &&
          catalogListTypeToShort(r.listType) === catalogListTypeToShort(row.listType)
      );
      if (dup) await store.remove('catalog', String(dup.id));
    } catch {
      /* espejo no disponible */
    }
  }
  await mergedPut(entity, [row]);
}

async function pullAll(): Promise<void> {
  const storedEpoch = (await store.metaGet<number>('epoch')) ?? 0;
  let cursor = await store.metaGet<string>('cursor');

  const firstUrl = cursor ? `/api/sync/pull?since=${encodeURIComponent(cursor)}` : '/api/sync/pull';
  const firstRes = await apiFetch(firstUrl, { cache: 'no-store' });
  if (!firstRes.ok) throw new Error(`pull HTTP ${firstRes.status}`);
  let data: PullResponse = await firstRes.json();

  // Cambio de época: invalidación total de la caché local (p. ej. borrado
  // de datos del usuario desde Configuración) → limpiar y re-pull completo
  if (data.epoch !== storedEpoch) {
    const userKey = resolveUserKey();
    await store.wipe();
    await store.metaSet('userKey', userKey);
    await store.metaSet('epoch', data.epoch);
    cursor = undefined;
    const fullRes = await apiFetch('/api/sync/pull', { cache: 'no-store' });
    if (!fullRes.ok) throw new Error(`pull HTTP ${fullRes.status}`);
    data = await fullRes.json();
  }

  // Bucle de paginación (hasMore) con guard anticiclado
  let guard = 0;
  for (;;) {
    await applyPullBatch(data);
    // El cursor solo avanza (guard anti-regresión: un lote vacío o un
    // reloj rezagado nunca debe devolver el cursor hacia atrás)
    cursor = !cursor || data.cursor > cursor ? data.cursor : cursor;
    await store.metaSet('cursor', cursor);
    if (!data.hasMore) break;
    if (++guard > 100) break;
    const res = await apiFetch(`/api/sync/pull?since=${encodeURIComponent(cursor)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`pull HTTP ${res.status}`);
    data = await res.json();
  }
}

// ============================================
// PUSH: outbox FIFO en batches, idempotente
// ============================================
interface PushSummary {
  ok: number;
  conflicted: number;
  dropped: number;
}

const PUSH_BATCH = 25;
const MAX_ATTEMPTS = 3;

/**
 * v4.9.0 (PG-02 + PG-04, auditoría 2026-11-28): mueve una op rechazada
 * a la dead-letter PERSISTENTE en lugar de borrarla en silencio.
 * Conserva trazabilidad completa (entidad, acción, intentos, mensaje
 * del servidor, fechas) para la UI de Configuración.
 */
function toDeadLetter(
  op: OutboxRow,
  reason: DeadLetterRow['reason'],
  serverError?: string
): Omit<DeadLetterRow, 'seq'> {
  return {
    clientOpId: op.clientOpId,
    entity: op.entity,
    action: op.action,
    id: op.id,
    data: op.data,
    enqueuedAt: op.enqueuedAt,
    attempts: op.attempts,
    failedAt: Date.now(),
    reason,
    serverError,
  };
}

async function pushOutbox(): Promise<PushSummary> {
  const ops = await store.outboxAll();
  const summary: PushSummary = { ok: 0, conflicted: 0, dropped: 0 };
  if (ops.length === 0) return summary;

  for (let i = 0; i < ops.length; i += PUSH_BATCH) {
    const batch = ops.slice(i, i + PUSH_BATCH);
    let res: Response;
    try {
      res = await apiFetch('/api/sync/push', {
        // P0-I3: un lote puede llevar decenas de ops — margen de 60 s
        signal: AbortSignal.timeout(60_000),
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ops: batch.map((o) => ({ clientOpId: o.clientOpId, entity: o.entity, action: o.action, id: o.id, data: o.data })) }),
      });
    } catch {
      // Red caída a mitad del flush: conservar el resto del outbox
      break;
    }
    if (res.status === 401) break; // sesión inválida: NO purgar (re-login → reintento)
    if (!res.ok) break; // 4xx/5xx del batch: reintentar en el próximo ciclo

    const data: PushResponse = await res.json();
    const toRemove: string[] = [];
    for (const r of data.results) {
      const op = batch.find((b) => b.clientOpId === r.clientOpId);
      if (r.status === 'applied' || r.status === 'replayed') {
        toRemove.push(r.clientOpId);
        summary.ok++;
        // El servidor manda: aplicar su versión (fechas reales, defaults)
        if (op && r.record && typeof r.record === 'object') {
          await applyServerRecord(op.entity, r.record);
        }
      } else if (r.status === 'conflict') {
        // v4.9.0 (PG-04): el conflicto YA NO descarta la op en silencio.
        // Se conserva en la dead-letter con el motivo del servidor: la
        // UI de Configuración la muestra con opciones (reintentar cuando
        // el estado del servidor lo permita, o descartar aceptando la
        // versión del servidor).
        if (op) {
          await store.dlqAdd(toDeadLetter(op, 'conflict', r.error));
        }
        toRemove.push(r.clientOpId);
        summary.conflicted++;
        console.warn('[sync] conflicto aplicando op (movida a dead-letter):', r.error);
      } else {
        // v4.9.0 (PG-02): error de validación persistente — tras N
        // intentos la op pasa a la dead-letter PERSISTENTE (visible en
        // Configuración), nunca se borra sin aviso.
        if (op) {
          op.attempts = (op.attempts ?? 0) + 1;
          if (op.attempts >= MAX_ATTEMPTS) {
            await store.dlqAdd(toDeadLetter(op, 'error', r.error));
            toRemove.push(r.clientOpId);
            summary.dropped++;
            console.error('[sync] op movida a dead-letter tras', MAX_ATTEMPTS, 'intentos:', r.error);
          } else {
            await store.outboxUpdate(op);
          }
        }
      }
    }
    await store.outboxRemove(toRemove);
  }

  await refreshPending();
  return summary;
}

// ============================================
// v4.9.0 (PG-02): gestión de la dead-letter para la UI
// ============================================
/** Lista las operaciones en dead-letter (Configuración → Sincronización). */
export async function deadLetterList(): Promise<DeadLetterRow[]> {
  return store.dlqAll();
}

/**
 * Reintenta operaciones de la dead-letter: vuelven al outbox con el
 * contador de intentos a cero y se envían en el próximo ciclo (o ya
 * mismas con fullSync). Sin clientOpIds → reintenta TODAS.
 */
export async function deadLetterRetry(clientOpIds?: string[]): Promise<number> {
  const rows = await store.dlqAll();
  const selected = clientOpIds?.length
    ? rows.filter((r) => clientOpIds.includes(r.clientOpId))
    : rows;
  for (const row of selected) {
    await store.outboxAdd({
      clientOpId: row.clientOpId,
      entity: row.entity,
      action: row.action,
      id: row.id,
      data: row.data,
      enqueuedAt: Date.now(),
      attempts: 0,
    });
  }
  if (selected.length > 0) {
    await store.dlqRemove(selected.map((r) => r.clientOpId));
    await refreshPending();
  }
  return selected.length;
}

/**
 * Descarta operaciones de la dead-letter (acción EXPLÍCITA del usuario:
 * acepta el estado del servidor y renuncia al cambio local). Sin
 * clientOpIds → descarta TODAS (con confirmación en la UI).
 */
export async function deadLetterDiscard(clientOpIds?: string[]): Promise<number> {
  const rows = await store.dlqAll();
  const selected = clientOpIds?.length
    ? rows.filter((r) => clientOpIds.includes(r.clientOpId))
    : rows;
  if (selected.length > 0) {
    await store.dlqRemove(selected.map((r) => r.clientOpId));
    await refreshPending();
  }
  return selected.length;
}

// ============================================
// fullSync: pull → push → evento
// ============================================
let syncing = false;

export async function fullSync(): Promise<void> {
  if (syncing) return;
  if (!isOnline()) {
    await refreshPending();
    return;
  }
  syncing = true;
  setSyncStatus({ state: 'syncing' });
  try {
    // ¿Cambió la cuenta local? (login distinto / reset) → wipe + re-pull
    const userKey = resolveUserKey();
    // v4.2.0 (auditoría C-1 — crítico): 'anon' NO es una cuenta nueva:
    // es una sesión cerrada/expirada (el 401 borra localStorage ANTES
    // de que el usuario reintente). Tratarlo como cuenta distinta
    // purgaba el outbox con todo el trabajo offline acumulado (< 5 min
    // de ventana). Con la sesión rota no hay nada que sincronizar: se
    // salta el ciclo completo y el outbox sobrevive hasta el re-login.
    if (userKey === 'anon') {
      return;
    }
    const storedUser = await store.metaGet<string>('userKey');
    if (storedUser !== undefined && storedUser !== userKey) {
      await store.wipe();
    }
    await store.metaSet('userKey', userKey);

    await pullAll();
    const pushSummary = await pushOutbox();

    // Re-pull corto: traer las versiones de servidor de lo recién aplicado
    await pullAll();

    setSyncStatus({ state: 'idle', lastSyncAt: Date.now(), lastResult: 'ok' });

    if (typeof window !== 'undefined' && (pushSummary.ok > 0 || pushSummary.conflicted > 0)) {
      window.dispatchEvent(
        new CustomEvent('palomagest-synced', {
          detail: { success: pushSummary.ok, failed: pushSummary.conflicted + pushSummary.dropped },
        })
      );
    }
  } catch (err) {
    setSyncStatus({ state: 'idle', lastResult: 'error' });
    console.warn('[sync] fullSync falló (se reintentará):', err);
  } finally {
    syncing = false;
    await refreshPending();
  }
}

// ============================================
// syncMutate: mutación única para las pantallas
// ============================================
export type SyncMutateAction = 'create' | 'update' | 'delete' | 'remove_patient';

export async function syncMutate(
  entity: SyncEntity,
  action: SyncMutateAction,
  payload: { id?: string; data?: Record<string, unknown> }
): Promise<SyncMutateResult> {
  const clientOpId = genId();
  const id = action === 'create' ? (payload.id ?? genId()) : payload.id;
  const data = payload.data;

  // Snapshot previo para revertir si el servidor rechaza (4xx)
  const prevRow = id ? await store.get(entity, id) : undefined;

  // v4.3.1 (hallazgo #7 del informe — pérdida de operación offline):
  // ANTES se aplicaba la mutación local (mirror) y DESPUÉS se encolaba
  // en el outbox como DOS operaciones separadas de IndexedDB; un
  // crash entre ambas dejaba el mirror modificado PERO la op sin
  // encolar → la operación se perdía para siempre. Ahora la op se
  // encola PRIMERO (source of truth del reintento); luego se aplica
  // el mirror optimista. Un crash intermedio deja la op en el outbox
  // (se reintenta al reconectar) y a lo sumo un mirror desactualizado
  // — el pull lo reconcilia —, nunca una operación perdida.
  // Nota: en el camino online la op se des-encola tras aplicarse en
  // el servidor (abajo), así que el outbox queda limpio como antes.
  const op: Omit<OutboxRow, 'seq'> = {
    clientOpId,
    entity,
    action,
    id,
    data,
    enqueuedAt: Date.now(),
    attempts: 0,
  };
  // v4.3.3 (P0-4b del informe): si IndexedDB no está disponible (modo
  // privado, cuota, restricciones del navegador), el outboxAdd lanza
  // StoreUnavailableError. Offline sin almacenamiento = la operación NO
  // puede garantizarse → error explícito al usuario (antes: no-op
  // silencioso y "queued: true" falso — la op se perdía para siempre).
  // Online sin almacenamiento: se intenta la entrega directa; si falla,
  // también error explícito (nunca un falso encolado).
  let opQueued = false;
  try {
    await store.outboxAdd(op);
    opQueued = true;
  } catch {
    if (!isOnline()) {
      return {
        ok: false,
        queued: false,
        error: 'No se pudo guardar: el almacenamiento local del dispositivo no está disponible y no hay conexión.',
      };
    }
    // Sin outbox pero con red: seguir directo al push (abajo). El
    // espejo no existe en este modo — no hay optimismo que aplicar.
  }

  // 1. Aplicación local optimista (solo si la op quedó encolada: sin
  //    outbox no hay espejo operativo en el que aplicar optimismo)
  if (opQueued && action === 'create' && id) {
    const row = {
      ...(data ?? {}),
      id,
      updatedAt: new Date().toISOString(),
      deletedAt: null,
    } as SyncRow;
    await store.put(entity, [row]);
  } else if (opQueued && action === 'update' && id) {
    await store.patch(entity, id, { ...(data ?? {}), updatedAt: new Date().toISOString() });
  } else if (opQueued && action === 'delete' && id) {
    // v4.3.3 (P1-06 del informe): para PALOMAS el delete del sync es
    // BAJA (el servidor marca status INACTIVE y devuelve la fila —
    // paridad con DELETE /api/pigeons/[id]). Antes el espejo borraba
    // la fila y el applyServerRecord del push la "resucitaba": la
    // paloma desaparecía de la lista y volvía a aparecer como baja.
    // Ahora el espejo aplica la baja optimista: la fila queda INACTIVE
    // (consistente con el flujo online y con lo que devolverá el
    // servidor). El resto de entidades (tratamientos, reproducciones)
    // sí usan tombstone deletedAt: quitar la fila local es correcto.
    if (entity === 'pigeons') {
      await store.patch(entity, id, { status: 'INACTIVE', updatedAt: new Date().toISOString() });
    } else {
      await store.remove(entity, id);
    }
  } else if (opQueued && action === 'remove_patient' && id) {
    // Fase C3: quitar el paciente del espejo del tratamiento (pigeonIds
    // y/o el array pigeons cacheado del GET online)
    const pigeonId = String(data?.pigeonId ?? '');
    const row = await store.get(entity, id);
    if (row && pigeonId) {
      const changes: Record<string, unknown> = {};
      let wasLinked = false;
      if (Array.isArray(row.pigeonIds)) {
        const next = (row.pigeonIds as unknown[]).filter((pid) => String(pid) !== pigeonId);
        if (next.length !== (row.pigeonIds as unknown[]).length) wasLinked = true;
        changes.pigeonIds = next;
      }
      if (Array.isArray(row.pigeons)) {
        const next = (row.pigeons as unknown[]).filter(
          (p) => String((p as { id?: unknown } | null)?.id ?? '') !== pigeonId
        );
        if (next.length !== (row.pigeons as unknown[]).length) wasLinked = true;
        changes.pigeons = next;
      }
      if (wasLinked && Number.isInteger(row.pigeonCount)) {
        changes.pigeonCount = Math.max(0, Number(row.pigeonCount) - 1);
      }
      if (Object.keys(changes).length > 0) {
        await store.patch(entity, id, { ...changes, updatedAt: new Date().toISOString() });
      }
    }
  }

  // 2. Envío inmediato si hay red (un solo camino: /api/sync/push)
  if (isOnline()) {
    try {
      const res = await apiFetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ops: [{ clientOpId, entity, action, id, data }] }),
      });
      if (res.ok) {
        const d: PushResponse = await res.json();
        const r = d.results?.[0];
        if (r && (r.status === 'applied' || r.status === 'replayed')) {
          if (r.record && typeof r.record === 'object') {
            await applyServerRecord(entity, r.record);
          }
          // Aplicada en el servidor: des-encolar la op (se encoló
          // al inicio de syncMutate — v4.3.1)
          await store.outboxRemove([clientOpId]);
          await refreshPending();
          return { ok: true, queued: false, record: r.record as SyncRow | undefined };
        }
        // conflict/error de VALIDACIÓN: revertir el optimismo local (el
        // estado del servidor es la verdad; la próxima pantalla lo refleja)
        await revertLocal(entity, action, id, prevRow);
        // La op fue rechazada por el servidor: fuera del outbox
        // (estaba encolada desde el inicio — v4.3.1)
        await store.outboxRemove([clientOpId]);
        await refreshPending();
        return { ok: false, queued: false, error: r?.error ?? 'Operación rechazada' };
      }
      // v4.2.0 (auditoría A-3): 401 (sesión), 429 (rate limit) y 5xx
      // (cold start / reinicio del serverless) son fallos TRANSITORIOS:
      // la op local se CONSERVA y se encola (reintento automático).
      // Antes cualquier !res.ok revertía la mutación y la acción se
      // perdía para siempre. Solo el 4xx de validación revierte.
      if (res.status !== 401 && res.status !== 429 && res.status < 500) {
        await revertLocal(entity, action, id, prevRow);
        // P0-C3: el 402 del guard de licencia trae un mensaje
        // accionable del servidor («Activa tu licencia Pro…»);
        // mostrarlo tal cual en vez del genérico «Error del servidor».
        let errorMsg = 'Error del servidor';
        try {
          const d = (await res.json()) as { error?: string } | null;
          if (d?.error) errorMsg = d.error;
        } catch {
          /* cuerpo no JSON: mantener el mensaje genérico */
        }
        await store.outboxRemove([clientOpId]);
        await refreshPending();
        return { ok: false, queued: false, error: errorMsg };
      }
      /* transitorio → la op SIGUE en el outbox (encolada al inicio):
         se reintenta en el próximo ciclo sin pérdida */
    } catch {
      // Red caída en el intento → la op SIGUE en el outbox (encolada
      // al inicio — v4.3.1): se reintenta al reconectar
    }
  }

  // 3. Sin red (o intento fallido por red): si la op quedó en el outbox
  // (se encoló al inicio de syncMutate — v4.3.1), refrescar el badge de
  // pendientes y reportar encolado. Si NO hay outbox (almacenamiento no
  // disponible y el push directo también falló), la operación NO se
  // guardó — error explícito, nunca un falso "queued" (P0-4b).
  if (!opQueued) {
    return {
      ok: false,
      queued: false,
      error: 'No se pudo guardar la operación: sin conexión y sin almacenamiento local disponible.',
    };
  }
  await refreshPending();
  return { ok: true, queued: true };
}

async function revertLocal(
  entity: SyncEntity,
  action: SyncMutateAction,
  id: string | undefined,
  prevRow: SyncRow | undefined
): Promise<void> {
  if (!id) return;
  if (action === 'create') {
    // ¿existía antes? (create idempotente sobre registro ya existente)
    if (prevRow) await store.put(entity, [prevRow]);
    else await store.remove(entity, id);
  } else if (prevRow) {
    await store.put(entity, [prevRow]);
  } else if (action === 'delete') {
    // no sabemos el estado previo: quitar y que el pull lo traiga
    await store.remove(entity, id);
  }
}

// ============================================
// Lecturas cache-first para pantallas
// ============================================
export async function getCachedRows(entity: SyncEntity): Promise<SyncRow[]> {
  const rows = await store.list(entity);
  const alive = rows.filter((r) => !r.deletedAt);
  // Catálogo (Fase C1): orden natural por sortOrder (insert asc)
  if (entity === 'catalog') {
    return alive.sort(
      (a, b) => (Number(a.sortOrder ?? 0) || 0) - (Number(b.sortOrder ?? 0) || 0)
    );
  }
  return alive.sort((a, b) => (a.createdAt && b.createdAt ? (a.createdAt < b.createdAt ? 1 : -1) : 0));
}

/** Fila viva del espejo por id (pantallas de detalle offline). */
export async function getCachedRow(entity: SyncEntity, id: string): Promise<SyncRow | undefined> {
  const row = await store.get(entity, id);
  return row && !row.deletedAt ? row : undefined;
}

/** Perfil del palomar desde el espejo (Fase C1). Fila única id 'me'. */
export async function getProfileMirror(): Promise<SyncRow | undefined> {
  const row = await store.get('profile', PROFILE_LOCAL_ID);
  return row && !row.deletedAt ? row : undefined;
}

/** Escribir filas del API REST en el espejo local (respuestas GET en pantalla). */
export async function cacheRows(entity: SyncEntity, rows: unknown[]): Promise<void> {
  if (!Array.isArray(rows)) return;
  const valid = rows.filter(
    (r): r is SyncRow => !!r && typeof r === 'object' && typeof (r as SyncRow).id === 'string'
  );
  if (valid.length > 0) await store.put(entity, valid);
}

export function subscribeToPending(): () => void {
  // Reconexión → fullSync (lo registra SyncProvider; esto expone el acceso
  // al store para quien solo quiera leer el pendiente)
  return onConnectivityChange(() => {
    void refreshPending();
  });
}
