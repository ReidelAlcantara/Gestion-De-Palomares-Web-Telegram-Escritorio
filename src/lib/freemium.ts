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
  | 'marketListing';

export const FREE_TIER_LIMITS: Record<FreeTierEntity, number> = {
  pigeon: 8,
  breeding: 2,
  treatment: 2,
  capture: 2,
  transaction: 2,
  marketListing: 2,
};

/** Etiqueta legible de cada entidad (mensajes de la API y la UI). */
export const FREE_TIER_LABELS: Record<FreeTierEntity, string> = {
  pigeon: 'palomas',
  breeding: 'reproducciones',
  treatment: 'tratamientos',
  capture: 'capturas',
  transaction: 'transacciones de compra-venta',
  marketListing: 'publicaciones del mercado',
};

// ============================================
// Funciones exclusivas del plan Pro
// ============================================
export type ProFeature = 'estadisticas' | 'export' | 'import';

export const PRO_FEATURE_LABELS: Record<ProFeature, string> = {
  estadisticas: 'Estadísticas avanzadas',
  export: 'Exportar respaldo de datos',
  import: 'Importar respaldo de datos',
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

  return NextResponse.json(
    {
      error:
        `${PRO_FEATURE_LABELS[feature]} es una función del plan Pro. ` +
        'Activa tu licencia para usarla.',
      code: 'PRO_FEATURE_REQUIRED',
      feature,
    },
    { status: 402 }
  );
}
