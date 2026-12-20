// ============================================
// API: /api/sync/push - Envío de operaciones offline (sync, v3.8.0)
// ============================================
// POST - Aplica un batch ORDENADO de operaciones del cliente (FIFO).
//      Idempotente: cada op lleva un clientOpId único; si ya fue
//      aplicada (reintento tras red caída / crash), se responde
//      "replayed" sin duplicar efectos.
//
// Body:
//   { ops: [{ clientOpId, entity, action, id?, data? }] }
//   entity: pigeons | breedings | captures | treatments | transactions
//   action: create | update | delete
//
// Respuesta:
//   { results: [{ clientOpId, status, record?, error? }], serverTime }
//   status: applied | replayed | conflict | error
//
// Reglas de negocio (paridad con las rutas REST):
//   - pigeons.delete = BAJA (status INACTIVE + historial), como el DELETE
//     original; deletedAt queda para tumbas de limpieza.
//   - pigeons.create calcula colorEditableAt/sexEditableAt/roleEditableAt
//     desde birthDate (igual que POST /api/pigeons) y escribe historial.
//     Acepta birthBreedingId (pichones registrados offline, paridad con
//     POST /api/breedings/[id]/register-chick).
//   - treatments: create valida fechas/pacientes (pigeonIds → TreatmentPigeon)
//     y duplicados simultáneos como POST /api/treatments; update recalcula
//     duration y, si endDate se adelanta a hoy ("completar"), cancela planes
//     pendientes y escribe historial como PATCH action=complete.
//   - breedings: create valida padres/corredores/no duplicados activos como
//     POST /api/breedings; update valida la máquina de estados
//     (CROSS_REGISTERED→EGGS_LAID→INCUBATING→CHICKS_BORN→COMPLETED, FAILED
//     desde cualquier activo) y recalcula expectedHatchDate. Marcar fallida
//     = update { state: 'FAILED', failedReason } (paridad con el DELETE REST,
//     que es lógico, no tumba).
//   - transactions de compra/venta de paloma: el cliente debe enviar ANTES
//     la op de la paloma (create para compra, update con baja SALE para
//     venta; FIFO del outbox lo garantiza); este handler no crea ni baja
//     palomas implícitas, solo valida la propiedad del pigeonId.
//   - treatments creados offline: se registra el tratamiento; los planes de
//     notificación solo se generan en el flujo online (documentado).
//   - v4.1.0 (Fase C1) ops de catálogo: catalog create/delete por
//     (userId, listType, value) — upsert/deleteMany idempotentes, paridad
//     con POST/DELETE /api/configurable-lists.
//   - v4.1.0 (Fase C1) profile.update: paridad con PUT /api/settings/profile
//     (username no vacío, trim de campos); el userId viene del JWT.
//   - v4.1.0 (Fase C3) treatments.remove_patient: baja de paciente
//     individual (paridad con DELETE /api/treatments/[id]/pigeons) con
//     touch de updatedAt para replicar por pull delta.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { catalogListTypeToShort } from '@/lib/catalog-lists';
import { extractUserId } from '@/lib/auth';
import {
  acquireUserQuotaLock,
  countFreeTierEntity,
  type FreeTierEntity,
} from '@/lib/freemium';
import { BatchQuotaTracker } from '@/lib/push-quota';
import { userHasActivePremium } from '@/lib/license-guard';
import type { Prisma } from '@/generated/prisma/client';

// Entidades del push con cuota en el plan Free (v4.7.0): el mapa al
// singular de src/lib/freemium.ts. catalog/profile no son registros
// de negocio (listas de configuración y perfil) → libres.
const PUSH_QUOTA_ENTITIES: Partial<Record<Entity, FreeTierEntity>> = {
  pigeons: 'pigeon',
  breedings: 'breeding',
  treatments: 'treatment',
  captures: 'capture',
  transactions: 'transaction',
  // V5 Fase D (P3): las entidades de Capturas pro reservan cupo Free
  // igual que el resto (Free 2 temporadas / 4 jornadas abiertas /
  // 2 entrenamientos — cerrar la jornada libera su cupo).
  seasons: 'season',
  rounds: 'round',
  trainings: 'training',
};
import { cancelTreatmentPlans } from '@/lib/notifications';
import { BreedingState, ConfigurableListType } from '@/generated/prisma/client';
// V5 Fase C (P2-2/P2-3): paridad del motor offline — la retirada y el
// consumo de botiquín se aplican igual por sync push que por POST REST.
import { resolveWithdrawalFor } from '@/lib/withdrawal';
import { consumeStockOnTreatment } from '@/lib/medication-stock';
// V5 Fase D (P3): validaciones de las entidades de Capturas pro en el
// camino offline — mismo motor de velocidad como validador compartido.
import { parseHHmm, isValidWindDirection } from '@/lib/speed';

// ============================================
// Tipos y validación
// ============================================
type Entity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions' | 'catalog' | 'profile' | 'seasons' | 'rounds' | 'trainings';
type Action = 'create' | 'update' | 'delete' | 'remove_patient';

interface PushOp {
  clientOpId: string;
  entity: Entity;
  action: Action;
  id?: string;
  data?: Record<string, unknown>;
  // v4.15.0 (PG-04, plan fase 2 §2.2): sello de LECTURA del cliente (el
  // updatedAt que vio al editar). Si el registro del servidor se movió
  // desde esa lectura → conflicto 'stale-write' CON el estado servidor.
  // Clientes ≤ v4.14.0 no lo envían → sin precondición (LWW heredado).
  baseUpdatedAt?: string | null;
  // Solo lo pone el resolutor de conflictos como decisión EXPLÍCITA del
  // usuario (§2.4 "conservar lo mío"): upsert sin precondición + re-sello
  // de updatedAt. NO salta validaciones de negocio ni whitelists.
  force?: boolean;
}

interface OpResult {
  clientOpId: string;
  status: 'applied' | 'replayed' | 'conflict' | 'error';
  record?: unknown;
  error?: string;
  /** v4.15.0 (PG-04, §2.2): motivo del conflicto ('stale-write' = la entidad se movió desde la lectura del cliente). */
  reason?: 'stale-write';
  /** v4.15.0 (PG-04, §2.2): estado actual de la entidad en el servidor — la materia prima del diff campo a campo del cliente. Nunca datos de otros usuarios. */
  server?: {
    record: unknown; // fila actual (null si no existe / fue borrada)
    updatedAt: string | null; // token de concurrencia vigente
    deleted: boolean; // la entidad ya no existe para este usuario
  };
}

const ENTITIES: Entity[] = ['pigeons', 'breedings', 'captures', 'treatments', 'transactions', 'catalog', 'profile', 'seasons', 'rounds', 'trainings'];
const ACTIONS: Action[] = ['create', 'update', 'delete', 'remove_patient'];
// ID generado por el cliente (uuid/cuid): longitud y charset acotados
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_OPS = 200;

// ============================================
// v4.9.0 (PG-01, auditoría 2026-11-28): TODO el batch corre en UNA
// transacción interactiva con advisory lock POR USUARIO. Las apply*
// reciben el cliente transaccional (tx) — la mutación de negocio y el
// registro idempotente (syncOpLog) se confirman JUNTOS o se revierten
// juntos. Cada op va protegida por un SAVEPOINT para conservar el
// aislamiento de errores por operación (un fallo de una op no aborta
// el lote: ROLLBACK TO SAVEPOINT y resultado 'error').
// ============================================
/** Cliente transaccional de Prisma (db.$transaction callback). */
type Tx = Prisma.TransactionClient;

/**
 * v4.25.0 (auditoría 4.24.0 — N-04/PG-03): el push usa AHORA la MISMA
 * clave de candado que las rutas REST y register-chick
 * ('user-quota:<userId>', ver src/lib/freemium.ts). Antes la clave era
 * propia ('sync-push:'), así que un push y un POST REST concurrentes
 * del mismo usuario NO se serializaban entre sí y ambos podían leer el
 * mismo conteo Free. Con la clave compartida, TODOS los caminos de
 * creación del usuario se serializan contra el mismo candado.
 */
async function acquireUserPushLock(tx: Tx, userId: string): Promise<void> {
  await acquireUserQuotaLock(tx, userId);
}

// ============================================
// v4.15.0 (PG-04, plan fase 2 §2.2): precondición de concurrencia +
// estado servidor en los conflictos.
//
// Patrón estándar de concurrencia optimista por ENTIDAD (decisión de
// diseño §2.1: NO se versionan campos individuales — el diff campo a
// campo lo arma el CLIENTE con los dos estados completos):
//   1. La op viaja con baseUpdatedAt (el updatedAt que el cliente leyó).
//   2. El servidor compara (por valor temporal exacto, no por índice de
//      lectura): si su fila es MÁS NUEVA y la op no es forzada → conflicto
//      'stale-write' con la fila actual COMPLETA en la respuesta.
//   3. Todo conflicto de una op con fila leída viaja enriquecido con el
//      estado servidor (viva o borrada) — el resolutor del cliente arma
//      el diff con eso.
//
// La comparación es por VALOR del sello temporal (epoch ms): inmune a
// formatos de fecha heterogéneos. Un baseUpdatedAt ilegible se ignora
// (fail-open hacia el LWW de v4.14.0: la precondición es corrección de
// concurrencia del cliente, no frontera de seguridad — la propiedad y
// los whitelists siguen siendo la frontera).
// ============================================

/** Fila actual de la entidad para precondición/enriquecimiento (shape mínimo + fila cruda para la respuesta). */
interface ServerRow {
  raw: Record<string, unknown>; // fila cruda (misma forma que el pull)
  updatedAt: Date;
  deletedAt: Date | null;
}

/**
 * Modelos por entidad para leer la fila actual. `catalog` queda EXCLUIDA
 * (pseudo-entidad de create/delete triviales que se reemplaza completa
 * por pull — sin token de concurrencia ni diff posible; §2.1). `profile`
 * es la fila única del usuario (sin op.id: el userId viene de la sesión).
 */
const SERVER_ROW_MODELS: Partial<Record<Entity, 'pigeon' | 'breeding' | 'treatment' | 'transaction' | 'capture' | 'user'>> = {
  pigeons: 'pigeon',
  breedings: 'breeding',
  treatments: 'treatment',
  transactions: 'transaction',
  captures: 'capture',
  profile: 'user',
};

/** Acciones que mutan una fila EXISTENTE (donde la versión importa). */
const PRECONDITION_ACTIONS: Action[] = ['update', 'delete', 'remove_patient'];

/**
 * Lee la fila actual de la entidad de la op (update/delete/remove_patient).
 * Devuelve undefined si la entidad no participa (catalog/creates), la fila
 * si existe Y es del usuario, y null si no existe (o es de otro usuario:
 * para este usuario NO existe — la fila ajena JAMÁS viaja en la respuesta).
 */
async function readServerRow(tx: Tx, entity: Entity, userId: string, op: PushOp): Promise<ServerRow | null | undefined> {
  const model = SERVER_ROW_MODELS[entity];
  if (model === undefined) return undefined;
  if (entity === 'profile') {
    // SEGURIDAD: la fila cruda de User contiene campos PRIVADOS (googleToken,
    // googleEmail…) — el pull solo expone los públicos, y el estado servidor
    // del conflicto viaja con EXACTAMENTE ese mismo select público.
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, loftName: true, loftPhoto: true, location: true, updatedAt: true },
    });
    if (!user) return null;
    // El perfil es del propio usuario por construcción (userId de sesión).
    return { raw: user as unknown as Record<string, unknown>, updatedAt: user.updatedAt, deletedAt: null };
  }
  if (!op.id || !ID_RE.test(op.id)) return null; // sin id no hay fila que leer
  const row = (await (tx as unknown as Record<string, { findUnique: (a: { where: { id: string } }) => Promise<Record<string, unknown> | null> }>)[model].findUnique({ where: { id: op.id } }));
  if (!row || row.userId !== userId) return null; // inexistente o ajena
  return {
    raw: row,
    updatedAt: row.updatedAt as Date,
    deletedAt: (row.deletedAt as Date | null) ?? null,
  };
}

/** Payload de estado servidor para la respuesta de un conflicto (§2.2). */
function serverStatePayload(row: ServerRow | null): NonNullable<OpResult['server']> {
  if (!row) return { record: null, updatedAt: null, deleted: true };
  return {
    record: row.raw,
    updatedAt: row.updatedAt.toISOString(),
    deleted: row.deletedAt !== null,
  };
}

// Claves cortas de catálogo (las mismas de /api/configurable-lists?type=…)
const CATALOG_LIST_TYPES: Record<string, ConfigurableListType> = {
  colors: 'PIGEON_COLORS',
  breeds: 'PIGEON_BREEDS',
  roles: 'CUSTOM_ROLES',
  weather: 'WEATHER_CONDITIONS',
  categories: 'ARTICLE_CATEGORIES',
  diseases: 'DISEASES',
  medications: 'MEDICATIONS',
  frequencies: 'TREATMENT_FREQUENCIES',
};

// Extrae solo los campos permitidos; convierte los dateFields (ISO string → Date)
function pick(data: Record<string, unknown> | undefined, allowed: string[], dateFields: string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!data) return out;
  for (const key of allowed) {
    if (key in data && data[key] !== undefined) {
      out[key] = dateFields.includes(key) && data[key] !== null && typeof data[key] === 'string'
        ? new Date(data[key] as string)
        : data[key];
    }
  }
  return out;
}

// ============================================
// Whitelists por entidad (mass-assignment seguro)
// ============================================
const WHITELISTS: Record<Entity, { create: string[]; update: string[]; dates: string[]; required: string[] }> = {
  pigeons: {
    // v4.3.15: ringNumber (No. de anilla, opcional) entra al whitelist
    create: ['name', 'ringNumber', 'chipCode', 'color', 'breed', 'sex', 'birthDate', 'role', 'motherId', 'fatherId', 'photo', 'observations', 'birthBreedingId', 'eyeColor', 'featherPattern', 'lineageName'],
    // V5 Fase B (P1): fenotipo y linaje del ejemplar — offline-first:
    // la edición de genética sigue funcionando sin red (la validación
    // de longitud la aplica el resolver como el PUT del REST)
    // V5 Fase H (P7-4): chipCode entra a create/update — el chip/RFID
    // se registra y edita SIN red como el resto del ejemplar (la
    // validación ≤64 la aplica el resolver como el PATCH del REST)
    update: ['name', 'ringNumber', 'chipCode', 'color', 'breed', 'sex', 'birthDate', 'role', 'motherId', 'fatherId', 'photo', 'observations', 'status', 'bajaType', 'bajaDate', 'bajaReason', 'eyeColor', 'featherPattern', 'lineageName'],
    dates: ['birthDate', 'bajaDate'],
    required: ['name', 'color', 'sex', 'role'],
  },
  breedings: {
    create: ['maleId', 'femaleId', 'fosterMaleId', 'fosterFemaleId', 'useFosters', 'firstEggDate', 'secondEggDate', 'notes'],
    update: ['state', 'firstEggDate', 'secondEggDate', 'notes', 'useFosters', 'fosterMaleId', 'fosterFemaleId', 'failedReason'],
    dates: ['firstEggDate', 'secondEggDate'],
    required: ['maleId', 'femaleId'],
  },
  captures: {
    create: ['capturerPigeonId', 'capturedName', 'ringNumber', 'capturedColor', 'capturedSex', 'capturedBreed', 'captureDate', 'captureTime', 'weatherConditions', 'observations', 'roundId', 'rival', 'windDirection', 'windSpeedKmh', 'temperatureC'],
    update: ['capturedName', 'ringNumber', 'capturedColor', 'capturedSex', 'capturedBreed', 'captureDate', 'captureTime', 'weatherConditions', 'observations', 'roundId', 'rival', 'windDirection', 'windSpeedKmh', 'temperatureC'],
    dates: ['captureDate'],
    required: ['capturerPigeonId', 'capturedName', 'capturedColor', 'captureDate'],
  },
  treatments: {
    // V5 Fase C (P2-2): withdrawalDays entra al create offline — la
    // retirada se registra igual sin red (el formulario prellena el
    // valor del vademécum); withdrawalUntil la calcula el servidor
    // dentro de applyTreatmentOp (paridad con el POST REST).
    create: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate', 'veterinarian', 'observations', 'isAllLoft', 'withdrawalDays'],
    update: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate', 'veterinarian', 'observations', 'isAllLoft', 'withdrawalDays'],
    dates: ['startDate', 'endDate'],
    required: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate'],
  },
  transactions: {
    create: ['type', 'itemType', 'pigeonId', 'pigeonName', 'pigeonColor', 'pigeonSex', 'pigeonRole', 'pigeonObservations', 'articleName', 'articleCategory', 'articleDescription', 'value', 'contact', 'observations'],
    update: ['value', 'contact', 'observations', 'articleName', 'articleCategory', 'articleDescription'],
    dates: [],
    required: ['type', 'itemType', 'value'],
  },
  // v4.1.0 (Fase C1): pseudo-entidades de contorno. Sus handlers son
  // dedicados (applyCatalogOp / applyProfileOp); las whitelists quedan
  // declaradas por simetría documental.
  catalog: {
    create: ['listType', 'value'],
    update: [],
    dates: [],
    required: ['listType', 'value'],
  },
  profile: {
    create: [],
    update: ['loftName', 'username', 'location', 'loftPhoto'],
    dates: [],
    required: [],
  },
  // V5 Fase D (P3, plan V5 §5): las 3 entidades de Capturas pro entran
  // al motor offline — ciclo temporada → jornada → captura completo sin
  // red (criterio de salida). Validaciones propias en sus appliers/
  // branches: la jornada valida su temporada y su hora de suelta (motor
  // puro), el entrenamiento su grupo de ejemplares (patrón pacientes).
  seasons: {
    create: ['name', 'startDate', 'endDate', 'notes'],
    update: ['name', 'startDate', 'endDate', 'notes'],
    dates: ['startDate', 'endDate'],
    required: ['name'],
  },
  rounds: {
    create: ['seasonId', 'number', 'date', 'releasePoint', 'distanceKm', 'releaseTime', 'status', 'notes'],
    update: ['seasonId', 'number', 'date', 'releasePoint', 'distanceKm', 'releaseTime', 'status', 'notes'],
    dates: ['date'],
    required: ['number', 'date'],
  },
  trainings: {
    // pigeonIds viaja FUERA del pick (patrón pacientes de tratamientos):
    // el applier lo valida y lo convierte en filas del pivote
    create: ['date', 'distanceKm', 'durationMin', 'notes'],
    update: ['date', 'distanceKm', 'durationMin', 'notes'],
    dates: ['date'],
    required: ['date'],
  },
};

// ============================================
// Aplicación de una operación por entidad
// ============================================
async function applyPigeonOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.pigeons;
  const data = pick(op.data, op.action === 'create' ? wl.create : wl.update, wl.dates);

  if (op.action === 'create') {
    for (const req of wl.required) {
      if (!data[req]) return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
    }
    // V5 Fase H (P7-4): chip/RFID por el canal offline — misma
    // validación del POST REST (string ≤ 64 tras trim o null), sin
    // esto una edición offline podría colar un chip de 10 KB
    if (data.chipCode !== undefined && data.chipCode !== null) {
      if (typeof data.chipCode !== 'string' || data.chipCode.trim().length > 64) {
        return { clientOpId: op.clientOpId, status: 'error', error: 'El chip/RFID debe ser un texto de 64 caracteres o menos' };
      }
      data.chipCode = (data.chipCode as string).trim() || null;
    }
    // Pichón vinculado a una reproducción (paridad con register-chick):
    // el vínculo debe apuntar a una reproducción del propio usuario
    if (typeof data.birthBreedingId === 'string' && data.birthBreedingId) {
      if (!ID_RE.test(data.birthBreedingId)) {
        return { clientOpId: op.clientOpId, status: 'error', error: 'birthBreedingId inválido' };
      }
      const breeding = await tx.breeding.findUnique({ where: { id: data.birthBreedingId } });
      if (!breeding || breeding.userId !== userId) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'Reproducción de nacimiento no encontrada' };
      }
      if (breeding.state === 'FAILED' || breeding.state === 'COMPLETED') {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'No se pueden registrar pichones en una reproducción completada o fallida' };
      }
      // Máximo 3 pichones por reproducción (paridad con register-chick)
      const existingChicks = await tx.pigeon.count({ where: { birthBreedingId: data.birthBreedingId, deletedAt: null } });
      if (existingChicks >= 3) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'Máximo 3 pichones por reproducción' };
      }
    }
    // Fechas de edición condicional (paridad con POST /api/pigeons)
    if (data.birthDate) {
      const birth = data.birthDate as Date;
      data.colorEditableAt = new Date(birth.getTime() + 15 * 24 * 60 * 60 * 1000);
      data.sexEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
      data.roleEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
    }
    // Idempotente: si ya existe (reintento), aplicar como actualización
    const existing = op.id ? await tx.pigeon.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }
    // v4.3.1 (hallazgo #4 del informe — estado parcial en sync push):
    // la paloma y su historial iban como DOS escrituras sueltas; un
    // fallo tras la primera dejaba la paloma sin historial (o vice-
    // versa). v4.9.0 (PG-01): TODO va dentro de la tx del batch — la
    // paloma, su historial y el syncOpLog confirman atómicamente.
    const pigeon = existing
      ? await tx.pigeon.update({ where: { id: existing.id }, data })
      : await tx.pigeon.create({ data: { ...(data as any), id: op.id, userId } });

    await tx.pigeonProfileHistory.create({
      data: {
        pigeonId: pigeon.id,
        module: 'GENERAL',
        action: 'CREATED',
        summary: `Paloma "${pigeon.name}" registrada (sincronización)`,
        metadata: JSON.stringify({ name: pigeon.name, color: pigeon.color, sex: pigeon.sex, role: pigeon.role }),
      },
    });
    return { clientOpId: op.clientOpId, status: 'applied', record: pigeon };
  }

  if (!op.id || !ID_RE.test(op.id)) return { clientOpId: op.clientOpId, status: 'error', error: 'id inválido' };
  const existing = await tx.pigeon.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'Paloma no encontrada' };
  }

  if (op.action === 'delete') {
    // BAJA (paridad con DELETE /api/pigeons/[id]): status INACTIVE + historial.
    // Idempotente: volver a dar de baja una INACTIVE es un no-op inofensivo.
    // v4.3.19 (P1-19, 5ª verificación): bajaDate SIEMPRE (conserva la
    // original si ya existía) — sin ella el snapshot mensual cuenta la
    // paloma como activa en todos los cierres posteriores.
    const pigeon = await tx.pigeon.update({
      where: { id: op.id },
      data: {
        status: 'INACTIVE',
        bajaDate: existing.bajaDate ?? new Date(),
      },
    });
    await tx.pigeonProfileHistory.create({
      data: {
        pigeonId: pigeon.id,
        module: 'GENERAL',
        action: 'DELETED',
        summary: `"${pigeon.name}" dada de baja (sincronización)`,
      },
    });
    return { clientOpId: op.clientOpId, status: 'applied', record: pigeon };
  }

  // update
  // V5 Fase B (P1): la misma validación del PUT REST para los campos
  // de genética — texto 1-120 tras trim o null (sin esto una edición
  // offline podría colar un linaje de 10 KB en el espejo)
  for (const [field, label] of [
    ['eyeColor', 'color de ojo'],
    ['featherPattern', 'patrón de plumaje'],
    ['lineageName', 'linaje'],
  ] as const) {
    if (field in data && data[field] !== undefined) {
      const v = data[field];
      if (
        v !== null &&
        (typeof v !== 'string' || v.trim().length === 0 || v.trim().length > 120)
      ) {
        return { clientOpId: op.clientOpId, status: 'error', error: `El ${label} debe ser un texto de 1 a 120 caracteres` };
      }
      data[field] = v === null ? null : (v as string).trim();
    }
  }
  // V5 Fase H (P7-4): chip/RFID por el canal offline — misma
  // validación del PATCH REST (string ≤ 64 tras trim o null); el NULL
  // explícito limpia el chip del ejemplar sin red
  if (data.chipCode !== undefined) {
    const v = data.chipCode;
    if (v !== null && (typeof v !== 'string' || v.trim().length > 64)) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'El chip/RFID debe ser un texto de 64 caracteres o menos' };
    }
    data.chipCode = v === null ? null : (v as string).trim() || null;
  }
  const pigeon = await tx.pigeon.update({ where: { id: op.id }, data });
  return { clientOpId: op.clientOpId, status: 'applied', record: pigeon };
}

// ============================================
// TRATAMIENTOS: paridad con POST/PATCH /api/treatments(+/[id])
// ============================================
// create acepta pigeonIds (pacientes específicos) como el POST REST:
// valida propiedad, duplicados simultáneos y crea los TreatmentPigeon.
// update recalcula duration al cambiar fechas; adelantar endDate a hoy
// ("completar" offline) cancela planes pendientes y escribe historial.
async function applyTreatmentOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.treatments;
  const isCreate = op.action === 'create';
  const data = pick(op.data, isCreate ? wl.create : wl.update, wl.dates);

  if (isCreate) {
    for (const req of wl.required) {
      if (!data[req]) return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
    }
    const start = data.startDate as Date;
    const end = data.endDate as Date;
    if (start > end) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'La fecha de inicio debe ser anterior o igual a la de fin' };
    }

    // Pacientes específicos (como pigeonIds del POST REST)
    const rawIds = op.data?.pigeonIds;
    const pigeonIds = Array.isArray(rawIds)
      ? [...new Set(rawIds.filter((p): p is string => typeof p === 'string' && ID_RE.test(p)))]
      : [];
    const isAllLoft = data.isAllLoft === true;
    if (!isAllLoft && pigeonIds.length === 0) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'Selecciona al menos una paloma o marca "Todo el palomar"' };
    }
    if (pigeonIds.length > 0) {
      const owned = await tx.pigeon.count({ where: { id: { in: pigeonIds }, userId, deletedAt: null } });
      if (owned !== pigeonIds.length) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'Una o más palomas no pertenecen a tu palomar' };
      }
    }

    const duration = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));

    // V5 Fase C (P2-2): snapshot de retirada — misma regla que el POST
    // REST (resolveWithdrawalFor: input explícito o default del vademécum,
    // + ventana precalculada). Se sobreescribe sobre `data` para que el
    // create/update de abajo lo persista en ambos caminos.
    const withdrawal = resolveWithdrawalFor(
      String(data.medication),
      end,
      data.withdrawalDays,
    );
    const dataWithWithdrawal = {
      ...data,
      withdrawalDays: withdrawal.withdrawalDays,
      withdrawalUntil: withdrawal.withdrawalUntil,
    };

    // Duplicados simultáneos (misma enfermedad+medicación, fechas solapadas)
    if (pigeonIds.length > 0) {
      const overlapping = await tx.treatment.findMany({
        where: {
          deletedAt: null,
          userId,
          disease: String(data.disease),
          medication: String(data.medication),
          startDate: { lte: end },
          endDate: { gte: start },
          isAllLoft: false,
          treatmentPigeons: { some: { pigeonId: { in: pigeonIds } } },
        },
        select: { id: true },
      });
      if (overlapping.length > 0) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: `Ya existe un tratamiento activo de ${data.disease} con ${data.medication} para alguna de esas palomas` };
      }
    }

    // Idempotente: si ya existe (reintento), aplicar como actualización
    const existing = op.id ? await tx.treatment.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }

    // v4.3.13 (P0-9): create + vínculos + historial en UNA secuencia
    // atómica. v4.9.0 (PG-01): la secuencia corre en la tx del batch.
    // V5 Fase C: los create/update persisten la retirada resuelta
    // (dataWithWithdrawal) y el create descuenta el botiquín FEFO.
    const row = existing
      ? await tx.treatment.update({ where: { id: existing.id }, data: { ...dataWithWithdrawal, duration } })
      : await tx.treatment.create({ data: { ...dataWithWithdrawal, duration, id: op.id, userId } as any });

    // V5 Fase C (P2-3): consumo derivado del botiquín (1 unidad FEFO por
    // curso de tratamiento) — solo en CREATE: el update offline no
    // re-consume (el descuento pertenece al momento del registro).
    if (!existing) {
      await consumeStockOnTreatment(tx, userId, String(data.medication));
    }

    // Vínculos con pacientes (skipDuplicates → replay idempotente)
    if (pigeonIds.length > 0) {
      await tx.treatmentPigeon.createMany({
        data: pigeonIds.map((pigeonId) => ({ treatmentId: row.id, pigeonId })),
        skipDuplicates: true,
      });
      await tx.pigeonProfileHistory.createMany({
        data: pigeonIds.map((pigeonId) => ({
          pigeonId,
          module: 'TREATMENT',
          action: 'CREATED',
          summary: `Tratamiento de ${data.disease} con ${data.medication}`,
          relatedId: row.id,
        })),
      });
    } else if (isAllLoft) {
      const activePigeons = await tx.pigeon.findMany({
        where: { deletedAt: null, userId, status: 'ACTIVE' },
        select: { id: true },
      });
      if (activePigeons.length > 0) {
        await tx.pigeonProfileHistory.createMany({
          data: activePigeons.map((p) => ({
            pigeonId: p.id,
            module: 'TREATMENT',
            action: 'CREATED',
            summary: `Tratamiento de ${data.disease} con ${data.medication} (todo el palomar)`,
            relatedId: row.id,
          })),
        });
      }
    }

    return { clientOpId: op.clientOpId, status: 'applied', record: row };
  }

  if (!op.id || !ID_RE.test(op.id)) return { clientOpId: op.clientOpId, status: 'error', error: 'id inválido' };
  const existing = await tx.treatment.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'treatments no encontrado' };
  }

  // Fase C3 — baja de paciente individual (paridad con DELETE
  // /api/treatments/[id]/pigeons): quitar el TreatmentPigeon, historial
  // y touch de updatedAt para que el pull delta lo replique al resto
  // de dispositivos. Idempotente: si ya no está vinculado → applied.
  if (op.action === 'remove_patient') {
    const pigeonId = String(op.data?.pigeonId ?? '');
    if (!pigeonId || !ID_RE.test(pigeonId)) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'pigeonId inválido' };
    }
    if (existing.isAllLoft) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'No se pueden quitar pacientes de un tratamiento de todo el palomar' };
    }
    const link = await tx.treatmentPigeon.findUnique({
      where: { treatmentId_pigeonId: { treatmentId: op.id, pigeonId } },
    });
    if (link) {
      await tx.treatmentPigeon.delete({ where: { treatmentId_pigeonId: { treatmentId: op.id, pigeonId } } });
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId,
          module: 'TREATMENT',
          action: 'DELETED',
          summary: `Eliminada del tratamiento de ${existing.disease}`,
          relatedId: op.id,
        },
      });
      // Touch: el cambio debe viajar por el pull delta a otros dispositivos
      await tx.treatment.update({ where: { id: op.id }, data: { updatedAt: new Date() } });
    }
    const record = await tx.treatment.findUnique({
      where: { id: op.id },
      include: {
        treatmentPigeons: {
          include: { pigeon: { select: { id: true, name: true, color: true, sex: true, role: true } } },
        },
      },
    });
    // Shape de paridad con GET /api/treatments (pigeons plano + métricas)
    const start = new Date(record!.startDate);
    const end = new Date(record!.endDate);
    const today = new Date();
    const totalDays = Math.max(1, Math.ceil((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    const elapsedDays = Math.max(0, Math.ceil((today.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)));
    return {
      clientOpId: op.clientOpId,
      status: 'applied',
      record: {
        id: record!.id,
        disease: record!.disease,
        medication: record!.medication,
        dosage: record!.dosage,
        frequency: record!.frequency,
        startDate: record!.startDate.toISOString(),
        endDate: record!.endDate.toISOString(),
        duration: record!.duration,
        veterinarian: record!.veterinarian,
        observations: record!.observations,
        isAllLoft: record!.isAllLoft,
        createdAt: record!.createdAt.toISOString(),
        updatedAt: record!.updatedAt.toISOString(),
        progress: Math.min(100, Math.max(0, Math.round((elapsedDays / totalDays) * 100))),
        isActive: today >= start && today <= end,
        pigeonCount: record!.isAllLoft ? -1 : record!.treatmentPigeons.length,
        pigeons: record!.treatmentPigeons.map((tp) => tp.pigeon),
      },
    };
  }

  if (op.action === 'delete') {
    const record = await tx.treatment.update({ where: { id: op.id }, data: { deletedAt: new Date() } });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  // update: fechas → recalcular duration (paridad con PUT)
  const newStart = data.startDate instanceof Date ? data.startDate : existing.startDate;
  const newEnd = data.endDate instanceof Date ? data.endDate : existing.endDate;
  if (newStart > newEnd) {
    return { clientOpId: op.clientOpId, status: 'error', error: 'La fecha de inicio debe ser anterior o igual a la de fin' };
  }
  data.duration = Math.max(1, Math.ceil((newEnd.getTime() - newStart.getTime()) / (1000 * 60 * 60 * 24)));

  // v4.3.14 (P1-05, 3ª verificación): el update + efectos derivados van
  // en UNA secuencia atómica; y si el update trae pigeonIds (edición de
  // pacientes offline), la lista de TreatmentPigeon se REEMPLAZA completa
  // dentro de la misma secuencia. v4.9.0 (PG-01): corre en la tx del batch.
  // Las VALIDACIONES corren ANTES de la primera escritura (un rechazo no
  // deja media op aplicada); un fallo posterior lo revierte el savepoint
  // por-op del POST y la op queda como 'error' sin abortar el lote.
  const rawIds = op.data?.pigeonIds;
  if (Array.isArray(rawIds)) {
    const pigeonIds = [...new Set(rawIds.filter((p): p is string => typeof p === 'string' && ID_RE.test(p)))];
    if (!existing.isAllLoft && pigeonIds.length === 0 && !op.data?.isAllLoft) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'Selecciona al menos una paloma o marca "Todo el palomar"' };
    }
    if (!existing.isAllLoft && pigeonIds.length > 0) {
      // Propiedad de los nuevos pacientes (paridad con create)
      const owned = await tx.pigeon.count({ where: { id: { in: pigeonIds }, userId, deletedAt: null } });
      if (owned !== pigeonIds.length) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'Una o más palomas no pertenecen a tu palomar' };
      }
    }
  }

  const record = await tx.treatment.update({ where: { id: op.id }, data: { ...data, updatedAt: new Date() } });

  // Reemplazo completo de pacientes (si el op trae la lista)
  if (Array.isArray(rawIds) && !existing.isAllLoft) {
    const pigeonIds = [...new Set(rawIds.filter((p): p is string => typeof p === 'string' && ID_RE.test(p)))];
    const treatmentId = op.id as string; // validado por ID_RE arriba
    await tx.treatmentPigeon.deleteMany({ where: { treatmentId } });
    if (pigeonIds.length > 0) {
      await tx.treatmentPigeon.createMany({
        data: pigeonIds.map((pigeonId) => ({ treatmentId, pigeonId })),
        skipDuplicates: true,
      });
    }
  }

  // "Completar" offline: endDate adelantada a hoy sobre un tratamiento
  // activo → cancelar planes pendientes + historial (paridad PATCH complete)
  {
    const today = new Date();
    const completedEarly = newEnd <= today && existing.endDate > today;
    if (completedEarly) {
      const pigeonLinks = await tx.treatmentPigeon.findMany({ where: { treatmentId: op.id }, select: { pigeonId: true } });
      const historyTargets = existing.isAllLoft
        ? (await tx.pigeon.findMany({ where: { deletedAt: null, status: 'ACTIVE', userId }, select: { id: true } })).map((p) => p.id)
        : pigeonLinks.map((pl) => pl.pigeonId);
      if (historyTargets.length > 0) {
        await tx.pigeonProfileHistory.createMany({
          data: historyTargets.map((pigeonId) => ({
            pigeonId,
            module: 'TREATMENT',
            action: 'UPDATED',
            summary: `Tratamiento de ${existing.disease} completado`,
            relatedId: op.id,
          })),
        });
      }
    }
  }

  // v4.9.0 (PG-01): cancelación de planes DENTRO de la misma tx del
  // batch (antes: mejor-esfuerzo fuera de la tx — un rollback del
  // update dejaba los planes cancelados sin tratamiento completado).
  // Sigue siendo tolerante a fallos: los planes son no-bloqueantes.
  {
    const today = new Date();
    const completedEarly = newEnd <= today && existing.endDate > today;
    if (completedEarly) {
      try {
        await cancelTreatmentPlans(op.id, tx);
      } catch {
        /* planes no bloqueantes */
      }
    }
  }

  return { clientOpId: op.clientOpId, status: 'applied', record };
}

// ============================================
// REPRODUCCIONES: paridad con POST/PUT/PATCH /api/breedings(+/[id]/state)
// ============================================
const BREEDING_ACTIVE_STATES: BreedingState[] = ['CROSS_REGISTERED', 'EGGS_LAID', 'INCUBATING', 'CHICKS_BORN'];
const BREEDING_TRANSITIONS: Record<string, string[]> = {
  CROSS_REGISTERED: ['EGGS_LAID', 'FAILED'],
  EGGS_LAID: ['INCUBATING', 'FAILED'],
  INCUBATING: ['CHICKS_BORN', 'FAILED'],
  CHICKS_BORN: ['COMPLETED', 'FAILED'],
};

async function applyBreedingOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.breedings;
  const isCreate = op.action === 'create';
  const data = pick(op.data, isCreate ? wl.create : wl.update, wl.dates);

  if (isCreate) {
    for (const req of wl.required) {
      if (!data[req]) return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
    }
    const { maleId, femaleId } = data as { maleId?: string; femaleId?: string };
    if (!maleId || !femaleId || maleId === femaleId) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'El macho y la hembra son obligatorios (y distintos)' };
    }

    // Padres: propiedad, sexo y estado activo (paridad con POST REST)
    const [male, female] = await Promise.all([
      tx.pigeon.findUnique({ where: { id: maleId } }),
      tx.pigeon.findUnique({ where: { id: femaleId } }),
    ]);
    if (!male || male.userId !== userId) return { clientOpId: op.clientOpId, status: 'conflict', error: 'No se encontró la paloma macho o no tienes permiso' };
    if (!female || female.userId !== userId) return { clientOpId: op.clientOpId, status: 'conflict', error: 'No se encontró la paloma hembra o no tienes permiso' };
    if (male.sex !== 'MALE') return { clientOpId: op.clientOpId, status: 'error', error: 'La paloma seleccionada como macho no es macho' };
    if (female.sex !== 'FEMALE') return { clientOpId: op.clientOpId, status: 'error', error: 'La paloma seleccionada como hembra no es hembra' };
    if (male.status !== 'ACTIVE' || female.status !== 'ACTIVE') {
      return { clientOpId: op.clientOpId, status: 'error', error: 'Ambos reproductores deben estar activos' };
    }

    // Ninguno en otra reproducción activa (paridad con POST REST)
    const busy = await tx.breeding.findFirst({
      where: {
        deletedAt: null,
        userId,
        state: { in: BREEDING_ACTIVE_STATES },
        OR: [{ maleId }, { femaleId }],
      },
      select: { maleId: true },
    });
    if (busy) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: `"${busy.maleId === maleId ? male.name : female.name}" ya está en una reproducción activa` };
    }

    // Corredores: no pueden ser los padres biológicos ni estar ocupados
    const useFosters = data.useFosters === true;
    const fosterMaleId = useFosters ? ((data.fosterMaleId as string | null) || null) : null;
    const fosterFemaleId = useFosters ? ((data.fosterFemaleId as string | null) || null) : null;
    if (fosterMaleId && (fosterMaleId === maleId || fosterMaleId === femaleId)) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'El macho corredor no puede ser un padre biológico' };
    }
    if (fosterFemaleId && (fosterFemaleId === maleId || fosterFemaleId === femaleId)) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'La hembra corredora no puede ser una madre biológica' };
    }
    if (fosterMaleId && fosterMaleId === fosterFemaleId) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'Los corredores no pueden ser la misma paloma' };
    }
    if (fosterMaleId || fosterFemaleId) {
      const fosterIds = [fosterMaleId, fosterFemaleId].filter(Boolean) as string[];
      const busyFoster = await tx.breeding.findFirst({
        where: {
          deletedAt: null,
          state: { in: BREEDING_ACTIVE_STATES },
          OR: [
            { maleId: { in: fosterIds } },
            { femaleId: { in: fosterIds } },
            { fosterMaleId: { in: fosterIds } },
            { fosterFemaleId: { in: fosterIds } },
          ],
        },
        select: { id: true },
      });
      if (busyFoster) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'Un corredor ya está ocupado en otra reproducción' };
      }
    }

    // Derivados: eclosión esperada y estado inicial (paridad POST REST)
    const firstEggDate = (data.firstEggDate as Date | null) ?? null;
    const secondEggDate = (data.secondEggDate as Date | null) ?? null;
    const expectedHatchDate = secondEggDate
      ? new Date(secondEggDate.getTime() + 17 * 24 * 60 * 60 * 1000)
      : null;
    const initialState = firstEggDate || secondEggDate ? 'EGGS_LAID' : 'CROSS_REGISTERED';

    // Idempotente: si ya existe (reintento), aplicar como actualización
    const existing = op.id ? await tx.breeding.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }

    // v4.3.13 (P0-9): cría + historial en UNA secuencia atómica.
    // v4.9.0 (PG-01): corre en la tx del batch.
    const row = existing
      ? await tx.breeding.update({
          where: { id: existing.id },
          data: { ...data, useFosters, fosterMaleId, fosterFemaleId, expectedHatchDate },
        })
      : await tx.breeding.create({
          data: {
            ...data,
            useFosters,
            fosterMaleId,
            fosterFemaleId,
            expectedHatchDate,
            state: initialState,
            id: op.id,
            userId,
          } as any,
        });

    if (!existing) {
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: maleId,
          module: 'BREEDING',
          action: 'CREATED',
          summary: `Reproducción registrada con ${female.name} (sincronización)`,
          relatedId: row.id,
        },
      });
      await tx.pigeonProfileHistory.create({
        data: {
          pigeonId: femaleId,
          module: 'BREEDING',
          action: 'CREATED',
          summary: `Reproducción registrada con ${male.name} (sincronización)`,
          relatedId: row.id,
        },
      });
    }

    return { clientOpId: op.clientOpId, status: 'applied', record: row };
  }

  if (!op.id || !ID_RE.test(op.id)) return { clientOpId: op.clientOpId, status: 'error', error: 'id inválido' };
  const existing = await tx.breeding.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'breedings no encontrado' };
  }

  if (op.action === 'delete') {
    const record = await tx.breeding.update({ where: { id: op.id }, data: { deletedAt: new Date() } });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  // update: terminadas no se editan (paridad con PUT y state-route)
  if (existing.state === 'COMPLETED' || existing.state === 'FAILED') {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'No se puede editar una reproducción completada o fallida' };
  }

  // Máquina de estados (paridad con PATCH /state)
  if (data.state !== undefined && data.state !== existing.state) {
    const allowed = BREEDING_TRANSITIONS[existing.state] ?? [];
    if (!allowed.includes(String(data.state))) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: `Transición inválida: ${existing.state} → ${data.state}` };
    }
    if (data.state === 'FAILED' && !data.failedReason) {
      data.failedReason = 'Reproducción marcada como fallida (sincronización)';
    }
  }

  // Derivados de huevos (paridad con PUT)
  const newSecondEgg = data.secondEggDate !== undefined
    ? (data.secondEggDate as Date | null)
    : existing.secondEggDate;
  if (newSecondEgg) {
    data.expectedHatchDate = new Date(newSecondEgg.getTime() + 17 * 24 * 60 * 60 * 1000);
  } else if (data.secondEggDate !== undefined) {
    data.expectedHatchDate = null;
  }
  const newFirstEgg = data.firstEggDate !== undefined ? (data.firstEggDate as Date | null) : existing.firstEggDate;
  const anyEgg = newFirstEgg || newSecondEgg || existing.firstEggDate || existing.secondEggDate;
  if (data.state === undefined && existing.state === 'CROSS_REGISTERED' && anyEgg) {
    data.state = 'EGGS_LAID';
  }

  const completedNow = data.state === 'COMPLETED';
  const record = await tx.breeding.update({ where: { id: op.id }, data: { ...data, updatedAt: new Date() } });

  if (completedNow) {
    await tx.pigeonProfileHistory.createMany({
      data: [
        { pigeonId: existing.maleId, module: 'BREEDING', action: 'UPDATED', summary: 'Reproducción completada exitosamente', relatedId: op.id },
        { pigeonId: existing.femaleId, module: 'BREEDING', action: 'UPDATED', summary: 'Reproducción completada exitosamente', relatedId: op.id },
      ],
    });
  }

  return { clientOpId: op.clientOpId, status: 'applied', record };
}

// ============================================
// TRANSACCIONES: paridad de seguridad con POST /api/transactions
// ============================================
// La paloma no se crea ni se baja aquí: el cliente envía ANTES la op de
// pigeons correspondiente (FIFO). Aquí solo se valida la propiedad.
async function applyTransactionOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.transactions;

  if (op.action === 'create') {
    const data = pick(op.data, wl.create, wl.dates);
    for (const req of wl.required) {
      if (data[req] === undefined || data[req] === null || data[req] === '') {
        return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
      }
    }
    if (data.type !== 'PURCHASE' && data.type !== 'SALE') {
      return { clientOpId: op.clientOpId, status: 'error', error: 'type debe ser PURCHASE o SALE' };
    }
    if (data.itemType !== 'PIGEON' && data.itemType !== 'ARTICLE') {
      return { clientOpId: op.clientOpId, status: 'error', error: 'itemType debe ser PIGEON o ARTICLE' };
    }
    const value = Number(data.value);
    if (!Number.isFinite(value) || value < 0) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'Valor monetario inválido' };
    }

    // Paloma vinculada: debe ser del usuario (paridad de seguridad REST)
    if (typeof data.pigeonId === 'string' && data.pigeonId) {
      if (!ID_RE.test(data.pigeonId)) {
        return { clientOpId: op.clientOpId, status: 'error', error: 'pigeonId inválido' };
      }
      const pigeon = await tx.pigeon.findUnique({ where: { id: data.pigeonId } });
      if (!pigeon || pigeon.userId !== userId) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'La paloma no existe o no tienes permiso' };
      }
    }

    // Idempotente: si ya existe (reintento), aplicar como actualización
    const existing = op.id ? await tx.transaction.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }
    const record = existing
      ? await tx.transaction.update({ where: { id: existing.id }, data })
      : await tx.transaction.create({ data: { ...data, value, id: op.id, userId } as any });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  // update / delete: camino genérico (whitelist acotada)
  return applyGenericOp(tx, userId, op, tx.transaction, 'transactions');
}

// ============================================
// CATÁLOGO (Fase C1): paridad con POST/DELETE /api/configurable-lists
// ============================================
// create: upsert idempotente por (userId, listType, value) — con el id del
//         cliente si es alta nueva (replay tras crash no duplica).
// delete: deleteMany por (userId, listType, value); record null (la fila
//         desaparece del server — el pull replace la quita del espejo).
async function applyCatalogOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const listTypeKey = String(op.data?.listType ?? '');
  const listType = CATALOG_LIST_TYPES[listTypeKey];
  const value = typeof op.data?.value === 'string' ? op.data.value.trim() : '';

  if (!listType) {
    return { clientOpId: op.clientOpId, status: 'error', error: `listType inválido: "${listTypeKey}"` };
  }
  if (!value) {
    return { clientOpId: op.clientOpId, status: 'error', error: 'value requerido' };
  }

  if (op.action === 'create') {
    // Siguiente sortOrder (misma fórmula que POST /api/configurable-lists)
    const maxSort = await tx.configurableList.aggregate({
      where: { userId, listType },
      _max: { sortOrder: true },
    });
    const nextSort = ((maxSort as { _max?: { sortOrder?: number } })._max?.sortOrder ?? -1) + 1;

    const existing = await tx.configurableList.findUnique({
      where: { userId_listType_value: { userId, listType, value } },
    });
    const item = existing
      ? existing
      : await tx.configurableList.create({
          data: {
            id: op.id && ID_RE.test(op.id) ? op.id : undefined,
            userId,
            listType,
            value,
            sortOrder: nextSort,
          },
        });
    // v4.2.0 (auditoría A1): el record viaja al espejo del cliente —
    // normalizar listType a la clave corta del dominio cliente
    return {
      clientOpId: op.clientOpId,
      status: 'applied',
      record: { ...item, listType: catalogListTypeToShort(item.listType) },
    };
  }

  if (op.action === 'delete') {
    await tx.configurableList.deleteMany({ where: { userId, listType, value } });
    return { clientOpId: op.clientOpId, status: 'applied', record: null };
  }

  return { clientOpId: op.clientOpId, status: 'error', error: 'Acción no soportada para catálogo' };
}

// ============================================
// PERFIL DEL PALOMAR (Fase C1): paridad con PUT /api/settings/profile
// ============================================
// update sobre el usuario autenticado (la op NO necesita id: el userId
// viene del JWT). Devuelve el perfil saneado (campos públicos).
async function applyProfileOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  if (op.action !== 'update') {
    return { clientOpId: op.clientOpId, status: 'error', error: 'Acción no soportada para perfil' };
  }
  const data = pick(op.data, WHITELISTS.profile.update, []);

  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'Usuario no encontrado' };
  }

  const updateData: Record<string, string | null> = {};
  if (data.loftName !== undefined) updateData.loftName = typeof data.loftName === 'string' ? data.loftName.trim() || null : null;
  if (data.username !== undefined) {
    const username = typeof data.username === 'string' ? data.username.trim() : '';
    if (!username) {
      return { clientOpId: op.clientOpId, status: 'error', error: 'El nombre de usuario no puede estar vacío' };
    }
    updateData.username = username;
  }
  if (data.location !== undefined) updateData.location = typeof data.location === 'string' ? data.location.trim() || null : null;
  if (data.loftPhoto !== undefined) updateData.loftPhoto = typeof data.loftPhoto === 'string' ? data.loftPhoto || null : null;

  const updated = await tx.user.update({ where: { id: userId }, data: updateData });
  return {
    clientOpId: op.clientOpId,
    status: 'applied',
    record: {
      id: updated.id,
      username: updated.username,
      loftName: updated.loftName,
      loftPhoto: updated.loftPhoto,
      location: updated.location,
      updatedAt: updated.updatedAt.toISOString(),
    },
  };
}

async function applyGenericOp(
  tx: Tx,
  userId: string,
  op: PushOp,

  model: any,
  label: string
): Promise<OpResult> {
  const wl = WHITELISTS[op.entity];
  const data = pick(op.data, op.action === 'create' ? wl.create : wl.update, wl.dates);

  // ============================================
  // V5 Fase D (P3): validaciones compartidas de las entidades de
  // Capturas pro — corren en create Y update (el campo puede llegar
  // por cualquiera de los dos caminos):
  //   - captures.roundId → jornada del usuario (aislamiento por cuenta)
  //   - captures.windDirection → lista cerrada del motor de velocidad
  //   - rounds.seasonId → temporada del usuario
  //   - rounds.releaseTime → HH:mm (motor puro como validador)
  //   - rounds.status → lista cerrada OPEN|CLOSED
  // ============================================
  const refChecks: Array<{ ok: boolean; error: string }> = [];
  if ((op.entity === 'captures' || op.entity === 'rounds') && data.roundId !== undefined) {
    if (data.roundId === null || data.roundId === '') {
      data.roundId = null;
    } else if (op.entity === 'captures') {
      const round = await tx.round.findFirst({
        where: { id: String(data.roundId), userId, deletedAt: null },
        select: { id: true },
      });
      refChecks.push({
        ok: !!round,
        error: 'La jornada indicada no existe o no es tuya',
      });
    }
  }
  if (op.entity === 'captures' && data.windDirection !== undefined && data.windDirection !== null && String(data.windDirection) !== '') {
    refChecks.push({
      ok: isValidWindDirection(data.windDirection),
      error: 'La dirección del viento debe ser N, NE, E, SE, S, SO, O o NO',
    });
  }
  if (op.entity === 'rounds' && data.seasonId !== undefined) {
    if (data.seasonId === null || data.seasonId === '') {
      data.seasonId = null; // jornada «suelta» → temporada por omisión
    } else {
      const season = await tx.season.findFirst({
        where: { id: String(data.seasonId), userId, deletedAt: null },
        select: { id: true },
      });
      refChecks.push({ ok: !!season, error: 'La temporada indicada no existe o no es tuya' });
    }
  }
  if (op.entity === 'rounds' && data.releaseTime !== undefined && data.releaseTime !== null && String(data.releaseTime) !== '') {
    refChecks.push({ ok: parseHHmm(data.releaseTime) !== null, error: 'La hora de suelta debe tener formato HH:mm' });
  }
  if (op.entity === 'rounds' && data.status !== undefined && data.status !== null) {
    refChecks.push({
      ok: data.status === 'OPEN' || data.status === 'CLOSED',
      error: "El estado de la jornada debe ser 'OPEN' o 'CLOSED'",
    });
  }
  for (const check of refChecks) {
    if (!check.ok) {
      return { clientOpId: op.clientOpId, status: 'error', error: check.error };
    }
  }

  if (op.action === 'create') {
    for (const req of wl.required) {
      if (data[req] === undefined || data[req] === null || data[req] === '') {
        return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
      }
    }
    // v4.3.1 (hallazgo del informe — ownership de capturer): una
    // captura creada offline puede traer capturerPigeonId apuntando
    // a una paloma AJENA — el whitelist lo dejaba pasar crudo y la
    // captura quedaba vinculada a datos de otro usuario. Validar
    // propiedad (y existencia) de la paloma cazadora.
    if (op.entity === 'captures' && typeof data.capturerPigeonId === 'string' && data.capturerPigeonId) {
      const hunter = await tx.pigeon.findFirst({
        where: { id: data.capturerPigeonId, userId, deletedAt: null },
        select: { id: true },
      });
      if (!hunter) {
        return { clientOpId: op.clientOpId, status: 'conflict', error: 'La paloma cazadora no existe en tu palomar' };
      }
    }
    const existing = op.id ? await model.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }
    const record = existing
      ? await model.update({ where: { id: existing.id }, data })
      : await model.create({ data: { ...data, id: op.id, userId } });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  if (!op.id || !ID_RE.test(op.id)) return { clientOpId: op.clientOpId, status: 'error', error: 'id inválido' };
  const existing = await model.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: `${label} no encontrado` };
  }

  if (op.action === 'delete') {
    // Soft delete: tumba para el pull delta de otros dispositivos
    const record = await model.update({ where: { id: op.id }, data: { deletedAt: new Date() } });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  // update: sobre tumba → conflicto (el registro fue borrado en otro lado)
  if (existing.deletedAt) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: `${label} eliminado en el servidor` };
  }
  const record = await model.update({ where: { id: op.id }, data: { ...data, updatedAt: new Date() } });
  return { clientOpId: op.clientOpId, status: 'applied', record };
}

// ============================================
// V5 Fase D (P3-5) — applier de entrenamientos (grupo de ejemplares)
// ============================================
// Patrón de applyTreatmentOp con pacientes: la op lleva `pigeonIds`
// FUERA del whitelist; el applier valida propiedad y crea el pivote
// TrainingPigeon dentro de la MISMA escritura. El update con pigeonIds
// REEMPLAZA el grupo completo (paridad con el PUT REST). El delete es
// soft (tumba) — el historial de entrenamientos del tirón queda legible.
// ============================================
async function applyTrainingOp(tx: Tx, userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.trainings;
  const isCreate = op.action === 'create';
  const data = pick(op.data, isCreate ? wl.create : wl.update, wl.dates);

  // Grupo del tirón: ids válidos, deduped y del usuario
  const rawIds = op.data?.pigeonIds;
  const pigeonIds = Array.isArray(rawIds)
    ? [...new Set(rawIds.filter((p): p is string => typeof p === 'string' && ID_RE.test(p)))]
    : [];
  if (pigeonIds.length > 0) {
    const owned = await tx.pigeon.count({ where: { id: { in: pigeonIds }, userId, deletedAt: null } });
    if (owned !== pigeonIds.length) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Alguno de los ejemplares no existe en tu palomar' };
    }
  }

  if (isCreate) {
    for (const req of wl.required) {
      if (!data[req]) return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
    }
    // El id del op es el id local de la fila (uuid del cliente); el cast
    // refleja que la validación de requeridos YA corrió arriba (mismo
    // patrón de applyTreatmentOp/applyTransactionOp)
    const row = await tx.training.create({
      data: { ...data, ...(op.id ? { id: op.id } : {}), userId } as any,
    });
    if (pigeonIds.length > 0) {
      await tx.trainingPigeon.createMany({
        data: pigeonIds.map((pigeonId) => ({ trainingId: row.id, pigeonId })),
        skipDuplicates: true,
      });
    }
    return { clientOpId: op.clientOpId, status: 'applied', record: { ...row, pigeonIds } };
  }

  if (!op.id || !ID_RE.test(op.id)) return { clientOpId: op.clientOpId, status: 'error', error: 'id inválido' };
  const existing = await tx.training.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'Entrenamiento no encontrado' };
  }

  if (op.action === 'delete') {
    // Soft delete (tumba) — misma regla del resto de entidades
    const record = await tx.training.update({ where: { id: op.id }, data: { deletedAt: new Date() } });
    return { clientOpId: op.clientOpId, status: 'applied', record };
  }

  if (existing.deletedAt) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'Entrenamiento eliminado en el servidor' };
  }

  const row = await tx.training.update({ where: { id: op.id }, data: { ...data, updatedAt: new Date() } });
  // Reemplazo completo del grupo cuando la op trae pigeonIds (la lista
  // del body es la verdad — paridad con la edición de pacientes)
  if (Array.isArray(rawIds)) {
    await tx.trainingPigeon.deleteMany({ where: { trainingId: op.id } });
    if (pigeonIds.length > 0) {
      await tx.trainingPigeon.createMany({
        data: pigeonIds.map((pigeonId) => ({ trainingId: row.id, pigeonId })),
        skipDuplicates: true,
      });
    }
  }
  return { clientOpId: op.clientOpId, status: 'applied', record: { ...row, pigeonIds } };
}

// ============================================
// POST /api/sync/push
// ============================================
export async function POST(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    // v4.7.0 (freemium real): sin paywall global del batch — los
    // updates/deletes son SIEMPRE libres y cada CREATE respeta los
    // límites del plan Free. Un 402 de batch entero envenenaría el
    // outbox del cliente (reintento infinito de ops sanas), así que
    // el rechazo es POR OPERACIÓN (status 'error' → la op pasa a la
    // dead-letter del outbox tras N intentos, como cualquier error
    // de validación).
    const isPremiumUser = await userHasActivePremium(userId);

    const body = await request.json();
    const ops: PushOp[] = Array.isArray(body?.ops) ? body.ops : [];

    if (ops.length === 0) {
      return NextResponse.json({ error: 'Body inválido: se espera { ops: [...] }' }, { status: 400 });
    }
    if (ops.length > MAX_OPS) {
      return NextResponse.json({ error: `Demasiadas operaciones (máx ${MAX_OPS} por batch)` }, { status: 400 });
    }

    // ============================================
    // v4.9.0 (PG-01 + PG-03, auditoría 2026-11-28): TODO el batch
    // corre en UNA transacción interactiva con advisory lock POR
    // USUARIO. Garantías nuevas:
    //
    //  1. ATOMICIDAD: la mutación de negocio y el registro
    //     idempotente (syncOpLog) confirman JUNTOS. Si el proceso
    //     muere a mitad, TODO el batch se revierte y el reintento del
    //     cliente no encuentra el clientOpId → se aplica una sola vez.
    //  2. SIN CARRERA DE IDEMPOTENCIA: dos solicitudes paralelas con
    //     el mismo clientOpId se serializan por el lock; la segunda
    //     ve el log de la primera → 'replayed'.
    //  3. CUOTA FREE ATÓMICA: el conteo por entidad se hace BAJO el
    //     lock — dos solicitudes concurrentes ya no pueden leer el
    //     mismo conteo y superar el límite ambas.
    //
    // Cada op corre dentro de un SAVEPOINT: un error de UNA op se
    // revierte (ROLLBACK TO SAVEPOINT) sin abortar el lote — misma
    // semántica de errores por-op que siempre tuvo el endpoint.
    // ============================================
    const results = await db.$transaction(
      async (tx) => {
        await acquireUserPushLock(tx, userId);

        // Conteo vivo por entidad (solo para Free): BAJO el lock, así
        // que ve exactamente el estado post-commit de cualquier push
        // concurrente del mismo usuario. Arranca en BD y suma los
        // creates YA aprobados en este batch.
        const liveCounts = new Map<FreeTierEntity, number>();
        if (!isPremiumUser) {
          const entities = [...new Set(Object.values(PUSH_QUOTA_ENTITIES))];
          await Promise.all(
            entities.map(async (entity) => {
              liveCounts.set(entity, await countFreeTierEntity(userId, entity, tx));
            })
          );
        }
        // v4.25.0 (auditoría 4.24.0, N-03): el tracker encapsula la
        // reserva Y la liberación — antes el incremento no se revertía
        // cuando la op terminaba error/conflict y consumía cupo fantasma
        // del resto del batch.
        const quota = new BatchQuotaTracker(isPremiumUser, liveCounts, PUSH_QUOTA_ENTITIES);

        // Pre-chequeo de idempotencia en UNA consulta para todo el
        // batch (I-4). Bajo el advisory lock ya no hay ventana de
        // carrera: un reintento concurrente del mismo outbox espera
        // el lock y ve estos registros como 'replayed'.
        const validIds = ops
          .filter((op) => op?.clientOpId && ID_RE.test(op.clientOpId))
          .map((op) => op.clientOpId as string);
        const loggedList = validIds.length
          ? await tx.syncOpLog.findMany({
              where: { clientOpId: { in: validIds } },
              select: { clientOpId: true, userId: true },
            })
          : [];
        const loggedMap = new Map(loggedList.map((l) => [l.clientOpId, l.userId]));

        // Ops a registrar al final del batch (createMany único, I-4)
        const toLog: Array<{
          clientOpId: string;
          userId: string;
          entity: string;
          action: string;
          result: string;
        }> = [];

        // Duplicados del MISMO clientOpId dentro del batch: la primera
        // aparición se procesa; el resto es replay por definición (el
        // outbox FIFO no debería enviarlos, pero defensivamente…)
        const seenInBatch = new Set<string>();

        const batchResults: OpResult[] = [];
        let spIndex = 0;
        for (const op of ops) {
          // Validación estructural
          if (!op?.clientOpId || !ID_RE.test(op.clientOpId)) {
            batchResults.push({ clientOpId: op?.clientOpId || '?', status: 'error', error: 'clientOpId inválido' });
            continue;
          }
          if (!ENTITIES.includes(op.entity) || !ACTIONS.includes(op.action)) {
            batchResults.push({ clientOpId: op.clientOpId, status: 'error', error: 'entity/action inválidos' });
            continue;
          }

          // Duplicado dentro del batch → replayed (la primera aparición ya
          // se procesó/está procesándose arriba en el mismo recorrido FIFO)
          if (seenInBatch.has(op.clientOpId)) {
            batchResults.push({ clientOpId: op.clientOpId, status: 'replayed' });
            continue;
          }
          seenInBatch.add(op.clientOpId);

          // IDEMPOTENCIA: ¿ya aplicada? (mismo usuario; un clientOpId de otro
          // usuario se rechaza como conflicto, nunca se replays cross-user)
          const logged = loggedMap.get(op.clientOpId);
          if (logged) {
            if (logged === userId) {
              batchResults.push({ clientOpId: op.clientOpId, status: 'replayed' });
              continue;
            }
            batchResults.push({ clientOpId: op.clientOpId, status: 'conflict', error: 'Operación registrada por otro usuario' });
            continue;
          }

          // v4.7.0: cuota del plan Free POR OPERACIÓN (create).
          const quotaError = quota.reserve(op);
          if (quotaError) {
            batchResults.push({ clientOpId: op.clientOpId, status: 'error', error: quotaError });
            continue;
          }

          // Aplicar — cada op en su SAVEPOINT (aislamiento por-op:
          // un fallo revierte SOLO esta op y el lote continúa)
          const sp = `sp${++spIndex}`;
          let result: OpResult | undefined;
          // v4.15.0 (PG-04, §2.2): fila actual ANTES de aplicar — doble
          // uso: (a) precondición baseUpdatedAt (stale-write), (b) enriquecer
          // el conflicto que sea con el estado servidor. Se lee DENTRO del
          // savepoint: un fallo de BD leyendo degrada a error por-op (como
          // cualquier apply*), jamás un 500 del lote completo. Solo ops sobre
          // filas existentes (update/delete/remove_patient de entidades con
          // modelo): los creates y el catálogo no tienen versión que leer.
          // Una consulta por op (bajo el advisory lock del usuario: sin
          // carrera con el propio usuario; las filas son por userId, así
          // que tampoco hay escritor cruzado que la haga cambiar a mitad).
          let serverRow: ServerRow | null | undefined;
          await tx.$executeRawUnsafe(`SAVEPOINT ${sp}`);
          try {
            if (PRECONDITION_ACTIONS.includes(op.action) && SERVER_ROW_MODELS[op.entity] !== undefined) {
              serverRow = await readServerRow(tx, op.entity, userId, op);
              // STALE-WRITE (§2.2): la lectura del cliente quedó vieja y la op
              // NO es forzada (force = decisión explícita del resolutor, §2.4)
              // → conflicto con el estado servidor COMPLETO. Se REGISTRA como
              // conflicto en syncOpLog (semántica v4.9.0): el clientOpId queda
              // consumido y el resolutor del cliente re-encola con uno nuevo.
              const base = typeof op.baseUpdatedAt === 'string' && op.baseUpdatedAt ? Date.parse(op.baseUpdatedAt) : NaN;
              if (
                !op.force &&
                serverRow &&
                !Number.isNaN(base) &&
                serverRow.updatedAt.getTime() > base
              ) {
                result = {
                  clientOpId: op.clientOpId,
                  status: 'conflict',
                  reason: 'stale-write',
                  error: 'El registro cambió en el servidor mientras lo editabas en otro dispositivo',
                  server: serverStatePayload(serverRow),
                };
              }
            }
            if (result === undefined) {
              if (op.entity === 'pigeons') {
                result = await applyPigeonOp(tx, userId, op);
              } else if (op.entity === 'treatments') {
                result = await applyTreatmentOp(tx, userId, op);
              } else if (op.entity === 'breedings') {
                result = await applyBreedingOp(tx, userId, op);
              } else if (op.entity === 'transactions') {
                result = await applyTransactionOp(tx, userId, op);
              } else if (op.entity === 'catalog') {
                result = await applyCatalogOp(tx, userId, op);
              } else if (op.entity === 'profile') {
                result = await applyProfileOp(tx, userId, op);
              } else if (op.entity === 'seasons') {
                // V5 Fase D (P3-1): temporadas — CRUD simple validado
                result = await applyGenericOp(tx, userId, op, tx.season, 'Temporada');
              } else if (op.entity === 'rounds') {
                // V5 Fase D (P3-2): jornadas — CRUD con validación de
                // temporada/hora/estado (en applyGenericOp)
                result = await applyGenericOp(tx, userId, op, tx.round, 'Jornada');
              } else if (op.entity === 'trainings') {
                // V5 Fase D (P3-5): entrenamientos — grupo de ejemplares
                result = await applyTrainingOp(tx, userId, op);
              } else {
                result = await applyGenericOp(tx, userId, op, tx.capture, 'captures');
              }
            }
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT ${sp}`);
          } catch (err) {
            // El savepoint revierte lo escrito por ESTA op (no el lote)
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT ${sp}`);
            console.error(`Error aplicando op ${op.entity}/${op.action}:`, err);
            result = { clientOpId: op.clientOpId, status: 'error', error: 'Error interno aplicando la operación' };
          }
          // Defensivo (tipado): toda rama asigna, esto solo satisface al CFA
          if (!result) {
            result = { clientOpId: op.clientOpId, status: 'error', error: 'Error interno aplicando la operación' };
          }

          // v4.15.0 (PG-04, §2.2): conflicto enriquecido — todo conflicto de
          // una op con fila leída viaja con el estado servidor (viva o
          // borrada): el resolutor del cliente necesita la fila actual para
          // el diff campo a campo, o la señal de "eliminada en el servidor"
          // para ofrecer re-crear en vez de forzar. La fila ajena jamás
          // viaja (readServerRow la filtra antes de llegar aquí).
          if (result.status === 'conflict' && serverRow !== undefined) {
            result.server = serverStatePayload(serverRow);
          }

          // v4.25.0 (auditoría 4.24.0, N-03): la op reservó cupo en
          // quota.reserve() ANTES de aplicarse; si NO terminó applied
          // (error de validación, conflict stale-write o excepción), el
          // cupo NO se consumió en BD — devolverlo para que las ops
          // válidas siguientes del mismo batch no reciban un rechazo
          // falso. Solo 'applied' deja la reserva consumida ('replayed'
          // nunca reservó: el pre-chequeo de idempotencia salta antes).
          if (result.status === 'error' || result.status === 'conflict') {
            quota.release(op);
          }

          // Encolar para el log de fin de batch (applied/conflict;
          // errors y duplicados se reintentan o van a dead-letter
          // desde el cliente según su política). I-4: UN createMany.
          if (result.status === 'applied' || result.status === 'conflict') {
            toLog.push({
              clientOpId: op.clientOpId,
              userId,
              entity: op.entity,
              action: op.action,
              result: result.status,
            });
          }
          batchResults.push(result);
        }

        // Registro del batch en UNA escritura (I-4). Bajo el lock por
        // usuario no hay carrera; el savepoint protege el caso raro
        // de un clientOpId insertado por OTRO usuario entre el
        // pre-chequeo y aquí (unique constraint) — se responde
        // 'replayed' op a op sin abortar el lote.
        if (toLog.length > 0) {
          await tx.$executeRawUnsafe(`SAVEPOINT splog`);
          try {
            await tx.syncOpLog.createMany({ data: toLog });
            await tx.$executeRawUnsafe(`RELEASE SAVEPOINT splog`);
          } catch {
            await tx.$executeRawUnsafe(`ROLLBACK TO SAVEPOINT splog`);
            for (const entry of toLog) {
              try {
                await tx.syncOpLog.create({ data: entry });
              } catch {
                // Carrera de reintentos: ya la registró otro intento → replay seguro
                const idx = batchResults.findIndex((r) => r.clientOpId === entry.clientOpId);
                if (idx >= 0) batchResults[idx] = { clientOpId: entry.clientOpId, status: 'replayed' };
              }
            }
          }
        }

        return batchResults;
      },
      // Batches de hasta 200 ops con varias consultas por op: margen
      // amplio frente al timeout por defecto (5 s) de las tx
      // interactivas. maxDuration del endpoint: 60 s (vercel.json).
      { timeout: 45_000, maxWait: 10_000 }
    );

    return NextResponse.json({ results, serverTime: new Date().toISOString() });
  } catch (error) {
    console.error('Error en sync push:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al sincronizar (push)' },
      { status: 500 }
    );
  }
}
