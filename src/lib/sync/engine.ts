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
import { genId, PROFILE_LOCAL_ID, SYNC_ENTITIES, type DeadLetterRow, type OutboxRow, type PullResponse, type PushOpResult, type PushResponse, type SyncEntity, type SyncRow } from './types';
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
  /** v4.15.0 (PG-04, plan fase 2 §2.2): el registro cambió en el servidor — el conflicto quedó en la dead-letter con AMBOS estados y el usuario debe resolverlo (Configuración → Sincronización). */
  conflict?: boolean;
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
  // v4.15.0 (PG-04, plan fase 2 §2.3): `failed` cuenta SOLO los conflictos
  // PENDIENTES (resolution === null). Las entradas resueltas se conservan en
  // la DLQ como auditoría (qué se decidió y cuándo — §2.4), pero no dejan
  // el badge encendido para siempre.
  const activeDead = dead.filter((d) => (d.resolution ?? null) === null);
  setSyncStatus({ pending: ops.length, failed: activeDead.length });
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

/**
 * v4.25.0 (OFF-03, informe offline 4.24.0 — P1): ids con operaciones
 * PENDIENTES en el outbox, por entidad. El pull NO adopta la versión del
 * servidor para esas filas (ni vivas ni tumbas): la proyección local del
 * usuario es la verdad visible hasta que el push la confirme o el
 * conflicto la resuelva. ANTES el pull podía pisar una edición pendiente
 * en el espejo; ahora la proyección pendiente NUNCA se reemplaza por el
 * pull — el push aplica/rechaza y el pull post-push reconcilia.
 */
async function pendingIdsByEntity(): Promise<Map<SyncEntity, Set<string>>> {
  const pending = new Map<SyncEntity, Set<string>>();
  const ops = await store.outboxAll();
  for (const op of ops) {
    if (op.id === undefined || op.id === null) continue;
    const set = pending.get(op.entity) ?? new Set<string>();
    set.add(String(op.id));
    pending.set(op.entity, set);
  }
  return pending;
}

async function applyPullBatch(
  data: PullResponse,
  pending: Map<SyncEntity, Set<string>>
): Promise<void> {
  for (const entity of SYNC_ENTITIES) {
    const rows = data.entities?.[entity] ?? [];
    const pendingIds = pending.get(entity);
    // v4.25.0 (OFF-03): las filas con ops pendientes NO se adoptan del
    // pull — la proyección local del usuario manda hasta que el push
    // confirme (applied) o el conflicto se resuelva (resolver 'server'
    // adopta el estado del servidor explícitamente).
    const alive = rows.filter((r) => !r.deletedAt && !(pendingIds?.has(r.id) ?? false));
    if (alive.length > 0) await mergedPut(entity, alive);
    for (const dead of rows) {
      // Tumbas de filas con ops pendientes: tampoco (la intención local
      // —p. ej. una edición sobre una fila luego borrada en el server—
      // viaja al push, que responderá conflicto con el estado servidor)
      if (dead.deletedAt && dead.id && !(pendingIds?.has(dead.id) ?? false)) {
        await store.remove(entity, dead.id);
      }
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
  // real del server puede tener cualquier id — el espejo siempre usa 'me').
  // v4.25.0 (OFF-03): si hay una edición de perfil pendiente en el outbox,
  // la proyección local manda — el pull no la pisa (paridad con entidades).
  const profileRows = data.entities?.profile;
  const pendingProfileIds = pending.get('profile');
  if (profileRows && profileRows.length > 0 && !(pendingProfileIds && pendingProfileIds.size > 0)) {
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

/**
 * Resultado del pull (v4.25.0, OFF-09 — informe offline 4.24.0):
 * `complete: false` = el guard anticiclado cortó el bucle QUEDANDO
 * páginas por descargar. ANTES el corte silencioso dejaba a fullSync
 * marcando lastResult 'ok' con un espejo INCOMPLETO (cuentas grandes);
 * ahora el ciclo lo sabe y reporta 'partial' — el siguiente ciclo
 * continúa desde el cursor guardado (que avanza página a página).
 */
export interface PullOutcome {
  complete: boolean;
}

async function pullAll(): Promise<PullOutcome> {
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

  // v4.25.0 (OFF-03): ids con ops pendientes — el pull no pisa esas filas
  const pending = await pendingIdsByEntity();

  // Bucle de paginación (hasMore) con guard anticiclado
  let guard = 0;
  for (;;) {
    await applyPullBatch(data, pending);
    // El cursor solo avanza (guard anti-regresión: un lote vacío o un
    // reloj rezagado nunca debe devolver el cursor hacia atrás)
    cursor = !cursor || data.cursor > cursor ? data.cursor : cursor;
    await store.metaSet('cursor', cursor);
    if (!data.hasMore) break;
    if (++guard > 100) {
      // OFF-09: guard activado CON páginas pendientes → pull incompleto.
      // El cursor quedó guardado (avanzó con cada página aplicada): el
      // próximo ciclo continúa exactamente desde aquí, sin re-descargar.
      return { complete: false };
    }
    const res = await apiFetch(`/api/sync/pull?since=${encodeURIComponent(cursor)}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`pull HTTP ${res.status}`);
    data = await res.json();
  }
  return { complete: true };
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
 *
 * v4.15.0 (PG-04, plan fase 2 §2.3): el conflicto conserva además la
 * copia local COMPLETA y el estado servidor que devolvió la respuesta
 * — la materia prima del diff campo a campo. Antes solo guardaba la
 * operación y el motivo: el usuario no podía COMPARAR versiones.
 */
function toDeadLetter(
  op: OutboxRow,
  reason: DeadLetterRow['reason'],
  serverError?: string,
  conflict?: { localState?: Record<string, unknown> | null; server?: PushOpResult['server'] }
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
    // §2.3: ambos estados + auditoría de la decisión (pendiente de resolver)
    localState: conflict?.localState ?? null,
    serverState: conflict?.server?.record ?? null,
    serverUpdatedAt: conflict?.server?.updatedAt ?? null,
    serverDeleted: conflict?.server?.deleted ?? false,
    resolution: null,
    resolvedAt: null,
    conflictRounds: 0,
  };
}

/**
 * v4.15.0 (PG-04, plan fase 2 §2.3): copia local COMPLETA del estado de la
 * entidad para la dead-letter. Es "tu versión" del diff.
 *
 * v4.25.0 (OFF-03, informe offline 4.24.0 — P1): el pull corre ANTES del
 * push, así que para cuando un conflicto stale-write se captura, el espejo
 * puede haber adoptado YA la versión remota — leer "tu versión" del espejo
 * producía un diff incompleto (la base de la edición local perdida). La
 * fuente correcta (la que exige el informe) es baseSnapshot + op.data: la
 * fila EXACTA en el momento de editar más los campos cambiados. El espejo
 * queda como fallback para ops viejas (encoladas por versiones previas
 * sin snapshot) y la data de la op como última pista.
 */
async function captureLocalState(entity: SyncEntity, op: OutboxRow): Promise<Record<string, unknown> | null> {
  // 1. Snapshot base + cambios: "tu versión" fiel (OFF-03)
  if (op.baseSnapshot && typeof op.baseSnapshot === 'object') {
    return { ...op.baseSnapshot, ...(op.data ?? {}) } as Record<string, unknown>;
  }
  // 2. Fallback para ops sin snapshot (versiones previas): la fila del
  //    espejo CON la edición optimista aplicada — si el pull aún no la pisó
  const row = op.id ? await store.get(entity, op.id) : undefined;
  if (row) return { ...(row as Record<string, unknown>) };
  if (op.action === 'update' && op.data) return { ...op.data, id: op.id };
  return null;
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
        // v4.15.0 (PG-04, §2.2): la op viaja con su sello de lectura
        // (baseUpdatedAt) y la marca force si viene del resolutor (§2.4).
        body: JSON.stringify({ ops: batch.map((o) => ({ clientOpId: o.clientOpId, entity: o.entity, action: o.action, id: o.id, data: o.data, baseUpdatedAt: o.baseUpdatedAt ?? null, force: o.force === true })) }),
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
        // v4.15.0 (plan fase 2 §2.3): además conserva la copia local
        // COMPLETA y el estado servidor de la respuesta — el resolutor
        // arma el diff campo a campo con ambos.
        if (op) {
          await store.dlqAdd(toDeadLetter(op, 'conflict', r.error, {
            localState: await captureLocalState(op.entity, op),
            server: r.server,
          }));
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
      // v4.15.0 (PG-04, §2.4): un CONFLICTO queda registrado en syncOpLog
      // del servidor (el log de v4.9.0 apunta applied|conflict), así que
      // reintentarlo con el MISMO clientOpId responde 'replayed' sin
      // efecto — un no-op silencioso. Reintento real de un conflicto =
      // operación NUEVA con el mismo payload. Los 'error' NO se registran
      // en el servidor (solo applied/conflict) y el mismo id sigue siendo
      // el reintento idempotente correcto.
      clientOpId: row.reason === 'conflict' ? genId() : row.clientOpId,
      entity: row.entity,
      action: row.action,
      id: row.id,
      data: row.data,
      // Si el conflicto trajo el token del servidor, el reintento parte de
      // él (concurrencia optimista: solo aplica si el server no se movió).
      baseUpdatedAt: row.serverUpdatedAt ?? null,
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
 *
 * v4.25.0 (Fase 0): al descartar un CREATE se elimina también su
 * proyección optimista del espejo — el rebuild de proyección la pinta
 * (invariante: toda op pendiente es visible) y, sin esto, un create
 * rechazado quedaba como fila fantasma que el pull jamás traería
 * (el servidor no la conoce o es de otro usuario). Los updates no se
 * revierten aquí: el próximo pull trae la versión del servidor y la
 * adopta (ya no hay op pendiente que la proteja).
 */
export async function deadLetterDiscard(clientOpIds?: string[]): Promise<number> {
  const rows = await store.dlqAll();
  const selected = clientOpIds?.length
    ? rows.filter((r) => clientOpIds.includes(r.clientOpId))
    : rows;
  if (selected.length > 0) {
    for (const row of selected) {
      if (row.action === 'create' && row.id && row.entity !== 'profile') {
        try {
          await store.remove(row.entity, row.id);
        } catch {
          /* best-effort: la fila puede no existir en el espejo */
        }
      }
    }
    await store.dlqRemove(selected.map((r) => r.clientOpId));
    await refreshPending();
  }
  return selected.length;
}

// ============================================
// v4.15.0 (PG-04, plan fase 2 §2.4): RESOLUCIÓN de conflictos
// ============================================
// Tres decisiones, todas acciones EXPLÍCITAS del usuario (nunca
// automáticas — la política implícita de sobrescritura es justo lo que
// PG-04 reprocha):
//   - 'server': se conserva la versión del servidor (el espejo la adopta).
//   - 'local' : se re-encola la operación con force: true (upsert sin
//               precondición + re-sello del servidor).
//   - 'merged': el resultado del diff campo a campo se aplica como
//               mutación normal con baseUpdatedAt = serverUpdatedAt; si el
//               servidor volvió a moverse responde 409 de nuevo y el
//               resolutor re-difdea (tope de 3 rondas, luego mensaje).
// Toda decisión queda registrada en la entrada (resolution + resolvedAt):
// la trazabilidad que exige PG-04 (qué, cuándo, con qué mensaje se decidió).
// ============================================
export type ConflictDecision = 'server' | 'local' | 'merged';

export interface ResolveConflictResult {
  ok: boolean;
  /** 'server'/'merged' aplicados: el espejo adoptó el estado final. */
  adopted?: boolean;
  /** 'local'/'merged' sin red: la op quedó en el outbox (sobrevive offline). */
  requeued?: boolean;
  /** 'merged': el servidor volvió a moverse — misma entrada re-activada con el estado fresco para re-diff. */
  conflictAgain?: boolean;
  /** 'merged': se agotaron las 3 rondas de re-entrada (mensaje honesto, sin bucle). */
  roundsExceeded?: boolean;
  error?: string;
}

/** Tope de re-entradas del merge (§2.4): un tercer jugador editando en vivo no puede meter el resolutor en un bucle. */
const MAX_CONFLICT_ROUNDS = 3;

/** Reescribe una entrada de la DLQ conservando su clientOpId (dlqAdd pisa la previa con el mismo id). */
async function dlqUpdate(row: DeadLetterRow): Promise<void> {
  const { seq: _omitSeq, ...rest } = row;
  void _omitSeq;
  await store.dlqRemove([row.clientOpId]);
  await store.dlqAdd(rest);
}

export async function resolveDeadLetter(
  clientOpId: string,
  decision: ConflictDecision,
  mergedData?: Record<string, unknown>
): Promise<ResolveConflictResult> {
  const rows = await store.dlqAll();
  const row = rows.find((r) => r.clientOpId === clientOpId);
  if (!row) return { ok: false, error: 'Conflicto no encontrado' };
  if ((row.resolution ?? null) !== null) {
    return { ok: false, error: 'Este conflicto ya fue resuelto' };
  }

  // Caso degenerado (§2.4): conservar-local de un DELETE cuya entidad ya
  // fue borrada en el servidor — ambos lados coinciden, no hay nada del
  // usuario que conservar: se resuelve como 'server'.
  if (decision === 'local' && row.action === 'delete' && row.serverDeleted) {
    decision = 'server';
  }

  // ── CONSERVAR SERVIDOR: descartar la entrada y refrescar el espejo.
  // El estado servidor ya está EN MANO (lo devolvió el conflicto): se
  // adopta directamente; el próximo fullSync lo reconcilia si el server
  // volvió a moverse (la fila viaja por el pull delta).
  if (decision === 'server') {
    if (row.serverState && !row.serverDeleted) {
      await applyServerRecord(row.entity, row.serverState);
    } else if (row.id && row.entity !== 'profile') {
      // La entidad murió en el servidor (o nunca llegó a existir): fuera
      // del espejo. profile es fila única 'me' — nunca se elimina.
      await store.remove(row.entity, row.id);
    }
    await dlqUpdate({ ...row, resolution: 'server', resolvedAt: Date.now() });
    await refreshPending();
    return { ok: true, adopted: true };
  }

  // ── CONSERVAR LO MÍO: re-encolar con force: true. El clientOpId
  // original quedó registrado como conflicto en syncOpLog del servidor
  // (v4.9.0) — reusarlo respondería 'replayed' sin efecto: la decisión
  // viaja como operación NUEVA con el mismo payload. serverDeleted +
  // update = la entidad murió en el servidor y conservar-lo equivale a
  // RE-CREAR (§2.4, caso de borde): se enruta como create; el servidor,
  // además, rechaza force+update sobre fila muerta (defensa en
  // profundidad del contrato).
  if (decision === 'local') {
    const routedAction = row.serverDeleted && row.action === 'update' ? 'create' : row.action;
    await store.outboxAdd({
      clientOpId: genId(),
      entity: row.entity,
      action: routedAction,
      id: row.id,
      data: row.data,
      baseUpdatedAt: null, // force: sin precondición — pisar es la decisión explícita del usuario
      force: true,
      enqueuedAt: Date.now(),
      attempts: 0,
    });
    await dlqUpdate({ ...row, resolution: 'local', resolvedAt: Date.now() });
    await refreshPending();
    return { ok: true, requeued: true };
  }

  // ── CAMPO POR CAMPO: la mezcla elegida en el diff viaja como mutación
  // normal por el ÚNICO camino (outbox/sync push — no un PUT REST directo:
  // sin red la decisión tiene que sobrevivir en el outbox) con
  // baseUpdatedAt = serverUpdatedAt: si el servidor volvió a moverse,
  // responde 409 de nuevo y el resolutor re-difdea con el estado fresco.
  if (row.action !== 'update' || !row.id || !row.serverUpdatedAt || !row.serverState) {
    return { ok: false, error: 'Este conflicto no admite resolución campo a campo' };
  }
  if (!mergedData || Object.keys(mergedData).length === 0) {
    return { ok: false, error: 'Selección de campos vacía' };
  }
  const op: Omit<OutboxRow, 'seq'> = {
    clientOpId: genId(),
    entity: row.entity,
    action: 'update',
    id: row.id,
    data: mergedData,
    baseUpdatedAt: row.serverUpdatedAt,
    enqueuedAt: Date.now(),
    attempts: 0,
  };

  if (isOnline()) {
    try {
      const res = await apiFetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ops: [{ clientOpId: op.clientOpId, entity: op.entity, action: op.action, id: op.id, data: op.data, baseUpdatedAt: op.baseUpdatedAt }],
        }),
      });
      if (res.ok) {
        const d: PushResponse = await res.json();
        const r = d.results?.[0];
        if (r && (r.status === 'applied' || r.status === 'replayed')) {
          if (r.record && typeof r.record === 'object') {
            await applyServerRecord(row.entity, r.record);
          }
          await dlqUpdate({ ...row, resolution: 'merged', resolvedAt: Date.now() });
          await refreshPending();
          return { ok: true, adopted: true };
        }
        if (r?.status === 'conflict' && (r.reason === 'stale-write' || r.server)) {
          // El servidor volvió a moverse (tercer dispositivo / edición en
          // vivo): MISMA entrada re-activada con el estado FRESCO — el
          // usuario re-difdea. Tope de 3 rondas para no entrar en bucle.
          const nextRounds = (row.conflictRounds ?? 0) + 1;
          await dlqUpdate({
            ...row,
            serverState: (r.server?.record as Record<string, unknown> | null | undefined) ?? null,
            serverUpdatedAt: r.server?.updatedAt ?? null,
            serverDeleted: r.server?.deleted ?? false,
            serverError: r.error,
            failedAt: Date.now(),
            conflictRounds: nextRounds,
            resolution: null,
            resolvedAt: null,
          });
          await refreshPending();
          return {
            ok: false,
            conflictAgain: true,
            roundsExceeded: nextRounds >= MAX_CONFLICT_ROUNDS,
            error: r.error,
          };
        }
        // Conflicto de validación o error: la entrada queda ACTIVA con el motivo.
        await dlqUpdate({ ...row, serverError: r?.error ?? row.serverError, failedAt: Date.now() });
        await refreshPending();
        return { ok: false, error: r?.error ?? 'El servidor rechazó la mezcla' };
      }
      if (res.status !== 401 && res.status !== 429 && res.status < 500) {
        // 4xx de validación: la mezcla no es aplicable — la entrada queda
        // ACTIVA para que el usuario re-decida (nada se pierde en silencio).
        let errorMsg = 'El servidor rechazó la mezcla';
        try {
          const d = (await res.json()) as { error?: string } | null;
          if (d?.error) errorMsg = d.error;
        } catch {
          /* cuerpo no JSON: mantener el mensaje genérico */
        }
        return { ok: false, error: errorMsg };
      }
      /* transitorio (401/429/5xx): la decisión se respeta y la op
         sobrevive en el outbox (abajo) — el ciclo normal la empuja. */
    } catch {
      /* red caída a mitad del merge → la op va al outbox (abajo) */
    }
  }

  // Sin red (o fallo transitorio): encolar la mezcla — sobrevive offline y
  // el push normal la aplica (baseUpdatedAt intacto: si el server se movió
  // mientras estuvimos offline, el conflicto reaparece y se re-difdea).
  await store.outboxAdd(op);
  await dlqUpdate({ ...row, resolution: 'merged', resolvedAt: Date.now() });
  await refreshPending();
  return { ok: true, requeued: true };
}

// ============================================
// fullSync: pull → push → evento
// ============================================
let syncing = false;

/**
 * v4.25.0 (OFF-01 + OF-15/OF-16, informe offline 4.24.0 — P0):
 * CUARENTENA por cuenta. ANTES el cambio de cuenta (dispositivo
 * compartido) hacía wipe TOTAL: si el usuario saliente tenía
 * operaciones offline pendientes, su única copia se destruía en
 * silencio (OF-15 roto) — y el logout ni siquiera limpiaba la DLQ
 * (OF-16 roto). AHORA:
 *   - El espejo/tablas del usuario saliente se limpian SIEMPRE (el
 *     entrante no ve NADA del saliente: filas, outbox ni DLQ).
 *   - Las operaciones PENDIENTES (outbox + DLQ) del saliente se ponen
 *     en cuarentena bajo 'quarantine:<userKey>' y se restauran solo
 *     cuando ESE usuario vuelva a entrar. La decisión de destruirlas
 *     es exclusivamente suya (logout con descarte explícito).
 */
const QUARANTINE_PREFIX = 'quarantine:';

interface QuarantinePayload {
  outbox: Array<Omit<OutboxRow, 'seq'>>;
  dlq: Array<Omit<DeadLetterRow, 'seq'>>;
}

/** Quita el seq (autoincremento interno) para serializar la cuarentena. */
function stripSeq<T extends { seq?: number }>(row: T): Omit<T, 'seq'> {
  const { seq: _seq, ...rest } = row;
  void _seq;
  return rest;
}

async function readQuarantine(userKey: string): Promise<QuarantinePayload | undefined> {
  const raw = await store.metaGet<QuarantinePayload>(QUARANTINE_PREFIX + userKey);
  if (!raw || typeof raw !== 'object') return undefined;
  return {
    outbox: Array.isArray(raw.outbox) ? raw.outbox : [],
    dlq: Array.isArray(raw.dlq) ? raw.dlq : [],
  };
}

/**
 * v4.25.0 (Fase 0, ítem 5 del informe offline): REHACE la proyección
 * local de las operaciones pendientes sobre el espejo. Cierra el hueco
 * de ops encoladas cuya proyección optimista no llegó a aplicarse
 * (crash entre pasos en versiones previas a v4.25.0, cuarentena
 * restaurada tras un pull) y garantiza el invariante del informe:
 * «una operación pendiente siempre aparece en la vista local». Corre
 * ANTES del pull — así el pull ve las filas como pendientes y no las
 * pisa (OFF-03). Idempotente: re-aplicar la misma proyección no
 * cambia el resultado.
 */
async function rebuildPendingProjection(): Promise<void> {
  const ops = await store.outboxAll();
  for (const op of ops) {
    try {
      if (op.action === 'create' && op.id) {
        const existing = await store.get(op.entity, op.id);
        if (!existing) {
          await store.put(op.entity, [
            { ...(op.data ?? {}), id: op.id, updatedAt: new Date().toISOString(), deletedAt: null } as SyncRow,
          ]);
        }
      } else if (op.action === 'update' && op.id && op.data) {
        await store.patch(op.entity, op.id, { ...op.data, updatedAt: new Date().toISOString() });
      } else if (op.action === 'delete' && op.id) {
        if (op.entity === 'pigeons') {
          await store.patch(op.entity, op.id, { status: 'INACTIVE', updatedAt: new Date().toISOString() });
        } else {
          await store.remove(op.entity, op.id);
        }
      } else if (op.action === 'remove_patient' && op.id && op.data) {
        const pigeonId = String(op.data.pigeonId ?? '');
        const row = await store.get(op.entity, op.id);
        if (row && pigeonId && Array.isArray(row.pigeonIds)) {
          const next = (row.pigeonIds as unknown[]).filter((pid) => String(pid) !== pigeonId);
          if (next.length !== (row.pigeonIds as unknown[]).length) {
            await store.patch(op.entity, op.id, { pigeonIds: next });
          }
        }
      }
    } catch {
      /* la proyección es best-effort: la op vive en el outbox y el
         push la aplicará igual — nunca abortar el ciclo por esto */
    }
  }
}

export async function fullSync(): Promise<void> {
  if (syncing) return;
  if (!isOnline()) {
    await refreshPending();
    return;
  }
  syncing = true;
  setSyncStatus({ state: 'syncing' });
  try {
    // ¿Cambió la cuenta local? (login distinto / reset) → cuarentena + wipe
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
    let restoreQuarantine: QuarantinePayload | undefined;
    if (storedUser !== undefined && storedUser !== userKey) {
      // v4.25.0 (OFF-01/OF-15/OF-16): recoger lo del saliente y la
      // cuarentena del ENTRANTE ANTES del wipe (el wipe borra meta).
      const outgoingOps = (await store.outboxAll()).map(stripSeq);
      const outgoingDlq = (await store.dlqAll()).map(stripSeq);
      const outgoingQuarantine = await readQuarantine(storedUser);
      restoreQuarantine = await readQuarantine(userKey);

      await store.wipe();

      // Cuarentena del saliente (fusión con la que ya tenía): sus
      // pendientes SOBREVIVEN ocultos hasta su regreso.
      if (outgoingOps.length > 0 || outgoingDlq.length > 0 || outgoingQuarantine) {
        await store.metaSet(QUARANTINE_PREFIX + storedUser, {
          outbox: [...(outgoingQuarantine?.outbox ?? []), ...outgoingOps],
          dlq: [...(outgoingQuarantine?.dlq ?? []), ...outgoingDlq],
        } satisfies QuarantinePayload);
      }
    }
    await store.metaSet('userKey', userKey);

    // v4.25.0 (Fase 0, ítem 5): la vista local refleja las ops
    // pendientes ANTES del pull (y el pull no las pisa — OFF-03).
    await rebuildPendingProjection();

    const pull1 = await pullAll();

    // v4.25.0 (OFF-01): restaurar la cuarentena del usuario ENTRANTE
    // (leída antes del wipe). Se restaura TRAS el pull para que el
    // posible wipe de época del pull no la destruya, y ANTES del push
    // para que sus ops salgan en este mismo ciclo. Después se
    // re-proyectan sobre el espejo (mismo invariante de la Fase 0).
    if (restoreQuarantine) {
      for (const op of restoreQuarantine.outbox) {
        await store.outboxAdd(op);
      }
      for (const row of restoreQuarantine.dlq) {
        await store.dlqAdd(row);
      }
      await store.metaSet(QUARANTINE_PREFIX + userKey, { outbox: [], dlq: [] } satisfies QuarantinePayload);
      // Re-proyectar las ops recién restauradas sobre el espejo
      await rebuildPendingProjection();
      await refreshPending();
    }

    const pushSummary = await pushOutbox();

    // Re-pull corto: traer las versiones de servidor de lo recién aplicado
    const pull2 = await pullAll();

    // v4.25.0 (OFF-09): si algún pull quedó incompleto (guard de
    // paginación con páginas pendientes), el ciclo NO se declara 'ok' —
    // 'partial' informa a la UI que el espejo no está completo todavía
    // y que el próximo ciclo continúa desde el cursor guardado.
    const syncComplete = pull1.complete && pull2.complete;
    setSyncStatus({
      state: 'idle',
      lastSyncAt: Date.now(),
      lastResult: syncComplete ? 'ok' : 'partial',
    });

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
// v4.25.0 (OFF-01, informe offline 4.24.0 — P0): resumen y purga para
// el flujo de logout protegido. El logout YA NO borra nada en silencio:
// consulta este resumen y, solo si el usuario decide descartar
// explícitamente, purga los datos locales de la cuenta.
// ============================================

/** Pendientes offline de la cuenta actual (para el diálogo de logout). */
export async function getOfflinePendingSummary(): Promise<{
  pendingOps: number;
  activeConflicts: number;
}> {
  const [ops, dead] = await Promise.all([store.outboxAll(), store.dlqAll()]);
  const activeDead = dead.filter((d) => (d.resolution ?? null) === null);
  return { pendingOps: ops.length, activeConflicts: activeDead.length };
}

/**
 * PURGA EXPLÍCITA de los datos locales de la cuenta (logout con
 * descarte): espejo + outbox + DLQ + cuarentena del usuario + metas.
 * Solo la llama la acción explícita del usuario — nunca un flujo
 * automático (regla F0 del informe: nada se destruye en silencio).
 */
export async function purgeLocalAccountData(): Promise<void> {
  const userKey = resolveUserKey();
  await store.wipe();
  // El wipe ya limpió meta (incluida la cuarentena); esto es
  // defensivo por si un store futuro no borra meta en wipe().
  try {
    await store.metaSet(QUARANTINE_PREFIX + userKey, { outbox: [], dlq: [] } satisfies QuarantinePayload);
  } catch {
    /* best-effort */
  }
  await refreshPending();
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

  // v4.15.0 (PG-04, plan fase 2 §2.2): sello de LECTURA del espejo en el
  // momento de editar — el token de concurrencia de la entidad. Viaja con
  // la op (outbox y push inmediato): el servidor lo compara con su updatedAt
  // y responde conflicto CON su estado si alguien editó en medio. Los
  // creates no llevan sello (nadie leyó nada) y los clientes v4.14.0 y
  // anteriores no lo envían → sin precondición (compatibilidad hacia atrás).
  const baseUpdatedAt =
    action === 'create' ? null : ((prevRow?.updatedAt as string | undefined) ?? null);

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
    baseUpdatedAt,
    // v4.25.0 (OFF-03, informe offline 4.24.0 — P1): copia COMPLETA de la
    // fila ANTES del cambio. El pull corre ANTES del push: puede adoptar
    // la versión remota en el espejo y la captura de "tu versión" para el
    // diff leería un espejo SOBRESCRITO. Con el snapshot, el diff se arma
    // desde baseSnapshot + op.data (lo que exige el informe), nunca desde
    // un espejo ya actualizado. Los creates no tienen base (null).
    baseSnapshot:
      action === 'create' || !prevRow
        ? null
        : { ...(prevRow as Record<string, unknown>) },
    enqueuedAt: Date.now(),
    attempts: 0,
  };

  // v4.25.0 (OFF-02, informe offline 4.24.0 — P1): la proyección optimista
  // del espejo corre AHORA como callback de store.commitMutation — el
  // outbox y el espejo se escriben en UNA transacción Dexie. ANTES eran
  // dos operaciones IndexedDB separadas (v4.3.1 encolaba primero y
  // proyectaba después): un cierre abrupto entre ambas dejaba la op
  // encolada pero la pantalla local sin reflejarla. Con el commit
  // atómico: o ambas cosas, o ninguna.
  const applyOptimisticProjection = async (): Promise<void> => {
    if (action === 'create' && id) {
      const row = {
        ...(data ?? {}),
        id,
        updatedAt: new Date().toISOString(),
        deletedAt: null,
      } as SyncRow;
      await store.put(entity, [row]);
    } else if (action === 'update' && id) {
      await store.patch(entity, id, { ...(data ?? {}), updatedAt: new Date().toISOString() });
    } else if (action === 'delete' && id) {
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
    } else if (action === 'remove_patient' && id) {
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
  };

  // v4.3.3 (P0-4b del informe): si IndexedDB no está disponible (modo
  // privado, cuota, restricciones del navegador), el commit lanza
  // StoreUnavailableError. Offline sin almacenamiento = la operación NO
  // puede garantizarse → error explícito al usuario (antes: no-op
  // silencioso y "queued: true" falso — la op se perdía para siempre).
  // Online sin almacenamiento: se intenta la entrega directa; si falla,
  // también error explícito (nunca un falso encolado).
  let opQueued = false;
  try {
    // v4.25.0 (OFF-02): commit atómico — outbox + proyección del espejo
    // en UNA transacción Dexie (o ambas cosas o ninguna).
    await store.commitMutation(op, applyOptimisticProjection);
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

  // 2. Envío inmediato si hay red (un solo camino: /api/sync/push)
  if (isOnline()) {
    try {
      const res = await apiFetch('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ops: [{ clientOpId, entity, action, id, data, baseUpdatedAt }] }),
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
        // v4.15.0 (PG-04, plan fase 2 §2.2): conflicto CON estado servidor
        // (stale-write o entidad borrada) → resolutor de conflictos. La
        // copia local NO se revierte: es "tu versión" del diff; el conflicto
        // queda en la dead-letter con AMBOS estados y el usuario decide
        // (conservar servidor / conservar lo mío / campo a campo). Antes el
        // optimismo se revertía y la edición se perdía con solo un toast.
        if (r?.status === 'conflict' && (r.reason === 'stale-write' || r.server)) {
          await store.dlqAdd(toDeadLetter(op, 'conflict', r.error, {
            localState: await captureLocalState(entity, op),
            server: r.server,
          }));
          await store.outboxRemove([clientOpId]);
          await refreshPending();
          return {
            ok: false,
            queued: false,
            conflict: true,
            error: 'El registro cambió en el servidor mientras lo editabas. Revísalo en Configuración → Sincronización.',
          };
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
