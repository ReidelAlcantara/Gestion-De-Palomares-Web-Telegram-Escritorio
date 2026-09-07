// ============================================
// SYNC OFFLINE (cliente) - Caché global de solo-lectura (Fase C4)
// ============================================
// Caché con TTL (por defecto 24 h) para datos GLOBALES multi-usuario que
// NO entran en el sync por usuario: competiciones activas, rankings y
// artículos del mercado común. Al abrir sin red las pestañas muestran lo
// cacheado + un aviso de antigüedad ("Datos de hace Xh"); las escrituras
// (participar, comprar, publicar) permanecen online-only.
// ============================================
import { getSyncStore } from './engine';

export const GLOBAL_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export interface GlobalCacheEntry<T> {
  data: T;
  ageMs: number;
}

/**
 * Lee una entrada vigente de la caché global. Devuelve null si no existe
 * o si superó el TTL (entrada expirada = como si no existiera).
 */
export async function readGlobalCache<T>(key: string, ttlMs: number = GLOBAL_CACHE_TTL_MS): Promise<GlobalCacheEntry<T> | null> {
  try {
    const row = await getSyncStore().globalGet(key);
    if (!row) return null;
    const ageMs = Date.now() - Number(row.cachedAt);
    if (!(ageMs >= 0) || ageMs > ttlMs) return null;
    return { data: row.value as T, ageMs };
  } catch {
    return null;
  }
}

/** Escribe/actualiza una entrada de la caché global (best-effort). */
export async function writeGlobalCache(key: string, value: unknown): Promise<void> {
  try {
    await getSyncStore().globalPut({ key, value, cachedAt: Date.now() });
  } catch {
    /* caché no disponible: continuar sin ella */
  }
}

/**
 * v4.2.0 (auditoría M-6): limpia las entradas de la caché global que
 * pertenecen al USUARIO actual (convención de claves: `points:{userKey}`).
 * El resto (competitions, rankings, market) son datos globales de solo
 * lectura y se conservan. Se invoca en logout — invocarla ANTES de borrar
 * la identidad de localStorage (resolveUserKey la necesita).
 */
export async function clearUserScopedGlobalCache(): Promise<void> {
  try {
    const { resolveUserKey } = await import('./engine');
    const userKey = resolveUserKey();
    if (userKey === 'anon' || userKey === 'ssr') return;
    await getSyncStore().globalDelete(`points:${userKey}`);
  } catch {
    /* best-effort */
  }
}

/** Formatea la antigüedad de la caché para el banner de la UI. */
export function formatCacheAge(ageMs: number): string {
  const minutes = Math.floor(ageMs / (60 * 1000));
  if (minutes < 1) return 'ahora mismo';
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.round(hours / 24);
  return `hace ${days} día${days === 1 ? '' : 's'}`;
}
