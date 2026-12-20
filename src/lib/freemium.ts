// ============================================
// FREEMIUM REAL - PalomaGest v4.7.0
// ============================================
// Modelo de monetización (directriz del dueño): la app es GRATUITA
// con funciones y registros limitados — el plan Free permite
// administrar un palomar real de tamaño amateur; el plan Pro
// (licencia anual) abre TODO sin límites.
//
//   Plan Free (para siempre, sin caducidad):
//     · 8 palomas · 2 reproducciones · 2 tratamientos
//     · 2 capturas · 2 transacciones (compra-venta)
//     · 2 publicaciones del mercado común
//     · Funciones Pro bloqueadas: Estadísticas avanzadas y
//       respaldo (exportar/importar datos)
//   Plan Pro (licencia anual):
//     · Registros ILIMITADOS en todos los módulos
//     · Estadísticas avanzadas + respaldo/exportación
//     · Todo lo demás de la app, igual
//
// FILOSOFÍA de los límites (coherente en todas las entidades):
//   - Cuentan los registros NO eliminados (soft delete libera el
//     hueco): las palomas con baja (INACTIVE) siguen contando como
//     historial, borrar de verdad libera el cupo.
//   - Solo se verifica la CREACIÓN (POST): editar y borrar es SIEMPRE
//     libre — el usuario Free gestiona sus registros dentro del cupo.
//   - Usuarios Free que ya tenían MÁS registros que el límite
//     (p. ej. trial vencido con 20 palomas): NO pierden nada — sus
//     datos siguen visibles y editables; solo no pueden crear más.
// ============================================
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { userHasActivePremium } from '@/lib/license-guard';
import type { Prisma } from '@/generated/prisma/client';

/** Cliente Prisma (db o cliente transaccional). */
export type PrismaTxLike = Prisma.TransactionClient;

// ============================================
// Límites del plan Free (fuente única)
// ============================================
export type FreeTierEntity =
  | 'pigeon'
  | 'breeding'
  | 'treatment'
  | 'capture'
  | 'transaction'
  | 'marketListing'
  // V5 Fase C (plan V5 §6.2 P2-1): calendario sanitario «Free básico /
  // Pro completo» — Free administra 1 plan preventivo ACTIVO; Pro es
  // ilimitado (varios ciclos por temporada).
  | 'healthProtocol'
  // V5 Fase D (plan V5 §6.3 P3): capturas pro «Free básico / Pro
  // completo» — Free arma 2 temporadas y 4 jornadas abiertas (el
  // ciclo de temporada/jornada/captura completo funciona en Free,
  // acotado), registra 2 entrenamientos y el resto sin límite.
  | 'season'
  | 'round'
  | 'training'
  // V5 Fase E (plan V5 §6.4 P4-1): liga digital «Free básico / Club
  // completo» — Free funda 1 club (organiza su comunidad local); la
  // licencia Pro/Club, ilimitados. Miembros invitados NO gastan cuota
  // (el club cuenta para quien lo funda).
  | 'club'
  // V5 Fase F (plan V5 §6.6 P6-5): «se busca» comunitaria — Free
  // mantiene 2 alertas ACTIVAS (al encontrar/cancelar la paloma se
  // libera el cupo); Pro ilimitado.
  | 'lostAlert'
  // V5 Fase H (plan V5 §5 P7-2): telemetría «Free básico / Pro
  // completo» — Free importa 2 pistas GPS (prueba el ciclo de suelta
  // con su reloj); Pro ilimitado. La pista es función ONLINE (no
  // gasta espejo offline): el conteo es de filas de GpsTrack.
  | 'gpsTrack';

export const FREE_TIER_LIMITS: Record<FreeTierEntity, number> = {
  pigeon: 8,
  breeding: 2,
  treatment: 2,
  capture: 2,
  transaction: 2,
  marketListing: 2,
  healthProtocol: 1,
  season: 2,
  round: 4,
  training: 2,
  club: 1,
  lostAlert: 2,
  gpsTrack: 2,
};

/** Etiqueta legible de cada entidad (mensajes de la API y la UI). */
export const FREE_TIER_LABELS: Record<FreeTierEntity, string> = {
  pigeon: 'palomas',
  breeding: 'reproducciones',
  treatment: 'tratamientos',
  capture: 'capturas',
  transaction: 'transacciones de compra-venta',
  marketListing: 'publicaciones del mercado',
  healthProtocol: 'planes preventivos activos del calendario sanitario',
  season: 'temporadas',
  round: 'jornadas abiertas',
  training: 'entrenamientos',
  club: 'clubes fundados',
  lostAlert: 'alertas «se busca» activas',
  gpsTrack: 'pistas GPS de telemetría',
};

// ============================================
// Funciones exclusivas del plan Pro
// ============================================
export type ProFeature =
  | 'estadisticas'
  | 'export'
  | 'import'
  | 'stock'
  // V5 Fase F (plan V5 §6.6): funciones Pro del pilar comunidad —
  // publicar subastas (P6-2, «Todos — publicar: Pro»), destacar
  // anuncios del mercado (P6-4) y el perfil público del palomar (P6-1).
  | 'auction'
  | 'featured'
  | 'publicProfile'
  // V5 Fase G (plan V5 §6.5): el copiloto IA es función del plan Pro
  // con límite diario razonable (plan §7.3).
  | 'copilot'
  // V5 Fase H (plan V5 §5 P7-1): la API v1 de integración es función
  // del plan Pro — el acceso programático (tokens) es la pieza que
  // un integrador/criador con scripts compra; las pistas GPS y el CSV
  // siguen las cuotas normales de su pilar.
  | 'api';

export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  estadisticas: 'Estadísticas avanzadas',
  export: 'Exportar respaldo de datos',
  import: 'Importar respaldo de datos',
  // V5 Fase C (plan V5 §6.2 P2-3): el botiquín con vencimientos y
  // consumo derivado es la función Pro del pilar salud.
  stock: 'Stock de medicamentos (botiquín)',
  // V5 Fase F (plan V5 §6.6 P6-2): publicar subastas es Pro (pujar es
  // de todos — la plaza necesita vendedores de confianza).
  auction: 'Publicar subastas',
  // V5 Fase F (P6-4): anuncio destacado por tiempo limitado en el mercado.
  featured: 'Destacar anuncios del mercado',
  // V5 Fase F (P6-1): la página pública del palomar (/loft/[slug]).
  publicProfile: 'Perfil público del palomar',
  // V5 Fase G (P5): el asistente conversacional sobre los datos reales
  // del palomar, con límite diario de consultas.
  copilot: 'Copiloto IA del palomar',
  // V5 Fase H (P7-1): tokens de la API v1 (acceso programático).
  api: 'API de integración (tokens)',
};

// ============================================
// Conteo de registros por entidad
// ============================================
/**
 * Cuenta los registros NO eliminados del usuario para una entidad.
 * Misma regla que el listado de cada módulo (deletedAt null).
 *
 * v4.9.0 (PG-03, auditoría 2026-11-28): `client` opcional — el sync
 * push pasa su cliente transaccional para que el conteo corra DENTRO
 * del advisory lock por usuario (cuota atómica frente a solicitudes
 * concurrentes).
 */
export async function countFreeTierEntity(
  userId: string,
  entity: FreeTierEntity,
  client: PrismaTxLike = db
): Promise<number> {
  switch (entity) {
    case 'pigeon':
      return client.pigeon.count({ where: { userId, deletedAt: null } });
    case 'breeding':
      return client.breeding.count({ where: { userId, deletedAt: null } });
    case 'treatment':
      return client.treatment.count({ where: { userId, deletedAt: null } });
    case 'capture':
      return client.capture.count({ where: { userId, deletedAt: null } });
    case 'transaction':
      return client.transaction.count({ where: { userId, deletedAt: null } });
    case 'marketListing':
      // Las publicaciones del mercado no se borran (se venden/cancelan):
      // cuentan todas las del vendedor (historial de publicaciones).
      return client.marketListing.count({ where: { sellerId: userId } });
    case 'healthProtocol':
      // V5 Fase C (P2-1): cuenta solo los planes ACTIVOS — pausar un plan
      // libera el cupo del Free (puede alternar entre ciclos), borrarlo
      // también. Los pausados siguen visibles en su calendario histórico.
      return client.healthProtocol.count({
        where: { userId, active: true },
      });
    case 'season':
      // V5 Fase D (P3-1): cuenta las temporadas NO eliminadas —
      // cerrar la temporada es solo informativo (fechas), el soft
      // delete libera el cupo del Free.
      return client.season.count({ where: { userId, deletedAt: null } });
    case 'round':
      // V5 Fase D (P3-2): cuenta solo las jornadas ABIERTAS — cerrar
      // la jornada libera el cupo del Free (puede alternar jornadas
      // dentro de su cupo; el historial cerrado queda visible).
      return client.round.count({ where: { userId, deletedAt: null, status: 'OPEN' } });
    case 'training':
      // V5 Fase D (P3-5): entrenamientos NO eliminados.
      return client.training.count({ where: { userId, deletedAt: null } });
    case 'club':
      // V5 Fase E (P4-1): clubs fundados NO archivados (ownerId = quien
      // funda). La membresía de invitado no consume cuota de nadie.
      return client.club.count({ where: { ownerId: userId, deletedAt: null } });
    case 'lostAlert':
      // V5 Fase F (P6-5): cuenta solo las alertas ACTIVAS — marcar la
      // paloma como encontrada (o retirar la alerta) libera el cupo
      // del Free; el historial resuelto queda visible.
      return client.lostAlert.count({
        where: { userId, status: 'ACTIVE' },
      });
    case 'gpsTrack':
      // V5 Fase H (P7-2): pistas importadas — borrado duro (no es
      // entidad sincronizada, no hay tumba): todas las filas cuentan
      // y borrar la pista libera el cupo del Free.
      return client.gpsTrack.count({ where: { userId } });
  }
}

/** Uso actual de TODAS las entidades (una consulta paralela por tipo). */
export async function getFreeTierUsage(
  userId: string
): Promise<Record<FreeTierEntity, number>> {
  const entities = Object.keys(FREE_TIER_LIMITS) as FreeTierEntity[];
  const counts = await Promise.all(
    entities.map((entity) => countFreeTierEntity(userId, entity))
  );
  const usage = {} as Record<FreeTierEntity, number>;
  entities.forEach((entity, i) => {
    usage[entity] = counts[i];
  });
  return usage;
}

// ============================================
// Guard de cuota (CREACIÓN de registros)
// ============================================
/**
 * ¿Puede el usuario crear UN registro más de la entidad?
 * - Pro (licencia vigente): siempre → null
 * - Free: solo si current < límite → null; si no, respuesta 402 con
 *   code FREE_LIMIT_REACHED (el formulario muestra el mensaje y la
 *   UI lleva a la pantalla de licencia).
 *
 * Uso, inmediatamente después del chequeo de autenticación:
 *   const deny = await requireFreeTierQuota(userId, 'pigeon');
 *   if (deny) return deny;
 */
export async function requireFreeTierQuota(
  userId: string,
  entity: FreeTierEntity
): Promise<NextResponse | null> {
  const limit = FREE_TIER_LIMITS[entity];
  const label = FREE_TIER_LABELS[entity];

  // Pro: sin límites (el guard de licencia lleva caché de 5 min)
  if (await userHasActivePremium(userId)) return null;

  const current = await countFreeTierEntity(userId, entity);
  if (current < limit) return null;

  return NextResponse.json(
    {
      error:
        `Límite del plan Free alcanzado: ${limit} ${label}. ` +
        'Pasa a Pro para crear registros ilimitados, o libera espacio eliminando registros.',
      code: 'FREE_LIMIT_REACHED',
      entity,
      limit,
      current,
    },
    { status: 402 }
  );
}

// ============================================
// Reserva atómica de cuota (auditoría 4.24.0 — N-04/PG-03, P0)
// ============================================
// ANTES (patrón contar-y-crear suelto): cada ruta REST llamaba a
// requireFreeTierQuota() FUERA de la transacción de creación — dos
// POST concurrentes leían el MISMO conteo (p. ej. 7/8) y ambos
// creaban, superando el límite (TOCTOU). El sync push ya corregía su
// lado con un advisory lock por usuario (PG-03, v4.9.0), pero usaba
// una clave propia ('sync-push:'), así que un push y un POST REST
// del mismo usuario NO se serializaban entre sí.
//
// AHORA: UNA sola clave de candado por usuario ('user-quota:') para
// TODOS los caminos de creación (REST, sync push y register-chick).
// La reserva cuenta BAJO el candado, dentro de la MISMA transacción
// que crea el registro → la ventana de carrera desaparece: el segundo
// escritor espera al commit del primero, re-cuenta y ve el cupo ya
// ocupado.
// ============================================

/** Clave del candado de cuota por usuario — compartida por REST/sync/register-chick. */
const QUOTA_LOCK_PREFIX = 'user-quota:';

/**
 * Toma el candado de cuota del usuario DENTRO de una transacción
 * interactiva. pg_advisory_xact_lock se libera solo al COMMIT/ROLLBACK,
 * así que la reserva y la creación quedan serializadas frente a
 * cualquier otro escritor del mismo usuario (REST, sync o pichones).
 */
export async function acquireUserQuotaLock(
  client: PrismaTxLike,
  userId: string
): Promise<void> {
  await client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${QUOTA_LOCK_PREFIX + userId}))`;
}

/**
 * Reserva `count` cupos de la entidad DENTRO de la transacción del
 * llamador (que DEBE haber tomado acquireUserQuotaLock antes).
 *
 * Devuelve null si hay cupo (aprobado) o la respuesta 402 con code
 * FREE_LIMIT_REACHED si no lo hay. El conteo corre con el cliente
 * transaccional: ve exactamente el estado post-commit de cualquier
 * escritor concurrente del mismo usuario que ya confirmó.
 */
export async function reserveFreeTierQuotaInTx(
  tx: PrismaTxLike,
  userId: string,
  entity: FreeTierEntity,
  count = 1
): Promise<NextResponse | null> {
  const limit = FREE_TIER_LIMITS[entity];
  const label = FREE_TIER_LABELS[entity];

  // Pro: sin límites (mismo guard que la ruta, ahora bajo la tx)
  if (await userHasActivePremium(userId)) return null;

  const current = await countFreeTierEntity(userId, entity, tx);
  if (current + count <= limit) return null;

  return NextResponse.json(
    {
      error:
        `Límite del plan Free alcanzado: ${limit} ${label}. ` +
        'Pasa a Pro para crear registros ilimitados, o libera espacio eliminando registros.',
      code: 'FREE_LIMIT_REACHED',
      entity,
      limit,
      current,
    },
    { status: 402 }
  );
}

// ============================================
// Guard de funciones exclusivas Pro
// ============================================
/**
 * ¿Puede usar una función exclusiva del plan Pro?
 * - Pro: null · Free: 402 con code PRO_FEATURE_REQUIRED
 */
export async function requireProFeature(
  userId: string,
  feature: ProFeature
): Promise<NextResponse | null> {
  if (await userHasActivePremium(userId)) return null;

  // V5 Fase H (P7-1): a la API v1 se le sube el 402 con code — el
  // consumidor programático necesita distinguir «plan» de «token
  // malformado» sin parsear español (documentado en docs/API-V1.md).
  const code = feature === 'api' ? 'PRO_PLAN_REQUIRED' : 'PRO_FEATURE_REQUIRED';

  return NextResponse.json(
    {
      error:
        `${PRO_FEATURE_LABELS[feature]} es una función del plan Pro. ` +
        'Activa tu licencia para usarla.',
      code,
      feature,
    },
    { status: 402 }
  );
}
