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
//   - transactions de compra de paloma: el cliente debe enviar ANTES la op
//     de creación de la paloma (FIFO del outbox lo garantiza); este handler
//     no crea palomas implícitas.
//   - treatments creados offline: se registra el tratamiento; los planes de
//     notificación solo se generan en el flujo online (documentado).
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { extractUserId } from '@/lib/auth';

// ============================================
// Tipos y validación
// ============================================
type Entity = 'pigeons' | 'breedings' | 'captures' | 'treatments' | 'transactions';
type Action = 'create' | 'update' | 'delete';

interface PushOp {
  clientOpId: string;
  entity: Entity;
  action: Action;
  id?: string;
  data?: Record<string, unknown>;
}

interface OpResult {
  clientOpId: string;
  status: 'applied' | 'replayed' | 'conflict' | 'error';
  record?: unknown;
  error?: string;
}

const ENTITIES: Entity[] = ['pigeons', 'breedings', 'captures', 'treatments', 'transactions'];
const ACTIONS: Action[] = ['create', 'update', 'delete'];
// ID generado por el cliente (uuid/cuid): longitud y charset acotados
const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_OPS = 200;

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
    create: ['name', 'color', 'breed', 'sex', 'birthDate', 'role', 'motherId', 'fatherId', 'photo', 'observations'],
    update: ['name', 'color', 'breed', 'sex', 'birthDate', 'role', 'motherId', 'fatherId', 'photo', 'observations', 'status', 'bajaType', 'bajaDate', 'bajaReason'],
    dates: ['birthDate', 'bajaDate'],
    required: ['name', 'color', 'sex', 'role'],
  },
  breedings: {
    create: ['maleId', 'femaleId', 'fosterMaleId', 'fosterFemaleId', 'useFosters', 'firstEggDate', 'secondEggDate', 'notes'],
    update: ['state', 'firstEggDate', 'secondEggDate', 'notes', 'useFosters', 'fosterMaleId', 'fosterFemaleId'],
    dates: ['firstEggDate', 'secondEggDate'],
    required: ['maleId', 'femaleId'],
  },
  captures: {
    create: ['capturerPigeonId', 'capturedName', 'ringNumber', 'capturedColor', 'capturedSex', 'capturedBreed', 'captureDate', 'captureTime', 'weatherConditions', 'observations'],
    update: ['capturedName', 'ringNumber', 'capturedColor', 'capturedSex', 'capturedBreed', 'captureDate', 'captureTime', 'weatherConditions', 'observations'],
    dates: ['captureDate'],
    required: ['capturerPigeonId', 'capturedName', 'capturedColor', 'captureDate'],
  },
  treatments: {
    create: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate', 'veterinarian', 'observations', 'isAllLoft'],
    update: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate', 'veterinarian', 'observations', 'isAllLoft'],
    dates: ['startDate', 'endDate'],
    required: ['disease', 'medication', 'dosage', 'frequency', 'startDate', 'endDate'],
  },
  transactions: {
    create: ['type', 'itemType', 'pigeonId', 'pigeonName', 'pigeonColor', 'pigeonSex', 'pigeonRole', 'pigeonObservations', 'articleName', 'articleCategory', 'articleDescription', 'value', 'contact', 'observations'],
    update: ['value', 'contact', 'observations', 'articleName', 'articleCategory', 'articleDescription'],
    dates: [],
    required: ['type', 'itemType', 'value'],
  },
};

// ============================================
// Aplicación de una operación por entidad
// ============================================
async function applyPigeonOp(userId: string, op: PushOp): Promise<OpResult> {
  const wl = WHITELISTS.pigeons;
  const data = pick(op.data, op.action === 'create' ? wl.create : wl.update, wl.dates);

  if (op.action === 'create') {
    for (const req of wl.required) {
      if (!data[req]) return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
    }
    // Fechas de edición condicional (paridad con POST /api/pigeons)
    if (data.birthDate) {
      const birth = data.birthDate as Date;
      data.colorEditableAt = new Date(birth.getTime() + 15 * 24 * 60 * 60 * 1000);
      data.sexEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
      data.roleEditableAt = new Date(birth.getTime() + 90 * 24 * 60 * 60 * 1000);
    }
    // Idempotente: si ya existe (reintento), aplicar como actualización
    const existing = op.id ? await db.pigeon.findUnique({ where: { id: op.id } }) : null;
    if (existing && existing.userId !== userId) {
      return { clientOpId: op.clientOpId, status: 'conflict', error: 'Recurso ajeno' };
    }
    const pigeon = existing
      ? await db.pigeon.update({ where: { id: existing.id }, data })
      : await db.pigeon.create({ data: { ...(data as any), id: op.id, userId } });

    await db.pigeonProfileHistory.create({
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
  const existing = await db.pigeon.findUnique({ where: { id: op.id } });
  if (!existing || existing.userId !== userId) {
    return { clientOpId: op.clientOpId, status: 'conflict', error: 'Paloma no encontrada' };
  }

  if (op.action === 'delete') {
    // BAJA (paridad con DELETE /api/pigeons/[id]): status INACTIVE + historial.
    // Idempotente: volver a dar de baja una INACTIVE es un no-op inofensivo.
    const pigeon = await db.pigeon.update({
      where: { id: op.id },
      data: { status: 'INACTIVE' },
    });
    await db.pigeonProfileHistory.create({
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
  const pigeon = await db.pigeon.update({ where: { id: op.id }, data });
  return { clientOpId: op.clientOpId, status: 'applied', record: pigeon };
}

async function applyGenericOp(
  userId: string,
  op: PushOp,
   
  model: any,
  label: string
): Promise<OpResult> {
  const wl = WHITELISTS[op.entity];
  const data = pick(op.data, op.action === 'create' ? wl.create : wl.update, wl.dates);

  if (op.action === 'create') {
    for (const req of wl.required) {
      if (data[req] === undefined || data[req] === null || data[req] === '') {
        return { clientOpId: op.clientOpId, status: 'error', error: `Campo requerido: ${req}` };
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

    const body = await request.json();
    const ops: PushOp[] = Array.isArray(body?.ops) ? body.ops : [];

    if (ops.length === 0) {
      return NextResponse.json({ error: 'Body inválido: se espera { ops: [...] }' }, { status: 400 });
    }
    if (ops.length > MAX_OPS) {
      return NextResponse.json({ error: `Demasiadas operaciones (máx ${MAX_OPS} por batch)` }, { status: 400 });
    }

    const results: OpResult[] = [];
    for (const op of ops) {
      // Validación estructural
      if (!op?.clientOpId || !ID_RE.test(op.clientOpId)) {
        results.push({ clientOpId: op?.clientOpId || '?', status: 'error', error: 'clientOpId inválido' });
        continue;
      }
      if (!ENTITIES.includes(op.entity) || !ACTIONS.includes(op.action)) {
        results.push({ clientOpId: op.clientOpId, status: 'error', error: 'entity/action inválidos' });
        continue;
      }

      // IDEMPOTENCIA: ¿ya aplicada? (mismo usuario; un clientOpId de otro
      // usuario se rechaza como conflicto, nunca se replays cross-user)
      const logged = await db.syncOpLog.findUnique({ where: { clientOpId: op.clientOpId } });
      if (logged) {
        if (logged.userId === userId) {
          results.push({ clientOpId: op.clientOpId, status: 'replayed' });
          continue;
        }
        results.push({ clientOpId: op.clientOpId, status: 'conflict', error: 'Operación registrada por otro usuario' });
        continue;
      }

      // Aplicar
      let result: OpResult;
      try {
        if (op.entity === 'pigeons') {
          result = await applyPigeonOp(userId, op);
        } else {
          const model = (db as unknown as Record<string, unknown>)[
            op.entity === 'breedings' ? 'breeding' : op.entity === 'captures' ? 'capture' : op.entity === 'treatments' ? 'treatment' : 'transaction'
          ];
          result = await applyGenericOp(userId, op, model, op.entity);
        }
      } catch (err) {
        console.error(`Error aplicando op ${op.entity}/${op.action}:`, err);
        result = { clientOpId: op.clientOpId, status: 'error', error: 'Error interno aplicando la operación' };
      }

      // Registrar en el log solo ops aplicadas (errors/conflicts se reintentan
      // o se descartan desde el cliente según su política)
      if (result.status === 'applied' || result.status === 'conflict') {
        try {
          await db.syncOpLog.create({
            data: { clientOpId: op.clientOpId, userId, entity: op.entity, action: op.action, result: result.status },
          });
        } catch {
          // Carrera de reintentos: ya la registró otro intento → replay seguro
          results.push({ clientOpId: op.clientOpId, status: 'replayed' });
          continue;
        }
      }
      results.push(result);
    }

    return NextResponse.json({ results, serverTime: new Date().toISOString() });
  } catch (error) {
    console.error('Error en sync push:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al sincronizar (push)' },
      { status: 500 }
    );
  }
}
