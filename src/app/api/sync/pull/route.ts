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

// V5 Fase D (P3): las 3 entidades nuevas de Capturas pro —
// temporadas, jornadas y entrenamientos — viajan en el MISMO delta
// (mismos índices (userId, updatedAt), misma ventana BATCH_LIMIT y el
// mismo desempate de borde. Los entrenamientos aplanan sus pigeonIds
// (patrón del pull de tratamientos P1-05).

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

    // v4.3.13 (P0-3, verificación externa 2026-11-24): orden compuesto
    // (updatedAt asc, id asc) — determinista ante >500 filas con el
    // MISMO updatedAt. Además, cuando una entidad trunca en el límite,
    // se entregan TAMBIÉN las filas del mismo updatedAt que quedaron
    // fuera (segunda consulta por timestamp de borde con id > último
    // id entregado) — el cliente pagina con updatedAt > cursor y las
    // filas de mismo timestamp pero mayor id quedaban excluidas para
    // siempre.
    const where = {
      userId,
      ...(since ? { updatedAt: { gt: since } } : {}),
    };

    // Consulta delta de las 5 entidades sincronizadas + las 3 de la
    // V5 Fase D (incluye tumbas)
    const [pigeons, breedings, captures, treatmentsRaw, transactions, seasons, rounds, trainingsRaw, catalog, profile] = await Promise.all([
      db.pigeon.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      db.breeding.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      db.capture.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      // v4.3.13 (P1-05, verificación externa 2026-11-24): el pull de
      // tratamientos ahora incluye treatmentPigeons (solo pigeonId) —
      // antes el espejo local conservaba el enriquecimiento viejo y un
      // paciente quitado desde OTRO dispositivo se quedaba visible para
      // siempre (mergedPut preservaba claves solo-locales). Con
      // pigeonIds DEL SERVIDOR en la fila, el merge del cliente reemplaza
      // la lista real: la clave del server manda (mergedPut: {...prev, ...r}).
      db.treatment.findMany({
        where,
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: BATCH_LIMIT,
        include: { treatmentPigeons: { select: { pigeonId: true } } },
      }),
      db.transaction.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      // V5 Fase D (P3-1): temporadas — delta por (userId, updatedAt)
      db.season.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      // V5 Fase D (P3-2): jornadas — delta por (userId, updatedAt)
      db.round.findMany({ where, orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }], take: BATCH_LIMIT }),
      // V5 Fase D (P3-5): entrenamientos — delta con su grupo (pivote)
      db.training.findMany({
        where,
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: BATCH_LIMIT,
        include: { pigeons: { select: { pigeonId: true } } },
      }),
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

    // Desempate P0-3: completar el borde de cada entidad truncada.
    // Si take agotó en filas del MISMO updatedAt, traer las restantes
    // de ese timestamp con id > último entregado (mismo orden compuesto).
    async function completeTieEdge<T extends { id: string; updatedAt: Date }>(
      table: 'pigeon' | 'breeding' | 'capture' | 'treatment' | 'transaction' | 'season' | 'round' | 'training',
      rows: T[]
    ): Promise<T[]> {
      if (rows.length < BATCH_LIMIT) return rows;
      const last = rows[rows.length - 1];
      const edgeWhere = {
        ...where,
        updatedAt: last.updatedAt,
        id: { gt: last.id },
      };
      // El include de pacientes solo aplica a treatments (Fase D: el de
      // participantes a trainings)
      const extra = (await (db[table] as any).findMany({
        where: edgeWhere,
        orderBy: [{ updatedAt: 'asc' }, { id: 'asc' }],
        take: BATCH_LIMIT * 2,
        ...(table === 'treatment' ? { include: { treatmentPigeons: { select: { pigeonId: true } } } } : {}),
        ...(table === 'training' ? { include: { pigeons: { select: { pigeonId: true } } } } : {}),
      })) as T[];
      return extra.length > 0 ? [...rows, ...extra] : rows;
    }

    const [pigeonsFull, breedingsFull, capturesFull, treatmentsFull, transactionsFull, seasonsFull, roundsFull, trainingsFull] = await Promise.all([
      completeTieEdge('pigeon', pigeons),
      completeTieEdge('breeding', breedings),
      completeTieEdge('capture', captures),
      completeTieEdge('treatment', treatmentsRaw),
      completeTieEdge('transaction', transactions),
      completeTieEdge('season', seasons),
      completeTieEdge('round', rounds),
      completeTieEdge('training', trainingsRaw),
    ]);

    // Aplanar pigeonIds del servidor dentro de la fila del tratamiento
    // (el cliente ya sabe resolverlos vía adapters.ts toTreatmentData).
    // Se aplana al FINAL (sobre el lote con el borde desempatado incluido).
    // v4.3.14 (P1-05, 3ª verificación): la fila del servidor INVALIDA el
    // enriquecimiento local `pigeons` (cacheado de un GET REST anterior)
    // — antes el merge { ...prev, ...r } conservaba prev.pigeons y el
    // adaptador prefería esa lista vieja sobre los pigeonIds del server;
    // un paciente quitado en otro dispositivo seguía visible aquí.
    // Con pigeons: undefined, el merge elide la clave y el adaptador
    // resuelve por pigeonIds (la lista REAL del servidor).
    const treatments = treatmentsFull.map((t) => ({
      ...t,
      pigeonIds: (t as { treatmentPigeons?: { pigeonId: string }[] }).treatmentPigeons?.map((tp) => tp.pigeonId) ?? [],
      treatmentPigeons: undefined,
      pigeons: undefined,
    }));

    // V5 Fase D (P3-5): entrenamientos con el grupo aplanado (patrón del
    // pull de tratamientos: la fila del servidor INVALIDA el enriquecimiento
    // local `pigeons` para que el merge del cliente resuelva por pigeonIds)
    const trainings = trainingsFull.map((t) => ({
      ...t,
      pigeonIds: (t as { pigeons?: { pigeonId: string }[] }).pigeons?.map((tp) => tp.pigeonId) ?? [],
      pigeons: undefined,
    }));

    // Época de sync: si cambia, el cliente limpia su BD local y re-pulla
    const syncState = await db.syncState.upsert({
      where: { userId },
      create: { userId, lastPullAt: new Date() },
      update: { lastPullAt: new Date() },
    });

    // Nuevo cursor: la marca temporal más alta devuelta (incluye catálogo y
    // perfil — monotonía global del cursor)
    const all = [
      ...pigeonsFull,
      ...breedingsFull,
      ...capturesFull,
      ...treatments,
      ...transactionsFull,
      ...seasonsFull,
      ...roundsFull,
      ...trainings,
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
    // v4.3.13 (P0-3): una entidad cuenta como truncada SOLO si su lote
    // terminó por límite ANTES del desempate (rows.length === BATCH_LIMIT
    // en la primera consulta); tras completeTieEdge el borde del
    // timestamp está íntegro, así que el cursor por updatedAt ya no
    // excluye nada.
    const truncatedMax: Date[] = [];
    if (pigeons.length === BATCH_LIMIT) truncatedMax.push(pigeons[pigeons.length - 1].updatedAt);
    if (breedings.length === BATCH_LIMIT) truncatedMax.push(breedings[breedings.length - 1].updatedAt);
    if (captures.length === BATCH_LIMIT) truncatedMax.push(captures[captures.length - 1].updatedAt);
    if (treatmentsRaw.length === BATCH_LIMIT) truncatedMax.push(treatmentsRaw[treatmentsRaw.length - 1].updatedAt);
    if (transactions.length === BATCH_LIMIT) truncatedMax.push(transactions[transactions.length - 1].updatedAt);
    // V5 Fase D: las 3 entidades nuevas cuentan para el cursor seguro
    if (seasons.length === BATCH_LIMIT) truncatedMax.push(seasons[seasons.length - 1].updatedAt);
    if (rounds.length === BATCH_LIMIT) truncatedMax.push(rounds[rounds.length - 1].updatedAt);
    if (trainingsRaw.length === BATCH_LIMIT) truncatedMax.push(trainingsRaw[trainingsRaw.length - 1].updatedAt);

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

    // hasMore: página original agotada por límite (el cliente sigue
    // paginando con since=cursor; el borde de empates ya se entregó)
    const hasMore =
      pigeons.length === BATCH_LIMIT ||
      breedings.length === BATCH_LIMIT ||
      captures.length === BATCH_LIMIT ||
      treatmentsRaw.length === BATCH_LIMIT ||
      transactions.length === BATCH_LIMIT ||
      seasons.length === BATCH_LIMIT ||
      rounds.length === BATCH_LIMIT ||
      trainingsRaw.length === BATCH_LIMIT;

    // v4.2.0 (auditoría A1): el espejo del cliente filtra por CLAVE
    // CORTA ('colors'…) — devolver el enum crudo de Prisma rompía
    // getCatalogValues/catalogDelete (Fase C1 muerta tras el 1er pull).
    const catalogShort = catalog.map((r) => ({ ...r, listType: catalogListTypeToShort(r.listType) }));

    return NextResponse.json({
      cursor,
      epoch: syncState.epoch,
      hasMore,
      entities: {
        pigeons: pigeonsFull,
        breedings: breedingsFull,
        captures: capturesFull,
        treatments,
        transactions: transactionsFull,
        // V5 Fase D (P3): espejo offline del ciclo de temporada →
        // jornada → captura + entrenamientos (criterio de salida)
        seasons: seasonsFull,
        rounds: roundsFull,
        trainings,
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
