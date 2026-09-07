// ============================================
// SYNC OFFLINE (cliente) - Catálogos (Fase C1)
// ============================================
// Fachada de las listas configurables (colores, razas, clima, categorías,
// vademécum) sobre el motor de sync:
//   - Lectura cache-first: espejo Dexie (lleno por el pull) → localStorage
//     (aperturas online previas) → REST.
//   - Escritura SIEMPRE por syncMutate('catalog', …): alta/baja offline con
//     outbox FIFO (un solo camino, igual que las 5 entidades operativas).
// ============================================
import { apiFetch } from '@/lib/api';
import { isOnline } from '@/lib/platform';
import { getSyncStore, syncMutate, type SyncMutateResult } from './engine';
import { genId } from './types';

// Claves cortas (mismas que usa /api/configurable-lists?type=…)
export type CatalogListType =
  | 'colors'
  | 'breeds'
  | 'roles'
  | 'weather'
  | 'categories'
  | 'diseases'
  | 'medications'
  | 'frequencies';

const LISTS_CACHE_KEY = 'palomagest-lists-cache';

function readCacheEntry(key: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = localStorage.getItem(LISTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed?.[key]) ? (parsed[key] as string[]) : [];
  } catch {
    return []; // cache corrupta: ignorar
  }
}

function writeCacheEntry(key: string, value: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const raw = localStorage.getItem(LISTS_CACHE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    parsed[key] = value;
    localStorage.setItem(LISTS_CACHE_KEY, JSON.stringify(parsed));
  } catch {
    /* cuota/JSON: best-effort */
  }
}

/** Valores de una lista desde el espejo local (ordenados por sortOrder). */
export async function getCatalogValues(listType: CatalogListType): Promise<string[]> {
  try {
    const rows = await getSyncStore().list('catalog');
    return rows
      .filter((r) => !r.deletedAt && String(r.listType) === listType)
      .sort((a, b) => (Number(a.sortOrder ?? 0) || 0) - (Number(b.sortOrder ?? 0) || 0))
      .map((r) => String(r.value));
  } catch {
    return [];
  }
}

/**
 * Carga cache-first de una lista para los dropdowns:
 * espejo (offline OK) → localStorage → REST (si hay red).
 * Mantiene el localStorage fresco para los formularios que aún lo usan.
 */
export async function loadCatalogOptions(listType: CatalogListType): Promise<string[]> {
  // 1. Espejo del sync (se llena con el primer pull — Fase C1)
  const mirror = await getCatalogValues(listType);
  if (mirror.length > 0) {
    writeCacheEntry(listType, mirror);
    return mirror;
  }
  // 2. localStorage (caché de aperturas online previas)
  const cached = readCacheEntry(listType);
  if (cached.length > 0) return cached;
  // 3. REST (online)
  if (isOnline()) {
    try {
      const res = await apiFetch(`/api/configurable-lists?type=${listType}`);
      if (res.ok) {
        const v = await res.json();
        if (Array.isArray(v)) {
          writeCacheEntry(listType, v);
          return v;
        }
      }
    } catch {
      /* sin red: devolver vacío */
    }
  }
  return [];
}

/**
 * Crear un ítem de catálogo (Fase C1): espejo optimista + op al push
 * (idempotente por (userId, listType, value) en el servidor).
 */
export async function catalogCreate(listType: CatalogListType, value: string): Promise<SyncMutateResult> {
  return syncMutate('catalog', 'create', {
    id: genId(),
    data: { listType, value: value.trim() },
  });
}

/**
 * Borrar un ítem de catálogo (Fase C1). Reutiliza el id de la fila espejada
 * si existe (la op viaja con listType+value; el servidor borra por clave).
 */
export async function catalogDelete(listType: CatalogListType, value: string): Promise<SyncMutateResult> {
  let id: string | undefined;
  try {
    const rows = await getSyncStore().list('catalog');
    const row = rows.find((r) => String(r.listType) === listType && String(r.value) === value.trim());
    if (row) id = String(row.id);
  } catch {
    /* sin espejo: op por (listType, value) igualmente */
  }
  return syncMutate('catalog', 'delete', {
    id: id ?? genId(),
    data: { listType, value: value.trim() },
  });
}
