// ============================================
// API: /api/sync/pull - Descarga delta (sync offline, v3.8.0)
// ============================================
// GET - Devuelve los registros modificados del usuario desde el cursor
//      indicado, incluyendo TUMBAS (deletedAt) para que el cliente
//      elimine su copia local. Por usuario, autenticado.
//
// Query params:
//   - since: ISO timestamp del último cursor del cliente (omitir = full pull)
//
// Respuesta:
//   {
//     cursor: ISO — nuevo cursor (max updatedAt devuelto),
//     epoch: number — época de sync (cambio => el cliente debe limpiar su BD local),
//     hasMore: boolean — true si algún entidad llegó al límite por lote,
//     entities: { pigeons: [...], breedings: [...], captures: [...],
//                 treatments: [...], transactions: [...],
//                 catalog: [...], profile: [...] }
//   }
//
// v4.1.0 (Fase C1): además del delta de las 5 entidades, cada pull incluye
// DOS pseudo-entidades COMPLETAS (sin delta — son pequeñas):
//   - catalog: todos los ítems vivos de ConfigurableList del usuario
//     (el cliente reemplaza su espejo: los borrados hechos desde cualquier
//     dispositivo se reflejan al reconectar).
//   - profile: el perfil del palomar (User) con campos públicos. Siempre
//     viaja el último estado (LWW del lado del server).
// Ambas cuentan para el cálculo del cursor (monotonía global).
//
// Diseño: cursor monótono por updatedAt (asc). Duplicados entre lotes son
// inofensivos (el cliente hace upsert por id). Registros con la MISMA
// marca temporal que el cursor pueden re-enviarse (idempotente) pero nunca
// omitirse.
// ============================================
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { catalogListTypeToShort } from '@/lib/catalog-lists';
import { extractUserId } from '@/lib/auth';

// Límite por lote y entidad: 500 registros (~un palomar completo por lote)
const BATCH_LIMIT = 500;

export async function GET(request: NextRequest) {
  try {
    const userId = await extractUserId(request);

    // SEGURIDAD (Fase 0): sin autenticación válida no hay datos
    if (!userId) {
      return NextResponse.json(
        { error: 'No autorizado: se requiere autenticación válida' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const sinceParam = searchParams.get('since');
    const since = sinceParam ? new Date(sinceParam) : null;
    // Validar el cursor: una fecha inválida se trata como full pull
    if (sinceParam && (!since || isNaN(since.getTime()))) {
      return NextResponse.json(
        { error: 'Parámetro "since" inválido: debe ser un ISO timestamp' },
        { status: 400 }
      );
    }

    const where = {
      userId,
      ...(since ? { updatedAt: { gt: since } } : {}),
    };

    // Consulta delta de las 5 entidades sincronizadas (incluye tumbas)
    const [pigeons, breedings, captures, treatments, transactions, catalog, profile] = await Promise.all([
      db.pigeon.findMany({ where, orderBy: { updatedAt: 'asc' }, take: BATCH_LIMIT }),
      db.breeding.findMany({ where, orderBy: { updatedAt: 'asc' }, take: BATCH_LIMIT }),
      db.capture.findMany({ where, orderBy: { updatedAt: 'asc' }, take: BATCH_LIMIT }),
      db.treatment.findMany({ where, orderBy: { updatedAt: 'asc' }, take: BATCH_LIMIT }),
      db.transaction.findMany({ where, orderBy: { updatedAt: 'asc' }, take: BATCH_LIMIT }),
      // v4.1.0 (Fase C1): catálogo completo (sin delta — decenas de ítems)
      db.configurableList.findMany({
        where: { userId },
        orderBy: { sortOrder: 'asc' },
        select: { id: true, listType: true, value: true, sortOrder: true, createdAt: true, updatedAt: true },
      }),
      // v4.1.0 (Fase C1): perfil del palomar (campos públicos)
      db.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, loftName: true, loftPhoto: true, location: true, updatedAt: true },
      }),
    ]);

    // Época de sync: si cambia, el cliente limpia su BD local y re-pulla
    const syncState = await db.syncState.upsert({
      where: { userId },
      create: { userId, lastPullAt: new Date() },
      update: { lastPullAt: new Date() },
    });

    // Nuevo cursor: la marca temporal más alta devuelta (incluye catálogo y
    // perfil — monotonía global del cursor)
    const all = [
      ...pigeons,
      ...breedings,
      ...captures,
      ...treatments,
      ...transactions,
      ...catalog,
      ...(profile ? [profile] : []),
    ];
    const maxUpdated = all.reduce<Date | null>(
      (acc, r) => (!acc || r.updatedAt > acc ? r.updatedAt : acc),
      null
    );
    // v4.3.1 (hallazgo #3): ANTES el cursor era el max global de TODAS las
    // filas devueltas. Si una entidad se truncaba en su take y otra devolvía
    // filas más nuevas, el cursor saltaba y las filas no entregadas de la
    // entidad truncada quedaban excluidas PARA SIEMPRE (el cliente pagina
    // con since=P y el where es updatedAt > since).
    // Corrección: el cursor solo avanza hasta el mínimo de los máximos de
    // las entidades TRUNCADAS (las que llegaron al límite del lote). Si
    // ninguna se truncó, el max global es seguro.
    const truncatedMax: Date[] = [];
    if (pigeons.length === BATCH_LIMIT) truncatedMax.push(pigeons[pigeons.length - 1].updatedAt);
    if (breedings.length === BATCH_LIMIT) truncatedMax.push(breedings[breedings.length - 1].updatedAt);
    if (captures.length === BATCH_LIMIT) truncatedMax.push(captures[captures.length - 1].updatedAt);
    if (treatments.length === BATCH_LIMIT) truncatedMax.push(treatments[treatments.length - 1].updatedAt);
    if (transactions.length === BATCH_LIMIT) truncatedMax.push(transactions[transactions.length - 1].updatedAt);

    let cursorIso: string;
    if (truncatedMax.length > 0 && maxUpdated) {
      const safeCursor = truncatedMax.reduce((min, d) => (d < min ? d : min));
      const floor = since ?? safeCursor;
      const bounded = safeCursor < floor ? floor : safeCursor;
      cursorIso = bounded.toISOString();
    } else {
      cursorIso = maxUpdated
        ? maxUpdated.toISOString()
        : (since ? since.toISOString() : new Date().toISOString());
    }
    const cursor = cursorIso;

    const hasMore =
      pigeons.length === BATCH_LIMIT ||
      breedings.length === BATCH_LIMIT ||
      captures.length === BATCH_LIMIT ||
      treatments.length === BATCH_LIMIT ||
      transactions.length === BATCH_LIMIT;

    // v4.2.0 (auditoría A1): el espejo del cliente filtra por CLAVE
    // CORTA ('colors'…) — devolver el enum crudo de Prisma rompía
    // getCatalogValues/catalogDelete (Fase C1 muerta tras el 1er pull).
    const catalogShort = catalog.map((r) => ({ ...r, listType: catalogListTypeToShort(r.listType) }));

    return NextResponse.json({
      cursor,
      epoch: syncState.epoch,
      hasMore,
      entities: {
        pigeons,
        breedings,
        captures,
        treatments,
        transactions,
        catalog: catalogShort, // v4.1.0 (Fase C1): lista completa (claves cortas)
        profile: profile ? [profile] : [], // v4.1.0 (Fase C1): registro único
      },
    });
  } catch (error) {
    console.error('Error en sync pull:', error);
    return NextResponse.json(
      { error: 'Error interno del servidor al sincronizar (pull)' },
      { status: 500 }
    );
  }
}
